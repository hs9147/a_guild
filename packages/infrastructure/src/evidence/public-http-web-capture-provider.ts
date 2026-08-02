import { lookup } from "node:dns/promises";
import { request as requestHttp } from "node:http";
import { request as requestHttps } from "node:https";
import { BlockList, isIP } from "node:net";

import {
  WebCaptureFailure,
  type WebCaptureProvider,
  type WebCaptureResult,
} from "@artist-guild/domain";

interface ResolvedAddress {
  address: string;
  family: number;
}

export interface PublicHttpWebCaptureProviderOptions {
  maxBytes?: number;
  maxRedirects?: number;
  resolver?: (hostname: string) => Promise<ResolvedAddress[]>;
  timeoutMs?: number;
  userAgent?: string;
}

const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf",
  "application/xhtml+xml",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/html",
  "text/plain",
]);
const BLOCKED_HOST_SUFFIXES = [
  ".example",
  ".home.arpa",
  ".internal",
  ".invalid",
  ".local",
  ".localhost",
  ".test",
];
const BLOCKED_ADDRESSES = createBlockedAddresses();

export class PublicHttpWebCaptureProvider
  implements WebCaptureProvider
{
  private readonly maxBytes: number;
  private readonly maxRedirects: number;
  private readonly resolver: (
    hostname: string,
  ) => Promise<ResolvedAddress[]>;
  private readonly timeoutMs: number;
  private readonly userAgent: string;

  constructor(options: PublicHttpWebCaptureProviderOptions = {}) {
    this.maxBytes = positiveInteger(options.maxBytes, 10 * 1024 * 1024);
    this.maxRedirects = positiveInteger(options.maxRedirects, 5);
    this.timeoutMs = positiveInteger(options.timeoutMs, 10_000);
    this.userAgent =
      options.userAgent?.trim() || "ArtistGuildEvidenceCapture/1.0";
    this.resolver =
      options.resolver ??
      (async (hostname) =>
        lookup(hostname, { all: true, verbatim: true }));
  }

  async capture(sourceUrl: string): Promise<WebCaptureResult> {
    let target: URL;

    try {
      target = new URL(sourceUrl);
    } catch {
      throw new WebCaptureFailure(
        "invalid_url",
        "캡처 URL이 올바르지 않습니다.",
      );
    }

    return this.captureUrl(target, 0);
  }

  private async captureUrl(
    target: URL,
    redirectCount: number,
  ): Promise<WebCaptureResult> {
    assertSafeTarget(target);
    const addresses = await this.resolvePublicAddresses(target.hostname);
    const response = await requestPinned(
      target,
      addresses[0]!,
      this.timeoutMs,
      this.maxBytes,
      this.userAgent,
    );

    if (isRedirect(response.statusCode)) {
      if (!response.location) {
        throw new WebCaptureFailure(
          "redirect_without_location",
          "캡처 대상이 위치 정보 없이 리디렉션을 반환했습니다.",
        );
      }

      if (redirectCount >= this.maxRedirects) {
        throw new WebCaptureFailure(
          "too_many_redirects",
          "캡처 대상의 리디렉션 횟수가 제한을 초과했습니다.",
        );
      }

      let redirectTarget: URL;

      try {
        redirectTarget = new URL(response.location, target);
      } catch {
        throw new WebCaptureFailure(
          "invalid_redirect",
          "캡처 대상이 올바르지 않은 리디렉션 URL을 반환했습니다.",
        );
      }

      return this.captureUrl(redirectTarget, redirectCount + 1);
    }

    if (response.statusCode < 200 || response.statusCode > 299) {
      throw new WebCaptureFailure(
        "http_status",
        `캡처 대상이 HTTP ${response.statusCode} 상태를 반환했습니다.`,
      );
    }

    if (
      !response.contentType ||
      !ALLOWED_CONTENT_TYPES.has(response.contentType)
    ) {
      throw new WebCaptureFailure(
        "unsupported_content_type",
        "캡처 대상의 Content-Type을 지원하지 않습니다.",
      );
    }

    if (response.bytes.byteLength === 0) {
      throw new WebCaptureFailure(
        "empty_response",
        "캡처 대상이 빈 응답을 반환했습니다.",
      );
    }

    return {
      bytes: response.bytes,
      contentType: response.contentType,
      finalUrl: target.toString(),
      httpStatus: response.statusCode,
    };
  }

  private async resolvePublicAddresses(
    hostname: string,
  ): Promise<ResolvedAddress[]> {
    let addresses: ResolvedAddress[];

    try {
      addresses = isIP(hostname)
        ? [{ address: hostname, family: isIP(hostname) }]
        : await this.resolver(hostname);
    } catch {
      throw new WebCaptureFailure(
        "dns_resolution_failed",
        "캡처 대상 호스트를 확인할 수 없습니다.",
      );
    }

    if (addresses.length === 0) {
      throw new WebCaptureFailure(
        "dns_resolution_failed",
        "캡처 대상 호스트의 주소가 없습니다.",
      );
    }

    for (const address of addresses) {
      assertPublicCaptureAddress(address.address, address.family);
    }

    return addresses;
  }
}

interface PinnedResponse {
  bytes: Uint8Array;
  contentType?: string;
  location?: string;
  statusCode: number;
}

