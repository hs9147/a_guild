import { execFile } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  EvidenceManifestIntegrity,
  EvidenceTimestampCertificateStatusProof,
  EvidenceTimestampProof,
} from "@artist-guild/contracts";
import { requireEvidenceTimestampProof } from "@artist-guild/domain";

import { OpenSslRfc3161Processor } from "./http-rfc3161-evidence-timestamp-authority.js";

export interface ArchivedRfc3161ProofVerificationResult {
  authority: string;
  certificateStatusMethod?: "crl" | "ocsp";
  certificateStatusVerified: boolean;
  checkedAt?: string;
  generatedAt: string;
  policyOid: string;
  responseSha256: string;
  serialNumber: string;
  verified: true;
}

export interface OpenSslRfc3161ArchivedProofVerifierOptions {
  commandTimeoutMs?: number;
  opensslPath?: string;
}

interface TokenIdentity {
  signerDer: Uint8Array;
  signerPemPath: string;
  tokenChainPemPath: string;
}

export class OpenSslRfc3161ArchivedProofVerifier {
  private readonly commandTimeoutMs: number;
  private readonly opensslPath: string;
  private readonly processor: OpenSslRfc3161Processor;

  constructor(options: OpenSslRfc3161ArchivedProofVerifierOptions = {}) {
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
      "OpenSSL 보관 증명 제한 시간",
    );
    this.processor = new OpenSslRfc3161Processor({
      commandTimeoutMs: this.commandTimeoutMs,
      opensslPath: this.opensslPath,
    });
  }

  async verify(input: {
    caFile: string;
    integrity: EvidenceManifestIntegrity;
    proof: EvidenceTimestampProof;
  }): Promise<ArchivedRfc3161ProofVerificationResult> {
    requireEvidenceTimestampProof(input.integrity, input.proof);
    const caFile = requiredText(
      input.caFile,
      4_096,
      "RFC 3161 TSA CA 파일 경로",
    );
    const query = new Uint8Array(
      Buffer.from(input.proof.requestBase64, "base64"),
    );
    const response = new Uint8Array(
      Buffer.from(input.proof.responseBase64, "base64"),
    );
    const metadata = await this.processor.verifyResponse(
      query,
      response,
      caFile,
    );
    if (
      metadata.generatedAt !== input.proof.generatedAt ||
      metadata.policyOid !== input.proof.policyOid ||
      normalizeSerial(metadata.serialNumber) !==
        normalizeSerial(input.proof.serialNumber)
    ) {
      throw new Error("보관된 RFC 3161 metadata가 원 응답과 일치하지 않습니다.");
    }
    if (!input.proof.certificateStatus) {
      return {
        authority: input.proof.authority,
        certificateStatusVerified: false,
        generatedAt: input.proof.generatedAt,
        policyOid: input.proof.policyOid,
        responseSha256: input.proof.responseSha256,
        serialNumber: input.proof.serialNumber,
        verified: true,
      };
    }

    const directory = await mkdtemp(
      join(tmpdir(), "artist-guild-tsa-archive-verify-"),
    );
    const queryPath = join(directory, "request.tsq");
    const responsePath = join(directory, "response.tsr");
    try {
      await writeFile(queryPath, query, { mode: 0o600 });
      await writeFile(responsePath, response, { mode: 0o600 });
      const identity = await this.extractTokenIdentity(
        directory,
        responsePath,
      );
      const status = input.proof.certificateStatus;
      await this.verifyStoredIdentity(
        directory,
        identity,
        status,
        caFile,
      );
      if (status.method === "crl") {
        await this.verifyCrlProof(
          directory,
          queryPath,
          responsePath,
          caFile,
          status,
        );
      } else {
        await this.verifyOcspProof(
          directory,
          identity,
          caFile,
          status,
        );
      }
      return {
        authority: input.proof.authority,
        certificateStatusMethod: status.method,
        certificateStatusVerified: true,
        checkedAt: status.checkedAt,
        generatedAt: input.proof.generatedAt,
        policyOid: input.proof.policyOid,
        responseSha256: input.proof.responseSha256,
        serialNumber: input.proof.serialNumber,
        verified: true,
      };
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }

  private async extractTokenIdentity(
    directory: string,
    responsePath: string,
  ): Promise<TokenIdentity> {
    const tokenPath = join(directory, "token.p7s");
    await writeFile(
      tokenPath,
      await this.run([
        "ts", "-reply", "-in", responsePath, "-token_out",
      ], 2 * 1024 * 1024),
      { mode: 0o600 },
    );
    const tokenCertificates = pemCertificates(text(await this.run([
      "pkcs7",
      "-inform",
      "DER",
      "-in",
      tokenPath,
      "-print_certs",
    ], 2 * 1024 * 1024)));
    if (tokenCertificates.length < 1 || tokenCertificates.length > 20) {
      throw new Error("RFC 3161 token 인증서 구성이 올바르지 않습니다.");
    }
    const signer = cmsSignerIdentity(text(await this.run([
      "cms",
      "-cmsout",
      "-inform",
      "DER",
      "-in",
      tokenPath,
      "-print",
    ], 2 * 1024 * 1024)));
    let signerPemPath: string | undefined;
    for (const [index, pem] of tokenCertificates.entries()) {
      const path = join(directory, `token-cert-${index + 1}.pem`);
      await writeFile(path, pem, { mode: 0o600 });
      const certificateSerial = normalizeSerial(capture(
        text(await this.run([
          "x509", "-in", path, "-serial", "-noout",
        ], 64 * 1024)),
        /^serial=(\S+)\s*$/imu,
      ));
      const certificateIssuer = normalizedDistinguishedName(capture(
        text(await this.run([
          "x509",
          "-in",
          path,
          "-issuer",
          "-nameopt",
          "RFC2253",
          "-noout",
        ], 64 * 1024)),
        /^issuer=(.+?)\s*$/imu,
      ));
      if (
        certificateSerial === signer.serial &&
        certificateIssuer === signer.issuer
      ) {
        const purpose = text(await this.run([
          "x509", "-in", path, "-purpose", "-noout",
        ], 64 * 1024));
        if (!/^Time Stamp signing\s*:\s*Yes\s*$/imu.test(purpose)) {
          throw new Error("RFC 3161 signer의 timeStamping 용도가 없습니다.");
        }
        if (signerPemPath) {
          throw new Error("RFC 3161 signer 인증서가 중복됩니다.");
        }
        signerPemPath = path;
      }
    }
    if (!signerPemPath) {
      throw new Error("RFC 3161 signer 인증서를 찾을 수 없습니다.");
    }
    const tokenChainPemPath = join(directory, "token-chain.pem");
    await writeFile(
      tokenChainPemPath,
      tokenCertificates.join("\n"),
      { mode: 0o600 },
    );
    return {
      signerDer: await this.run([
        "x509", "-in", signerPemPath, "-outform", "DER",
      ], 64 * 1024),
      signerPemPath,
      tokenChainPemPath,
    };
  }

  private async verifyStoredIdentity(
    directory: string,
    identity: TokenIdentity,
    proof: EvidenceTimestampCertificateStatusProof,
    caFile: string,
  ): Promise<void> {
    const signerDer = new Uint8Array(
      Buffer.from(proof.signerCertificateBase64, "base64"),
    );
    if (!equalBytes(identity.signerDer, signerDer)) {
      throw new Error("보관 TSA signer 인증서가 token signer와 다릅니다.");
    }
    const issuerDer = new Uint8Array(
      Buffer.from(proof.issuerCertificateBase64, "base64"),
    );
    const issuerDerPath = join(directory, "stored-issuer.cer");
    const issuerPemPath = join(directory, "stored-issuer.pem");
    await writeFile(issuerDerPath, issuerDer, { mode: 0o600 });
    await writeFile(
      issuerPemPath,
      await this.run([
        "x509",
        "-inform",
        "DER",
        "-in",
        issuerDerPath,
        "-outform",
        "PEM",
      ], 64 * 1024),
      { mode: 0o600 },
    );
    await this.run([
      "verify",
      "-CAfile",
      issuerPemPath,
      "-partial_chain",
      identity.signerPemPath,
    ], 64 * 1024);
    await this.run([
      "verify",
      "-CAfile",
      caFile,
      "-untrusted",
      identity.tokenChainPemPath,
      issuerPemPath,
    ], 64 * 1024);
  }

  private async verifyCrlProof(
    directory: string,
    queryPath: string,
    responsePath: string,
    caFile: string,
    proof: Extract<
      EvidenceTimestampCertificateStatusProof,
      { method: "crl" }
    >,
  ): Promise<void> {
    const pemCrls: string[] = [];
    for (const [index, artifact] of proof.crls.entries()) {
      const der = new Uint8Array(
        Buffer.from(artifact.contentBase64, "base64"),
      );
      const path = join(directory, `archived-${index + 1}.crl`);
      await writeFile(path, der, { mode: 0o600 });
      await this.run([
        "crl",
        "-inform",
        "DER",
        "-in",
        path,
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
        path,
        "-lastupdate",
        "-nextupdate",
        "-noout",
      ], 64 * 1024));
      if (
        opensslTime(capture(dates, /^lastUpdate=(.+?)\s*$/imu)) !==
          artifact.thisUpdate ||
        opensslTime(capture(dates, /^nextUpdate=(.+?)\s*$/imu)) !==
          artifact.nextUpdate
      ) {
        throw new Error("보관 CRL 유효 시각 metadata가 원문과 다릅니다.");
      }
      pemCrls.push(text(await this.run([
        "crl",
        "-inform",
        "DER",
        "-in",
        path,
        "-outform",
        "PEM",
      ], 2 * 1024 * 1024)));
    }
    const combinedTrustPath = join(directory, "archive-ca-with-crls.pem");
    await writeFile(
      combinedTrustPath,
      `${await readFile(caFile, "utf8")}\n${pemCrls.join("\n")}`,
      { mode: 0o600 },
    );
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
      epochSeconds(proof.checkedAt),
    ], 64 * 1024);
  }

  private async verifyOcspProof(
    directory: string,
    identity: TokenIdentity,
    caFile: string,
    proof: Extract<
      EvidenceTimestampCertificateStatusProof,
      { method: "ocsp" }
    >,
  ): Promise<void> {
    const issuerDerPath = join(directory, "ocsp-issuer.cer");
    const issuerPemPath = join(directory, "ocsp-issuer.pem");
    await writeFile(
      issuerDerPath,
      Buffer.from(proof.issuerCertificateBase64, "base64"),
      { mode: 0o600 },
    );
    await writeFile(
      issuerPemPath,
      await this.run([
        "x509",
        "-inform",
        "DER",
        "-in",
        issuerDerPath,
        "-outform",
        "PEM",
      ], 64 * 1024),
      { mode: 0o600 },
    );
    const requestPath = join(directory, "archived-request.ocsp");
    const responsePath = join(directory, "archived-response.ocsp");
    await writeFile(
      requestPath,
      Buffer.from(proof.requestBase64, "base64"),
      { mode: 0o600 },
    );
    await writeFile(
      responsePath,
      Buffer.from(proof.responseBase64, "base64"),
      { mode: 0o600 },
    );
    const expectedRequestPath = join(directory, "expected-request.ocsp");
    await this.run([
      "ocsp",
      "-issuer",
      issuerPemPath,
      "-cert",
      identity.signerPemPath,
      "-no_nonce",
      "-reqout",
      expectedRequestPath,
    ], 64 * 1024);
    const archivedRequestText = text(await this.run([
      "ocsp", "-reqin", requestPath, "-req_text",
    ], 256 * 1024));
    const expectedRequestText = text(await this.run([
      "ocsp", "-reqin", expectedRequestPath, "-req_text",
    ], 256 * 1024));
    if (
      ocspCertificateId(archivedRequestText) !==
      ocspCertificateId(expectedRequestText)
    ) {
      throw new Error("보관 OCSP 요청이 TSA signer 인증서와 연결되지 않습니다.");
    }
    const ageSeconds = Math.ceil(
      (Date.parse(proof.checkedAt) - Date.parse(proof.thisUpdate)) / 1_000,
    );
    if (ageSeconds < 0 || ageSeconds > 30 * 24 * 60 * 60) {
      throw new Error("보관 OCSP 상태 수명이 허용 범위를 벗어났습니다.");
    }
    const output = text(await this.run([
      "ocsp",
      "-reqin",
      requestPath,
      "-respin",
      responsePath,
      "-CAfile",
      caFile,
      "-verify_other",
      identity.tokenChainPemPath,
      "-validity_period",
      "300",
      "-status_age",
      String(Math.max(1, ageSeconds + 300)),
      "-attime",
      epochSeconds(proof.checkedAt),
      "-resp_text",
    ], 2 * 1024 * 1024));
    const statusLines = output.match(
      /^.+?:\s*(?:good|revoked|unknown)\s*$/gimu,
    ) ?? [];
    if (
      statusLines.length !== 1 ||
      !/:\s*good\s*$/iu.test(statusLines[0] ?? "")
    ) {
      throw new Error("보관 OCSP 응답 상태가 good이 아닙니다.");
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
    if (
      producedAt !== proof.producedAt ||
      thisUpdate !== proof.thisUpdate ||
      (nextUpdateText ? opensslTime(nextUpdateText) : undefined) !==
        proof.nextUpdate ||
      (archiveCutoffText ? opensslTime(archiveCutoffText) : undefined) !==
        proof.archiveCutoff
    ) {
      throw new Error("보관 OCSP 시각 metadata가 원문과 다릅니다.");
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
            reject(new Error(
              detail
                ? `OpenSSL 보관 TSA 증명 검증에 실패했습니다: ${detail}`
                : "OpenSSL 보관 TSA 증명 검증에 실패했습니다.",
            ));
            return;
          }
          resolve(Uint8Array.from(stdout));
        },
      );
    });
  }
}

