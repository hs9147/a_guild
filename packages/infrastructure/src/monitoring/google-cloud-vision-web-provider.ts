import { createHash } from "node:crypto";

import {
  normalizeDetectionUrl,
  type DetectionProvider,
  type DetectionProviderAsset,
  type DetectionProviderAssetDescriptor,
  type DetectionProviderMatch,
  type DetectionProviderSearchContext,
} from "@artist-guild/domain";
import { GoogleAuth } from "google-auth-library";

export interface GoogleAccessTokenProvider {
  getAccessToken(): Promise<string>;
}

export interface GoogleCloudVisionWebProviderOptions {
  accessTokenProvider?: GoogleAccessTokenProvider;
  endpoint?: string;
  maxInputBytes?: number;
  maxNormalizedResults?: number;
  maxResponseBytes?: number;
  maxResults?: number;
  quotaProject?: string;
  timeoutMs?: number;
}

interface GoogleWebImage {
  score?: unknown;
  url?: unknown;
}

interface GoogleWebPage {
  fullMatchingImages?: unknown;
  partialMatchingImages?: unknown;
  score?: unknown;
  url?: unknown;
}

interface GoogleWebDetection {
  fullMatchingImages?: unknown;
  pagesWithMatchingImages?: unknown;
  partialMatchingImages?: unknown;
  visuallySimilarImages?: unknown;
}

const GOOGLE_VISION_SCOPE =
  "https://www.googleapis.com/auth/cloud-vision";
const DEFAULT_ENDPOINT =
  "https://vision.googleapis.com/v1/images:annotate";
const MAX_INLINE_INPUT_BYTES = 7 * 1024 * 1024;

export class GoogleAuthAccessTokenProvider
  implements GoogleAccessTokenProvider
{
  private readonly auth = new GoogleAuth({
    scopes: [GOOGLE_VISION_SCOPE],
  });

  async getAccessToken(): Promise<string> {
    const client = await this.auth.getClient();
    const response = await client.getAccessToken();
    const token =
      typeof response === "string" ? response : response.token;

    if (!token?.trim()) {
      throw new Error(
        "Google Cloud ADC에서 access token을 발급받지 못했습니다.",
      );
    }

    return token.trim();
  }
}

