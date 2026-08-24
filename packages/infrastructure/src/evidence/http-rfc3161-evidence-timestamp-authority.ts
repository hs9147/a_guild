import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { EvidenceTimestampProof } from "@artist-guild/contracts";
import type {
  CryptographicOperationObserver,
  EvidenceTimestampAuthority,
} from "@artist-guild/domain";

import {
  CertificateStatusError,
  type Rfc3161CertificateStatusCollector,
} from "./open-ssl-rfc3161-certificate-status-collector.js";

export interface Rfc3161ResponseMetadata {
  generatedAt: string;
  policyOid: string;
  serialNumber: string;
}

export interface Rfc3161Processor {
  createQuery(
    commitmentSha256: string,
    policyOid?: string,
  ): Promise<Uint8Array>;
  verifyResponse(
    query: Uint8Array,
    response: Uint8Array,
    caFile: string,
  ): Promise<Rfc3161ResponseMetadata>;
}

export interface HttpRfc3161EvidenceTimestampAuthorityOptions {
  authToken?: string;
  authTokenResolver?: () => Promise<string>;
  certificateStatusCollector?: Rfc3161CertificateStatusCollector;
  fetchImplementation?: typeof fetch;
  maxClockSkewMs?: number;
  maximumResponseBytes?: number;
  now?: () => Date;
  observer?: CryptographicOperationObserver;
  policyOid?: string;
  processor?: Rfc3161Processor;
  requireAuthToken?: boolean;
  requireHttps?: boolean;
  timeoutMs?: number;
}

