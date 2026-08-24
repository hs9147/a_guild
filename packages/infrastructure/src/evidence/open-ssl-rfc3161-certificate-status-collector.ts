import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  EvidenceTimestampCertificateStatusProof,
  EvidenceTimestampCrlArtifact,
} from "@artist-guild/contracts";

export interface Rfc3161CertificateStatusCollector {
  collect(input: {
    caFile: string;
    query: Uint8Array;
    response: Uint8Array;
    timestampGeneratedAt: string;
  }): Promise<EvidenceTimestampCertificateStatusProof>;
}

interface CommonOptions {
  commandTimeoutMs?: number;
  now?: () => Date;
  opensslPath?: string;
}

export type OpenSslRfc3161CertificateStatusCollectorOptions =
  | (CommonOptions & {
      crlFiles: string[];
      mode: "crl";
    })
  | (CommonOptions & {
      fetchImplementation?: typeof fetch;
      maximumResponseBytes?: number;
      maximumStatusAgeSeconds?: number;
      mode: "ocsp";
      ocspUrl: string;
      requireHttps?: boolean;
      timeoutMs?: number;
      validityPeriodSeconds?: number;
    });

interface TimestampCertificateIdentity {
  issuerDer: Uint8Array;
  issuerPemPath: string;
  signerDer: Uint8Array;
  signerPemPath: string;
  untrustedPemPath: string;
}