export class GoogleCloudVisionWebProvider
  implements DetectionProvider
{
  readonly id = "google-cloud-vision-web-v1";
  private readonly accessTokenProvider: GoogleAccessTokenProvider;
  private readonly endpoint: URL;
  private readonly maxInputBytes: number;
  private readonly maxNormalizedResults: number;
  private readonly maxResponseBytes: number;
  private readonly maxResults: number;
  private readonly quotaProject: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: GoogleCloudVisionWebProviderOptions = {}) {
    this.accessTokenProvider =
      options.accessTokenProvider ??
      new GoogleAuthAccessTokenProvider();
    this.endpoint = validateEndpoint(
      options.endpoint ?? DEFAULT_ENDPOINT,
    );
    this.maxInputBytes = integerInRange(
      options.maxInputBytes,
      MAX_INLINE_INPUT_BYTES,
      1,
      MAX_INLINE_INPUT_BYTES,
      "Google Vision 입력 크기",
    );
    this.maxNormalizedResults = positiveInteger(
      options.maxNormalizedResults,
      100,
      "Google Vision 정규화 결과 수",
    );
    this.maxResponseBytes = positiveInteger(
      options.maxResponseBytes,
      4 * 1024 * 1024,
      "Google Vision 응답 크기",
    );
    this.maxResults = integerInRange(
      options.maxResults,
      50,
      1,
      50,
      "Google Vision maxResults",
    );
    this.quotaProject = optionalHeaderValue(
      options.quotaProject,
      "Google Vision quota project",
    );
    this.timeoutMs = positiveInteger(
      options.timeoutMs,
      30_000,
      "Google Vision 요청 timeout",
    );
  }

  supports(asset: DetectionProviderAssetDescriptor): boolean {
    return (
      normalizeContentType(asset.contentType) === "image/webp" &&
      Number.isSafeInteger(asset.sizeBytes) &&
      asset.sizeBytes > 0 &&
      asset.sizeBytes <= this.maxInputBytes
    );
  }

  async search(
    asset: DetectionProviderAsset,
    context?: DetectionProviderSearchContext,
  ): Promise<readonly DetectionProviderMatch[]> {
    if (normalizeContentType(asset.contentType) !== "image/webp") {
      throw new Error(
        "Google Vision에는 공개 WebP 파생본만 전달할 수 있습니다.",
      );
    }

    const input = await readBounded(
      asset.body,
      this.maxInputBytes,
    );
    const deadline = Date.now() + this.timeoutMs;
    const accessToken = await withDeadline(
      this.accessTokenProvider.getAccessToken(),
      deadline,
      "Google Vision 인증 시간이 초과했습니다.",
    );
    const headers = new Headers({
      accept: "application/json",
      authorization: `Bearer ${requiredToken(accessToken)}`,
      "content-type": "application/json; charset=utf-8",
    });

    if (this.quotaProject) {
      headers.set("x-goog-user-project", this.quotaProject);
    }

    const requestCorrelationId = optionalHeaderValue(
      context?.requestCorrelationId,
      "Google Vision 요청 상관 식별자",
    );

    if (requestCorrelationId) {
      headers.set(
        "x-goog-request-reason",
        `artist-guild monitoring call ${requestCorrelationId}`,
      );
    }

    const controller = new AbortController();
    const remainingMs = Math.max(1, deadline - Date.now());
    const timeout = setTimeout(
      () => controller.abort(),
      remainingMs,
    );
    timeout.unref();
    let response: Response;

    try {
      response = await fetch(this.endpoint, {
        body: JSON.stringify({
          requests: [
            {
              features: [
                {
                  maxResults: this.maxResults,
                  type: "WEB_DETECTION",
                },
              ],
              image: {
                content: input.toString("base64"),
              },
            },
          ],
        }),
        headers,
        method: "POST",
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(
          "Google Vision 요청 시간이 초과했습니다.",
          { cause: error },
        );
      }

      throw new Error("Google Vision 요청에 실패했습니다.", {
        cause: error,
      });
    }

    try {
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          `Google Vision이 요청을 거부했습니다: ${response.status}`,
        );
      }

      if (
        normalizeContentType(
          response.headers.get("content-type") ?? "",
        ) !== "application/json"
      ) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error(
          "Google Vision 응답 Content-Type이 올바르지 않습니다.",
        );
      }

      const body = await readBoundedResponse(
        response,
        this.maxResponseBytes,
      );
      return normalizeResponse(
        parseJson(body),
        this.maxNormalizedResults,
      );
    } catch (error) {
      if (controller.signal.aborted) {
        throw new Error(
          "Google Vision 요청 시간이 초과했습니다.",
          { cause: error },
        );
      }

      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function normalizeResponse(
  value: unknown,
  maxResults: number,
): DetectionProviderMatch[] {
  if (!isRecord(value) || !Array.isArray(value.responses)) {
    throw new Error("Google Vision 응답 구조가 올바르지 않습니다.");
  }

  const annotation = value.responses[0];

  if (!isRecord(annotation)) {
    throw new Error("Google Vision annotation 응답이 없습니다.");
  }

  if (isRecord(annotation.error)) {
    const message =
      typeof annotation.error.message === "string"
        ? annotation.error.message
        : "unknown provider error";

    throw new Error(`Google Vision 처리에 실패했습니다: ${message}`);
  }

  if (!isRecord(annotation.webDetection)) {
    return [];
  }

  const web = annotation.webDetection as GoogleWebDetection;
  const matches = new Map<string, DetectionProviderMatch>();

  for (const page of webPages(web.pagesWithMatchingImages)) {
    const sourceUrl = normalizedUrl(page.url);

    if (!sourceUrl) {
      continue;
    }

    const fullImages = webImages(page.fullMatchingImages);
    const partialImages = webImages(page.partialMatchingImages);

    if (fullImages.length > 0) {
      for (const image of fullImages) {
        addMatch(matches, {
          imageUrl: normalizedUrl(image.url),
          matchType: "exact",
          providerScore: finiteScore(image.score),
          sourceUrl,
        });
      }
    } else if (partialImages.length > 0) {
      for (const image of partialImages) {
        addMatch(matches, {
          imageUrl: normalizedUrl(image.url),
          matchType: "partial",
          providerScore: finiteScore(image.score),
          sourceUrl,
        });
      }
    } else {
      addMatch(matches, {
        imageUrl: undefined,
        matchType: "partial",
        providerScore: finiteScore(page.score),
        sourceUrl,
      });
    }
  }

  addImageMatches(
    matches,
    web.fullMatchingImages,
    "exact",
  );
  addImageMatches(
    matches,
    web.partialMatchingImages,
    "partial",
  );
  addImageMatches(
    matches,
    web.visuallySimilarImages,
    "similar",
  );

  return [...matches.values()].slice(0, maxResults);
}

function addImageMatches(
  matches: Map<string, DetectionProviderMatch>,
  value: unknown,
  matchType: DetectionProviderMatch["matchType"],
): void {
  for (const image of webImages(value)) {
    const imageUrl = normalizedUrl(image.url);

    if (!imageUrl) {
      continue;
    }

    addMatch(matches, {
      imageUrl,
      matchType,
      providerScore: finiteScore(image.score),
      sourceUrl: imageUrl,
    });
  }
}

function addMatch(
  matches: Map<string, DetectionProviderMatch>,
  candidate: {
    imageUrl: string | undefined;
    matchType: DetectionProviderMatch["matchType"];
    providerScore: number | undefined;
    sourceUrl: string;
  },
): void {
  const existing = matches.get(candidate.sourceUrl);

  if (
    existing &&
    matchTypePriority(existing.matchType) >=
      matchTypePriority(candidate.matchType)
  ) {
    return;
  }

  const providerResultId = createHash("sha256")
    .update(candidate.matchType)
    .update("\0")
    .update(candidate.sourceUrl)
    .update("\0")
    .update(candidate.imageUrl ?? "")
    .digest("hex");
  const match: DetectionProviderMatch = {
    matchType: candidate.matchType,
    providerResultId,
    sourceUrl: candidate.sourceUrl,
  };

  if (candidate.imageUrl) {
    match.imageUrl = candidate.imageUrl;
  }

  if (candidate.providerScore !== undefined) {
    match.providerScore = candidate.providerScore;
  }

  matches.set(candidate.sourceUrl, match);
}

function webPages(value: unknown): GoogleWebPage[] {
  return Array.isArray(value)
    ? value.filter(isRecord)
    : [];
}

function webImages(value: unknown): GoogleWebImage[] {
  return Array.isArray(value)
    ? value.filter(isRecord)
    : [];
}

function normalizedUrl(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  try {
    return normalizeDetectionUrl(value);
  } catch {
    return undefined;
  }
}

function finiteScore(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

function matchTypePriority(
  matchType: DetectionProviderMatch["matchType"],
): number {
  return {
    exact: 3,
    partial: 2,
    similar: 1,
  }[matchType];
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch (error) {
    throw new Error("Google Vision 응답 JSON이 올바르지 않습니다.", {
      cause: error,
    });
  }
}

async function readBounded(
  source: AsyncIterable<Uint8Array>,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  for await (const chunk of source) {
    totalBytes += chunk.byteLength;

    if (totalBytes > maxBytes) {
      throw new Error(
        "Google Vision 입력 파생본 크기가 상한을 초과했습니다.",
      );
    }

    chunks.push(
      Buffer.from(
        chunk.buffer,
        chunk.byteOffset,
        chunk.byteLength,
      ),
    );
  }

  if (totalBytes === 0) {
    throw new Error("Google Vision 입력 파생본이 비어 있습니다.");
  }

  return Buffer.concat(chunks, totalBytes);
}

async function readBoundedResponse(
  response: Response,
  maxBytes: number,
): Promise<Buffer> {
  if (!response.body) {
    throw new Error("Google Vision 응답 본문이 없습니다.");
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      totalBytes += value.byteLength;

      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(
          "Google Vision 응답 크기가 상한을 초과했습니다.",
        );
      }

      chunks.push(
        Buffer.from(
          value.buffer,
          value.byteOffset,
          value.byteLength,
        ),
      );
    }
  } finally {
    reader.releaseLock();
  }

  if (totalBytes === 0) {
    throw new Error("Google Vision 응답이 비어 있습니다.");
  }

  return Buffer.concat(chunks, totalBytes);
}