export class HttpRfc3161EvidenceTimestampAuthority
  implements EvidenceTimestampAuthority
{
  private readonly authority: string;
  private readonly endpoint: URL;
  private readonly fetchImplementation: typeof fetch;
  private readonly maxClockSkewMs: number;
  private readonly maximumResponseBytes: number;
  private readonly now: () => Date;
  private readonly policyOid: string | undefined;
  private readonly processor: Rfc3161Processor;
  private readonly timeoutMs: number;

  constructor(
    authority: string,
    endpoint: string,
    private readonly caFile: string,
    private readonly options: HttpRfc3161EvidenceTimestampAuthorityOptions = {},
  ) {
    this.authority = requiredText(authority, 100, "RFC 3161 TSA ID");
    this.endpoint = requiredEndpoint(endpoint, options.requireHttps ?? true);
    this.caFile = requiredText(caFile, 4_096, "RFC 3161 TSA CA 파일 경로");
    this.fetchImplementation = options.fetchImplementation ?? fetch;
    this.maxClockSkewMs = boundedInteger(
      options.maxClockSkewMs,
      5 * 60_000,
      0,
      24 * 60 * 60_000,
      "RFC 3161 TSA 시계 오차",
    );
    this.maximumResponseBytes = boundedInteger(
      options.maximumResponseBytes,
      1024 * 1024,
      1,
      4 * 1024 * 1024,
      "RFC 3161 TSA 응답 크기",
    );
    this.timeoutMs = boundedInteger(
      options.timeoutMs,
      15_000,
      100,
      120_000,
      "RFC 3161 TSA 제한 시간",
    );
    this.now = options.now ?? (() => new Date());
    this.policyOid = options.policyOid
      ? requiredOid(options.policyOid)
      : undefined;
    this.processor = options.processor ?? new OpenSslRfc3161Processor();
    if (
      options.requireAuthToken &&
      !options.authToken?.trim() &&
      !options.authTokenResolver
    ) {
      throw new Error("RFC 3161 TSA 인증 token이 필요합니다.");
    }
  }

  async timestamp(
    commitmentSha256: string,
    requestedAt: string,
  ): Promise<EvidenceTimestampProof> {
    if (!/^[a-f0-9]{64}$/u.test(commitmentSha256)) {
      throw new Error("RFC 3161 TSA message imprint가 올바르지 않습니다.");
    }
    const requestedAtMs = Date.parse(requestedAt);
    if (!Number.isFinite(requestedAtMs)) {
      throw new Error("RFC 3161 TSA 요청 시각이 올바르지 않습니다.");
    }
    const queryStartedAt = performance.now();
    let query: Uint8Array;
    try {
      query = await this.processor.createQuery(
        commitmentSha256,
        this.policyOid,
      );
      if (query.byteLength === 0 || query.byteLength > 64 * 1024) {
        throw new TsaOperationError(
          "invalid_query",
          "RFC 3161 TSA 요청 크기가 올바르지 않습니다.",
        );
      }
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - queryStartedAt,
        operation: "tsa_query",
        outcome: "succeeded",
      });
    } catch (error) {
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - queryStartedAt,
        failureCode: operationFailureCode(error),
        operation: "tsa_query",
        outcome: "failed",
      });
      throw error;
    }
    const submitStartedAt = performance.now();
    let responseBytes: Uint8Array;
    try {
      const token = await this.resolveAuthToken();
      const response = await this.fetchImplementation(this.endpoint, {
        body: query,
        headers: {
          accept: "application/timestamp-reply",
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          "content-type": "application/timestamp-query",
        },
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        throw new TsaOperationError(
          `http_${response.status}`,
          `RFC 3161 TSA가 HTTP ${response.status} 응답을 반환했습니다.`,
        );
      }
      if (
        response.headers
          .get("content-type")
          ?.split(";", 1)[0]
          ?.trim()
          .toLowerCase() !== "application/timestamp-reply"
      ) {
        throw new TsaOperationError(
          "invalid_content_type",
          "RFC 3161 TSA 응답 Content-Type이 올바르지 않습니다.",
        );
      }
      responseBytes = await readBounded(
        response,
        this.maximumResponseBytes,
      );
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - submitStartedAt,
        operation: "tsa_submit",
        outcome: "succeeded",
      });
    } catch (error) {
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - submitStartedAt,
        failureCode: operationFailureCode(error),
        operation: "tsa_submit",
        outcome: "failed",
      });
      throw error;
    }
    const verifyStartedAt = performance.now();
    let metadata: Rfc3161ResponseMetadata;
    let verifiedAt: Date;
    let generatedAtMs: number;
    let policyOid: string;
    let serialNumber: string;
    try {
      metadata = await this.processor.verifyResponse(
        query,
        responseBytes,
        this.caFile,
      );
      verifiedAt = this.now();
      generatedAtMs = Date.parse(metadata.generatedAt);
      if (
        !Number.isFinite(generatedAtMs) ||
        generatedAtMs < requestedAtMs - this.maxClockSkewMs ||
        generatedAtMs > verifiedAt.getTime() + this.maxClockSkewMs
      ) {
        throw new TsaOperationError(
          "invalid_trusted_time",
          "RFC 3161 TSA 생성 시각이 허용 범위를 벗어났습니다.",
        );
      }
      try {
        policyOid = requiredOid(metadata.policyOid);
        serialNumber = requiredSerial(metadata.serialNumber);
      } catch {
        throw new TsaOperationError(
          "invalid_metadata",
          "RFC 3161 TSA 응답 metadata가 올바르지 않습니다.",
        );
      }
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - verifyStartedAt,
        operation: "tsa_verify",
        outcome: "succeeded",
      });
    } catch (error) {
      recordTsaObservation(this.options.observer, {
        durationMs: performance.now() - verifyStartedAt,
        failureCode: operationFailureCode(error),
        operation: "tsa_verify",
        outcome: "failed",
      });
      throw error;
    }

    let certificateStatus: EvidenceTimestampProof["certificateStatus"];
    if (this.options.certificateStatusCollector) {
      const statusStartedAt = performance.now();
      try {
        certificateStatus =
          await this.options.certificateStatusCollector.collect({
            caFile: this.caFile,
            query,
            response: responseBytes,
            timestampGeneratedAt: new Date(generatedAtMs).toISOString(),
          });
        recordTsaObservation(this.options.observer, {
          durationMs: performance.now() - statusStartedAt,
          operation: "tsa_certificate_status",
          outcome: "succeeded",
        });
      } catch (error) {
        recordTsaObservation(this.options.observer, {
          durationMs: performance.now() - statusStartedAt,
          failureCode: operationFailureCode(error),
          operation: "tsa_certificate_status",
          outcome: "failed",
        });
        throw error;
      }
    }

    return {
      authority: this.authority,
      ...(certificateStatus ? { certificateStatus } : {}),
      commitmentSha256,
      generatedAt: new Date(generatedAtMs).toISOString(),
      hashAlgorithm: "sha256",
      policyOid,
      requestBase64: Buffer.from(query).toString("base64"),
      requestSha256: sha256(query),
      responseBase64: Buffer.from(responseBytes).toString("base64"),
      responseSha256: sha256(responseBytes),
      serialNumber,
      verifiedAt: verifiedAt.toISOString(),
    };
  }

  private async resolveAuthToken(): Promise<string | undefined> {
    const resolved = this.options.authTokenResolver
      ? await this.options.authTokenResolver()
      : this.options.authToken;
    const token = resolved?.trim();
    if (this.options.requireAuthToken && !token) {
      throw new Error("RFC 3161 TSA 인증 token을 확인할 수 없습니다.");
    }
    if (token && token.length > 8_192) {
      throw new Error("RFC 3161 TSA 인증 token이 너무 깁니다.");
    }
    return token || undefined;
  }
}