export class OpenSslRfc3161CertificateStatusCollector
  implements Rfc3161CertificateStatusCollector
{
  private readonly commandTimeoutMs: number;
  private readonly now: () => Date;
  private readonly opensslPath: string;

  constructor(
    private readonly options: OpenSslRfc3161CertificateStatusCollectorOptions,
  ) {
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
      "OpenSSL 인증서 상태 제한 시간",
    );
    this.now = options.now ?? (() => new Date());
    if (options.mode === "crl") {
      if (options.crlFiles.length < 1 || options.crlFiles.length > 20) {
        throw new Error("TSA CRL 파일은 1개 이상 20개 이하여야 합니다.");
      }
      for (const file of options.crlFiles) {
        requiredText(file, 4_096, "TSA CRL 파일 경로");
      }
    } else {
      requiredEndpoint(options.ocspUrl, options.requireHttps ?? true);
      boundedInteger(
        options.maximumResponseBytes,
        1024 * 1024,
        1,
        1024 * 1024,
        "OCSP 응답 크기",
      );
      boundedInteger(
        options.maximumStatusAgeSeconds,
        86_400,
        1,
        30 * 24 * 60 * 60,
        "OCSP 최대 상태 수명",
      );
      boundedInteger(
        options.timeoutMs,
        15_000,
        100,
        120_000,
        "OCSP 제한 시간",
      );
      boundedInteger(
        options.validityPeriodSeconds,
        300,
        0,
        86_400,
        "OCSP 시계 오차",
      );
    }
  }

  async collect(input: {
    caFile: string;
    query: Uint8Array;
    response: Uint8Array;
    timestampGeneratedAt: string;
  }): Promise<EvidenceTimestampCertificateStatusProof> {
    const checkedAt = this.now();
    if (
      Number.isNaN(checkedAt.getTime()) ||
      Number.isNaN(Date.parse(input.timestampGeneratedAt))
    ) {
      throw statusError(
        "certificate_status_invalid",
        "TSA 인증서 상태 확인 시각이 올바르지 않습니다.",
      );
    }
    const directory = await mkdtemp(
      join(tmpdir(), "artist-guild-tsa-status-"),
    );
    const queryPath = join(directory, "request.tsq");
    const responsePath = join(directory, "response.tsr");
    try {
      await writeFile(queryPath, input.query, { mode: 0o600 });
      await writeFile(responsePath, input.response, { mode: 0o600 });
      const identity = await this.extractIdentity(
        directory,
        responsePath,
        input.caFile,
      );
      const common = {
        checkedAt: checkedAt.toISOString(),
        issuerCertificateBase64: Buffer.from(identity.issuerDer).toString(
          "base64",
        ),
        issuerCertificateSha256: sha256(identity.issuerDer),
        signerCertificateBase64: Buffer.from(identity.signerDer).toString(
          "base64",
        ),
        signerCertificateSha256: sha256(identity.signerDer),
        status: "good" as const,
      };
      if (this.options.mode === "crl") {
        return {
          ...common,
          crls: await this.collectCrls(
            directory,
            queryPath,
            responsePath,
            input.caFile,
            checkedAt,
          ),
          method: "crl",
        };
      }
      return {
        ...common,
        ...(await this.collectOcsp(
          directory,
          identity,
          input.caFile,
        )),
        method: "ocsp",
      };
    } catch (error) {
      if (error instanceof CertificateStatusError) throw error;
      throw statusError(
        "certificate_status_invalid",
        "TSA 인증서 상태 검증에 실패했습니다.",
      );
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }

  private async extractIdentity(
    directory: string,
    responsePath: string,
    caFile: string,
  ): Promise<TimestampCertificateIdentity> {
    const tokenPath = join(directory, "token.p7s");
    await writeFile(
      tokenPath,
      await this.run([
        "ts",
        "-reply",
        "-in",
        responsePath,
        "-token_out",
      ], 2 * 1024 * 1024),
      { mode: 0o600 },
    );
    const tokenCertificates = pemCertificates(
      text(await this.run([
        "pkcs7",
        "-inform",
        "DER",
        "-in",
        tokenPath,
        "-print_certs",
      ], 2 * 1024 * 1024)),
    );
    if (tokenCertificates.length < 1 || tokenCertificates.length > 20) {
      throw new Error("RFC 3161 token 인증서 구성이 올바르지 않습니다.");
    }
    const cms = text(await this.run([
      "cms",
      "-cmsout",
      "-inform",
      "DER",
      "-in",
      tokenPath,
      "-print",
    ], 2 * 1024 * 1024));
    const signerIdentity = cmsSignerIdentity(cms);
    const tokenPaths: string[] = [];
    let signerPemPath: string | undefined;
    for (const [index, pem] of tokenCertificates.entries()) {
      const path = join(directory, `token-cert-${index + 1}.pem`);
      await writeFile(path, pem, { mode: 0o600 });
      tokenPaths.push(path);
      const serial = normalizeSerial(capture(
        text(await this.run(["x509", "-in", path, "-serial", "-noout"], 64 * 1024)),
        /^serial=(\S+)\s*$/imu,
      ));
      if (
        serial === signerIdentity.serial &&
        normalizedDistinguishedName(
          await this.certificateName(path, "issuer"),
        ) === signerIdentity.issuer
      ) {
        const purpose = text(await this.run([
          "x509",
          "-in",
          path,
          "-purpose",
          "-noout",
        ], 64 * 1024));
        if (/^Time Stamp signing\s*:\s*Yes\s*$/imu.test(purpose)) {
          if (signerPemPath) {
            throw new Error("RFC 3161 signer 인증서가 중복됩니다.");
          }
          signerPemPath = path;
        }
      }
    }
    if (!signerPemPath) {
      throw new Error("RFC 3161 signer 인증서를 식별할 수 없습니다.");
    }

    const caCertificates = pemCertificates(
      (await readFile(caFile, "utf8")),
    );
    if (caCertificates.length < 1 || caCertificates.length > 100) {
      throw new Error("TSA CA bundle 인증서 구성이 올바르지 않습니다.");
    }
    const caPaths: string[] = [];
    for (const [index, pem] of caCertificates.entries()) {
      const path = join(directory, `ca-cert-${index + 1}.pem`);
      await writeFile(path, pem, { mode: 0o600 });
      caPaths.push(path);
    }
    const signerIssuer = await this.certificateName(signerPemPath, "issuer");
    let issuerPemPath: string | undefined;
    for (const path of [...tokenPaths, ...caPaths]) {
      if ((await this.certificateName(path, "subject")) !== signerIssuer) {
        continue;
      }
      try {
        await this.run([
          "verify",
          "-CAfile",
          path,
          "-partial_chain",
          signerPemPath,
        ], 64 * 1024);
        issuerPemPath = path;
        break;
      } catch {
        // Matching subject names are insufficient without signature validation.
      }
    }
    if (!issuerPemPath) {
      throw new Error("RFC 3161 signer 발급 인증서를 식별할 수 없습니다.");
    }
    const untrustedPemPath = join(directory, "token-chain.pem");
    await writeFile(
      untrustedPemPath,
      tokenCertificates.join("\n"),
      { mode: 0o600 },
    );
    await this.run([
      "verify",
      "-purpose",
      "timestampsign",
      "-CAfile",
      caFile,
      "-untrusted",
      untrustedPemPath,
      signerPemPath,
    ], 64 * 1024);
    return {
      issuerDer: await this.certificateDer(issuerPemPath),
      issuerPemPath,
      signerDer: await this.certificateDer(signerPemPath),
      signerPemPath,
      untrustedPemPath,
    };
  }

  private async collectCrls(
    directory: string,
    queryPath: string,
    responsePath: string,
    caFile: string,
    checkedAt: Date,
  ): Promise<EvidenceTimestampCrlArtifact[]> {
    if (this.options.mode !== "crl") throw new Error("CRL mode required");
    const artifacts: EvidenceTimestampCrlArtifact[] = [];
    const pemCrls: string[] = [];
    let totalBytes = 0;
    for (const [index, file] of this.options.crlFiles.entries()) {
      const source = await readFile(file);
      if (source.byteLength < 1 || source.byteLength > 1024 * 1024) {
        throw new Error("TSA CRL 파일 크기가 올바르지 않습니다.");
      }
      const format = source.subarray(0, 64).toString("ascii").includes(
        "-----BEGIN X509 CRL-----",
      ) ? "PEM" : "DER";
      const der = await this.run([
        "crl",
        "-inform",
        format,
        "-in",
        file,
        "-outform",
        "DER",
      ], 1024 * 1024);
      totalBytes += der.byteLength;
      if (der.byteLength < 1 || totalBytes > 4 * 1024 * 1024) {
        throw new Error("TSA CRL 전체 크기가 올바르지 않습니다.");
      }
      const normalizedPath = join(directory, `status-${index + 1}.crl`);
      await writeFile(normalizedPath, der, { mode: 0o600 });
      await this.run([
        "crl",
        "-inform",
        "DER",
        "-in",
        normalizedPath,
        "-verify",
        "-CAfile",
        caFile,
        "-noout",
      ], 64 * 1024);
      const dates = text(await this.run([
        "crl",
        "-inform",
        "DER",
        "-in",
        normalizedPath,
        "-lastupdate",
        "-nextupdate",
        "-noout",
      ], 64 * 1024));
      const thisUpdate = opensslTime(capture(
        dates,
        /^lastUpdate=(.+?)\s*$/imu,
      ));
      const nextUpdate = opensslTime(capture(
        dates,
        /^nextUpdate=(.+?)\s*$/imu,
      ));
      if (
        Date.parse(thisUpdate) > checkedAt.getTime() ||
        Date.parse(nextUpdate) < checkedAt.getTime()
      ) {
        throw statusError(
          "certificate_status_stale",
          "TSA CRL 유효 기간이 상태 확인 시각을 포함하지 않습니다.",
        );
      }
      pemCrls.push(text(await this.run([
        "crl",
        "-inform",
        "DER",
        "-in",
        normalizedPath,
        "-outform",
        "PEM",
      ], 2 * 1024 * 1024)));
      artifacts.push({
        contentBase64: Buffer.from(der).toString("base64"),
        nextUpdate,
        sha256: sha256(der),
        thisUpdate,
      });
    }
    const combinedTrustPath = join(directory, "ca-with-crls.pem");
    await writeFile(
      combinedTrustPath,
      `${await readFile(caFile, "utf8")}\n${pemCrls.join("\n")}`,
      { mode: 0o600 },
    );
    try {
      await this.run([
        "ts",
        "-verify",
        "-queryfile",
        queryPath,
        "-in",
        responsePath,
        "-CAfile",
        combinedTrustPath,
        "-crl_check",
        "-attime",
        String(Math.floor(checkedAt.getTime() / 1000)),
      ], 64 * 1024);
    } catch {
      throw statusError(
        "certificate_status_revoked",
        "TSA signer의 CRL 상태가 유효하지 않습니다.",
      );
    }
    return artifacts;
  }

  private async collectOcsp(
    directory: string,
    identity: TimestampCertificateIdentity,
    caFile: string,
  ): Promise<Omit<
    Extract<EvidenceTimestampCertificateStatusProof, { method: "ocsp" }>,
    | "issuerCertificateBase64"
    | "issuerCertificateSha256"
    | "method"
    | "signerCertificateBase64"
    | "signerCertificateSha256"
    | "status"
  >> {
    if (this.options.mode !== "ocsp") throw new Error("OCSP mode required");
    const requestPath = join(directory, "status-request.ocsp");
    const responsePath = join(directory, "status-response.ocsp");
    await this.run([
      "ocsp",
      "-issuer",
      identity.issuerPemPath,
      "-cert",
      identity.signerPemPath,
      "-nonce",
      "-reqout",
      requestPath,
    ], 64 * 1024);
    const requestBytes = new Uint8Array(await readFile(requestPath));
    if (requestBytes.byteLength < 1 || requestBytes.byteLength > 64 * 1024) {
      throw new Error("OCSP 요청 크기가 올바르지 않습니다.");
    }
    const endpoint = requiredEndpoint(
      this.options.ocspUrl,
      this.options.requireHttps ?? true,
    );
    const httpResponse = await (
      this.options.fetchImplementation ?? fetch
    )(endpoint, {
      body: requestBytes,
      headers: {
        accept: "application/ocsp-response",
        "content-type": "application/ocsp-request",
      },
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(boundedInteger(
        this.options.timeoutMs,
        15_000,
        100,
        120_000,
        "OCSP 제한 시간",
      )),
    });
    if (!httpResponse.ok) {
      throw statusError(
        `http_${httpResponse.status}`,
        `OCSP responder가 HTTP ${httpResponse.status} 응답을 반환했습니다.`,
      );
    }
    const contentType = httpResponse.headers
      .get("content-type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (contentType !== "application/ocsp-response") {
      throw statusError(
        "invalid_content_type",
        "OCSP 응답 Content-Type이 올바르지 않습니다.",
      );
    }
    const responseBytes = await readBounded(
      httpResponse,
      boundedInteger(
        this.options.maximumResponseBytes,
        1024 * 1024,
        1,
        1024 * 1024,
        "OCSP 응답 크기",
      ),
    );
    await writeFile(responsePath, responseBytes, { mode: 0o600 });
    let output: string;
    try {
      output = text(await this.run([
        "ocsp",
        "-reqin",
        requestPath,
        "-respin",
        responsePath,
        "-CAfile",
        caFile,
        "-verify_other",
        identity.untrustedPemPath,
        "-validity_period",
        String(boundedInteger(
          this.options.validityPeriodSeconds,
          300,
          0,
          86_400,
          "OCSP 시계 오차",
        )),
        "-status_age",
        String(boundedInteger(
          this.options.maximumStatusAgeSeconds,
          86_400,
          1,
          30 * 24 * 60 * 60,
          "OCSP 최대 상태 수명",
        )),
        "-resp_text",
      ], 2 * 1024 * 1024));
    } catch {
      throw statusError(
        "certificate_status_invalid",
        "OCSP 응답 서명, nonce 또는 responder 권한 검증에 실패했습니다.",
      );
    }
    const statusLines = output.match(/^.+?:\s*(?:good|revoked|unknown)\s*$/gimu) ?? [];
    if (statusLines.length !== 1 || !/:\s*good\s*$/iu.test(statusLines[0] ?? "")) {
      throw statusError(
        "certificate_status_revoked",
        "TSA signer의 OCSP 상태가 good이 아닙니다.",
      );
    }
    const producedAt = opensslTime(capture(
      output,
      /^\s*Produced At:\s*(.+?)\s*$/imu,
    ));
    const thisUpdate = opensslTime(capture(
      output,
      /^\s*This Update:\s*(.+?)\s*$/imu,
    ));
    const nextUpdateText = optionalCapture(
      output,
      /^\s*Next Update:\s*(.+?)\s*$/imu,
    );
    const archiveCutoffText = optionalCapture(
      output,
      /^\s*OCSP Archive Cutoff:\s*(.+?)\s*$/imu,
    );
    const nextUpdate = nextUpdateText
      ? opensslTime(nextUpdateText)
      : undefined;
    const effectiveCheckedAt = this.now();
    if (Number.isNaN(effectiveCheckedAt.getTime())) {
      throw statusError(
        "certificate_status_invalid",
        "OCSP 상태 확인 완료 시각이 올바르지 않습니다.",
      );
    }
    if (
      Date.parse(thisUpdate) > effectiveCheckedAt.getTime() ||
      (nextUpdate && Date.parse(nextUpdate) < effectiveCheckedAt.getTime())
    ) {
      throw statusError(
        "certificate_status_stale",
        "OCSP 응답 유효 기간이 상태 확인 시각을 포함하지 않습니다.",
      );
    }
    return {
      ...(archiveCutoffText
        ? { archiveCutoff: opensslTime(archiveCutoffText) }
        : {}),
      ...(nextUpdate ? { nextUpdate } : {}),
      checkedAt: effectiveCheckedAt.toISOString(),
      producedAt,
      requestBase64: Buffer.from(requestBytes).toString("base64"),
      requestSha256: sha256(requestBytes),
      responseBase64: Buffer.from(responseBytes).toString("base64"),
      responseSha256: sha256(responseBytes),
      thisUpdate,
    };
  }

  private async certificateDer(path: string): Promise<Uint8Array> {
    return this.run([
      "x509",
      "-in",
      path,
      "-outform",
      "DER",
    ], 64 * 1024);
  }

  private async certificateName(
    path: string,
    type: "issuer" | "subject",
  ): Promise<string> {
    return capture(
      text(await this.run([
        "x509",
        "-in",
        path,
        `-${type}`,
        "-nameopt",
        "RFC2253",
        "-noout",
      ], 64 * 1024)),
      new RegExp(`^${type}=(.+?)\\s*$`, "imu"),
    );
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
            reject(new Error(
              detail
                ? `OpenSSL 인증서 상태 처리에 실패했습니다: ${detail}`
                : "OpenSSL 인증서 상태 처리에 실패했습니다.",
            ));
            return;
          }
          resolve(Uint8Array.from(stdout));
        },
      );
    });
  }
}