function requestPinned(
  target: URL,
  address: ResolvedAddress,
  timeoutMs: number,
  maxBytes: number,
  userAgent: string,
): Promise<PinnedResponse> {
  return new Promise((resolve, reject) => {
    const request = (target.protocol === "https:" ? requestHttps : requestHttp)(
      {
        family: address.family,
        headers: {
          accept:
            "text/html,application/xhtml+xml,application/pdf,text/plain,image/png,image/jpeg,image/webp",
          "accept-encoding": "identity",
          connection: "close",
          host: target.host,
          "user-agent": userAgent,
        },
        hostname: address.address,
        method: "GET",
        path: `${target.pathname}${target.search}`,
        port: target.protocol === "https:" ? 443 : 80,
        ...(target.protocol === "https:"
          ? { servername: target.hostname }
          : {}),
      },
      (response) => {
        const statusCode = response.statusCode ?? 0;
        const location = firstHeader(response.headers.location);

        if (isRedirect(statusCode)) {
          response.resume();
          resolve({
            bytes: new Uint8Array(),
            ...(location ? { location } : {}),
            statusCode,
          });
          return;
        }

        const encoding = firstHeader(response.headers["content-encoding"]);

        if (encoding && encoding.toLowerCase() !== "identity") {
          response.resume();
          reject(
            new WebCaptureFailure(
              "unsupported_encoding",
              "캡처 대상이 지원하지 않는 압축 응답을 반환했습니다.",
            ),
          );
          return;
        }

        const declaredLength = Number(
          firstHeader(response.headers["content-length"]),
        );

        if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
          response.resume();
          reject(
            new WebCaptureFailure(
              "response_too_large",
              "캡처 대상 응답이 허용 크기를 초과했습니다.",
            ),
          );
          return;
        }

        const chunks: Buffer[] = [];
        let sizeBytes = 0;

        response.on("data", (chunk: Buffer | string) => {
          const bytes = Buffer.from(chunk);
          sizeBytes += bytes.byteLength;

          if (sizeBytes > maxBytes) {
            response.destroy(
              new WebCaptureFailure(
                "response_too_large",
                "캡처 대상 응답이 허용 크기를 초과했습니다.",
              ),
            );
            return;
          }

          chunks.push(bytes);
        });
        response.once("error", rejectCaptureError(reject));
        response.once("end", () => {
          const rawContentType = firstHeader(response.headers["content-type"]);
          const contentType = rawContentType
            ?.split(";", 1)[0]
            ?.trim()
            .toLowerCase();
          resolve({
            bytes: Uint8Array.from(Buffer.concat(chunks)),
            ...(contentType ? { contentType } : {}),
            statusCode,
          });
        });
      },
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(
        new WebCaptureFailure(
          "timeout",
          "캡처 대상 응답 시간이 제한을 초과했습니다.",
        ),
      );
    });
    request.once("error", rejectCaptureError(reject));
    request.end();
  });
}

function rejectCaptureError(
  reject: (reason?: unknown) => void,
): (error: Error) => void {
  return (error) => {
    reject(
      error instanceof WebCaptureFailure
        ? error
        : new WebCaptureFailure(
            "network_error",
            "캡처 대상에 안전하게 연결할 수 없습니다.",
          ),
    );
  };
}

function assertSafeTarget(target: URL): void {
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new WebCaptureFailure(
      "invalid_url",
      "캡처 URL은 HTTP 또는 HTTPS여야 합니다.",
    );
  }

  if (target.username || target.password || target.port) {
    throw new WebCaptureFailure(
      "unsafe_url",
      "인증 정보나 비기본 포트가 있는 URL은 캡처할 수 없습니다.",
    );
  }

  const hostname = target.hostname.toLowerCase();

  if (
    (!isIP(hostname) && !hostname.includes(".")) ||
    hostname === "localhost" ||
    BLOCKED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new WebCaptureFailure(
      "blocked_host",
      "공개 인터넷 호스트만 캡처할 수 있습니다.",
    );
  }
}

export function assertPublicCaptureAddress(
  address: string,
  family: number,
): void {
  const normalizedFamily = family === 4 ? "ipv4" : family === 6 ? "ipv6" : undefined;
  const firstIpv6Group =
    family === 6
      ? Number.parseInt(address.split(":", 1)[0] || "0", 16)
      : undefined;

  if (
    !normalizedFamily ||
    isIP(address) !== family ||
    (family === 6 &&
      (firstIpv6Group === undefined ||
        firstIpv6Group < 0x2000 ||
        firstIpv6Group > 0x3fff)) ||
    (family === 6 && address.toLowerCase().startsWith("::ffff:")) ||
    BLOCKED_ADDRESSES.check(address, normalizedFamily)
  ) {
    throw new WebCaptureFailure(
      "blocked_address",
      "공개 인터넷 주소만 캡처할 수 있습니다.",
    );
  }
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isRedirect(statusCode: number): boolean {
  return [301, 302, 303, 307, 308].includes(statusCode);
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0 ? value! : fallback;
}

function createBlockedAddresses(): BlockList {
  const list = new BlockList();
  const ipv4: Array<[string, number]> = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.0.2.0", 24],
    ["192.88.99.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["198.51.100.0", 24],
    ["203.0.113.0", 24],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];
  const ipv6: Array<[string, number]> = [
    ["::", 128],
    ["::1", 128],
    ["64:ff9b::", 96],
    ["100::", 64],
    ["2001::", 23],
    ["2001:db8::", 32],
    ["2002::", 16],
    ["3fff::", 20],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
  ];

  for (const [network, prefix] of ipv4) {
    list.addSubnet(network, prefix, "ipv4");
  }
  for (const [network, prefix] of ipv6) {
    list.addSubnet(network, prefix, "ipv6");
  }
  return list;
}