export interface OpenSslRfc3161ProcessorOptions {
  commandTimeoutMs?: number;
  opensslPath?: string;
}

export class OpenSslRfc3161Processor implements Rfc3161Processor {
  private readonly commandTimeoutMs: number;
  private readonly opensslPath: string;

  constructor(options: OpenSslRfc3161ProcessorOptions = {}) {
    this.opensslPath = requiredText(
      options.opensslPath ?? "openssl",
      4_096,
      "OpenSSL 실행 경로",
    );
    this.commandTimeoutMs = boundedInteger(
      options.commandTimeoutMs,
      15_000,
      100,
      120_000,
      "OpenSSL RFC 3161 제한 시간",
    );
  }

  async createQuery(
    commitmentSha256: string,
    policyOid?: string,
  ): Promise<Uint8Array> {
    const args = [
      "ts",
      "-query",
      "-digest",
      commitmentSha256,
      "-sha256",
      "-cert",
      ...(policyOid ? ["-tspolicy", requiredOid(policyOid)] : []),
    ];
    return this.run(args, 64 * 1024);
  }

  async verifyResponse(
    query: Uint8Array,
    response: Uint8Array,
    caFile: string,
  ): Promise<Rfc3161ResponseMetadata> {
    const directory = await mkdtemp(join(tmpdir(), "artist-guild-tsa-"));
    const queryPath = join(directory, "request.tsq");
    const responsePath = join(directory, "response.tsr");
    try {
      await writeFile(queryPath, query, { mode: 0o600 });
      await writeFile(responsePath, response, { mode: 0o600 });
      const verified = new TextDecoder().decode(
        await this.run(
          [
            "ts",
            "-verify",
            "-queryfile",
            queryPath,
            "-in",
            responsePath,
            "-CAfile",
            caFile,
          ],
          64 * 1024,
        ),
      );
      if (!/Verification:\s*OK/iu.test(verified)) {
        throw new Error("OpenSSL RFC 3161 검증 결과가 올바르지 않습니다.");
      }
      const text = new TextDecoder().decode(
        await this.run(
          ["ts", "-reply", "-in", responsePath, "-text"],
          1024 * 1024,
        ),
      );
      if (!/Status:\s*Granted(?:\.| with modifications)/iu.test(text)) {
        throw new Error("RFC 3161 TSA가 요청을 승인하지 않았습니다.");
      }
      const policyOid = capture(text, /^Policy OID:\s*(\S+)\s*$/imu);
      const serialNumber = capture(
        text,
        /^Serial number:\s*(\S+)\s*$/imu,
      );
      const timeText = capture(text, /^Time stamp:\s*(.+?)\s*$/imu);
      const generatedAtMs = Date.parse(timeText);
      if (!Number.isFinite(generatedAtMs)) {
        throw new Error("RFC 3161 TSA 생성 시각을 해석할 수 없습니다.");
      }
      if (!/^Hash Algorithm:\s*sha256\s*$/imu.test(text)) {
        throw new Error("RFC 3161 TSA 응답 hash 알고리즘이 SHA-256이 아닙니다.");
      }
      return {
        generatedAt: new Date(generatedAtMs).toISOString(),
        policyOid,
        serialNumber,
      };
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }

  private run(args: string[], maxBuffer: number): Promise<Uint8Array> {
    return new Promise((resolve, reject) => {
      execFile(
        this.opensslPath,
        args,
        {
          encoding: "buffer",
          maxBuffer,
          timeout: this.commandTimeoutMs,
        },
        (error, stdout, stderr) => {
          if (error) {
            const detail = Buffer.from(stderr)
              .toString("utf8")
              .replace(/\s+/gu, " ")
              .trim()
              .slice(0, 500);
            reject(
              new Error(
                detail
                  ? `OpenSSL RFC 3161 처리에 실패했습니다: ${detail}`
                  : "OpenSSL RFC 3161 처리에 실패했습니다.",
              ),
            );
            return;
          }
          resolve(Uint8Array.from(stdout));
        },
      );
    });
  }
}

async function readBounded(
  response: Response,
  maximumBytes: number,
): Promise<Uint8Array> {
  if (!response.body) throw new Error("RFC 3161 TSA 응답 본문이 없습니다.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        throw new Error("RFC 3161 TSA 응답 크기 제한을 초과했습니다.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw new Error("RFC 3161 TSA 응답 본문이 비어 있습니다.");
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function capture(value: string, pattern: RegExp): string {
  const match = pattern.exec(value)?.[1]?.trim();
  if (!match) throw new Error("RFC 3161 TSA 응답 metadata가 불완전합니다.");
  return match;
}

function sha256(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function requiredEndpoint(value: string, requireHttps: boolean): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(value);
  } catch {
    throw new Error("RFC 3161 TSA endpoint가 올바르지 않습니다.");
  }
  if (
    (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") ||
    endpoint.username ||
    endpoint.password ||
    (requireHttps && endpoint.protocol !== "https:")
  ) {
    throw new Error("RFC 3161 TSA endpoint 보안 설정이 올바르지 않습니다.");
  }
  return endpoint;
}

function requiredOid(value: string): string {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d+)+$/u.test(normalized) || normalized.length > 200) {
    throw new Error("RFC 3161 TSA policy OID가 올바르지 않습니다.");
  }
  return normalized;
}

function requiredSerial(value: string): string {
  const normalized = value.trim();
  if (!/^(?:0x)?[A-Fa-f0-9]{1,40}$/u.test(normalized)) {
    throw new Error("RFC 3161 TSA serial number가 올바르지 않습니다.");
  }
  return normalized;
}

function requiredText(
  value: string,
  maxLength: number,
  label: string,
): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) {
    throw new Error(`${label}가 올바르지 않습니다.`);
  }
  return normalized;
}

function boundedInteger(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number,
  label: string,
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < min || resolved > max) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return resolved;
}

class TsaOperationError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "TsaOperationError";
  }
}

function recordTsaObservation(
  observer: CryptographicOperationObserver | undefined,
  input: {
    durationMs: number;
    failureCode?: string;
    operation:
      | "tsa_certificate_status"
      | "tsa_query"
      | "tsa_submit"
      | "tsa_verify";
    outcome: "failed" | "succeeded";
  },
): void {
  try {
    observer?.record({
      at: new Date().toISOString(),
      durationMs: input.durationMs,
      ...(input.failureCode ? { failureCode: input.failureCode } : {}),
      operation: input.operation,
      outcome: input.outcome,
      service: "tsa",
    });
  } catch {
    // Telemetry must never alter timestamp behavior.
  }
}

function operationFailureCode(error: unknown): string {
  if (error instanceof CertificateStatusError) return error.code;
  if (error instanceof TsaOperationError) return error.code;
  if (error instanceof Error && error.name === "TimeoutError") {
    return "timeout";
  }
  return error instanceof Error && error.name
    ? error.name
    : "unknown_failure";
}