export class CertificateStatusError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "CertificateStatusError";
  }
}

function statusError(code: string, message: string): CertificateStatusError {
  return new CertificateStatusError(code, message);
}

function pemCertificates(value: string): string[] {
  return value.match(
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/gu,
  ) ?? [];
}

function cmsSignerIdentity(value: string): {
  issuer: string;
  serial: string;
} {
  const signerInfos = value.slice(value.lastIndexOf("signerInfos:"));
  const serial = optionalCapture(
    signerInfos,
    /^\s*serialNumber:\s*(\S+)\s*$/imu,
  );
  const issuer = optionalCapture(
    signerInfos,
    /^\s*issuer:\s*(.+?)\s*$/imu,
  );
  if (!serial || !issuer) {
    throw new Error("RFC 3161 signer identity를 찾을 수 없습니다.");
  }
  return {
    issuer: normalizedDistinguishedName(issuer),
    serial: normalizeSerial(serial),
  };
}

function normalizedDistinguishedName(value: string): string {
  return value.replace(/\s+/gu, "").toLowerCase();
}

function normalizeSerial(value: string): string {
  try {
    const normalized = value.trim();
    return (normalized.toLowerCase().startsWith("0x")
      ? BigInt(normalized)
      : BigInt(`0x${normalized}`)
    ).toString(16).toLowerCase();
  } catch {
    throw new Error("인증서 serial number가 올바르지 않습니다.");
  }
}