async function withDeadline<T>(
  promise: Promise<T>,
  deadline: number,
  message: string,
): Promise<T> {
  const remainingMs = deadline - Date.now();

  if (remainingMs <= 0) {
    throw new Error(message);
  }

  let timeout: NodeJS.Timeout | undefined;

  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error(message)),
          remainingMs,
        );
        timeout.unref();
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function requiredToken(value: string): string {
  const token = value.trim();

  if (!token || /[\r\n]/u.test(token)) {
    throw new Error("Google Vision access token이 올바르지 않습니다.");
  }

  return token;
}

function validateEndpoint(value: string): URL {
  let endpoint: URL;

  try {
    endpoint = new URL(value);
  } catch (error) {
    throw new Error("Google Vision endpoint URL이 올바르지 않습니다.", {
      cause: error,
    });
  }

  const loopback =
    endpoint.hostname === "127.0.0.1" ||
    endpoint.hostname === "::1" ||
    endpoint.hostname === "localhost";

  if (
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash ||
    (endpoint.protocol !== "https:" &&
      !(endpoint.protocol === "http:" && loopback))
  ) {
    throw new Error("Google Vision endpoint URL이 안전하지 않습니다.");
  }

  return endpoint;
}

function normalizeContentType(value: string): string {
  return value.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

function optionalHeaderValue(
  value: string | undefined,
  label: string,
): string | undefined {
  const normalized = value?.trim();

  if (!normalized) {
    return undefined;
  }

  if (/[\r\n]/u.test(normalized)) {
    throw new Error(`${label} 값이 올바르지 않습니다.`);
  }

  return normalized;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  label: string,
): number {
  const resolved = value ?? fallback;

  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new Error(`${label}는 양의 정수여야 합니다.`);
  }

  return resolved;
}

function integerInRange(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const resolved = value ?? fallback;

  if (
    !Number.isSafeInteger(resolved) ||
    resolved < minimum ||
    resolved > maximum
  ) {
    throw new Error(
      `${label}는 ${minimum} 이상 ${maximum} 이하의 정수여야 합니다.`,
    );
  }

  return resolved;
}

function isRecord(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}