function ocspCertificateId(value: string): string {
  const ids = value.match(/^\s*Certificate ID:\s*$/gimu) ?? [];
  if (ids.length !== 1) {
    throw new Error("OCSP 요청 certificate ID 개수가 올바르지 않습니다.");
  }
  return [
    capture(value, /^\s*Hash Algorithm:\s*(\S+)\s*$/imu).toLowerCase(),
    capture(value, /^\s*Issuer Name Hash:\s*(\S+)\s*$/imu).toLowerCase(),
    capture(value, /^\s*Issuer Key Hash:\s*(\S+)\s*$/imu).toLowerCase(),
    normalizeSerial(capture(value, /^\s*Serial Number:\s*(\S+)\s*$/imu)),
  ].join(":");
}

function cmsSignerIdentity(value: string): {
  issuer: string;
  serial: string;
} {
  const signerInfos = value.slice(value.lastIndexOf("signerInfos:"));
  const issuer = optionalCapture(
    signerInfos,
    /^\s*issuer:\s*(.+?)\s*$/imu,
  );
  const serial = optionalCapture(
    signerInfos,
    /^\s*serialNumber:\s*(\S+)\s*$/imu,
  );
  if (!issuer || !serial) {
    throw new Error("RFC 3161 signer identity가 불완전합니다.");
  }
  return {
    issuer: normalizedDistinguishedName(issuer),
    serial: normalizeSerial(serial),
  };
}

function pemCertificates(value: string): string[] {
  return value.match(
    /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/gu,
  ) ?? [];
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
    throw new Error("RFC 3161 serial number가 올바르지 않습니다.");
  }
}

function opensslTime(value: string): string {
  const milliseconds = Date.parse(value.trim());
  if (!Number.isFinite(milliseconds)) {
    throw new Error("OpenSSL 증명 시각을 해석할 수 없습니다.");
  }
  return new Date(milliseconds).toISOString();
}

function epochSeconds(value: string): string {
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw new Error("보관 증명 확인 시각이 올바르지 않습니다.");
  }
  return String(Math.floor(milliseconds / 1_000));
}

function capture(value: string, pattern: RegExp): string {
  const match = pattern.exec(value)?.[1]?.trim();
  if (!match) throw new Error("OpenSSL 보관 증명 정보가 불완전합니다.");
  return match;
}

function optionalCapture(value: string, pattern: RegExp): string | undefined {
  return pattern.exec(value)?.[1]?.trim() || undefined;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && timingSafeEqual(left, right);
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

function text(value: Uint8Array): string {
  return new TextDecoder().decode(value);
}