function opensslTime(value: string): string {
  const milliseconds = Date.parse(value.trim());
  if (!Number.isFinite(milliseconds)) {
    throw new Error("OpenSSL 인증서 상태 시각을 해석할 수 없습니다.");
  }
  return new Date(milliseconds).toISOString();
}

function capture(value: string, pattern: RegExp): string {
  const match = pattern.exec(value)?.[1]?.trim();
  if (!match) throw new Error("OpenSSL 인증서 상태 정보가 불완전합니다.");
  return match;
}

function optionalCapture(value: string, pattern: RegExp): string | undefined {
  return pattern.exec(value)?.[1]?.trim() || undefined;
}

function sha256(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function text(value: Uint8Array): string {
  return new TextDecoder().decode(value);
}

function requiredEndpoint(value: string, requireHttps: boolean): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(value);
  } catch {
    throw new Error("OCSP endpoint가 올바르지 않습니다.");
  }
  if (
    (endpoint.protocol !== "https:" && endpoint.protocol !== "http:") ||
    endpoint.username ||
    endpoint.password ||
    (requireHttps && endpoint.protocol !== "https:")
  ) {
    throw new Error("OCSP endpoint 보안 설정이 올바르지 않습니다.");
  }
  return endpoint;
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

async function readBounded(
  response: Response,
  maximumBytes: number,
): Promise<Uint8Array> {
  if (!response.body) throw new Error("OCSP 응답 본문이 없습니다.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maximumBytes) {
        throw new Error("OCSP 응답 크기 제한을 초과했습니다.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (total === 0) throw new Error("OCSP 응답 본문이 비어 있습니다.");
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
