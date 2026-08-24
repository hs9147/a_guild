import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidencePackageResponse,
  EvidencePackageSummaryResponse,
  EvidenceTimestampProof,
  EvidenceTimestampCertificateStatusProof,
} from "@artist-guild/contracts";
import { createHash } from "node:crypto";

import { DomainValidationError } from "../errors.js";
import { evidenceTimestampCommitmentSha256 } from "../ports/evidence-timestamp-authority.js";

export type EvidencePackageSnapshot = EvidencePackageResponse;

export interface CreateEvidencePackageSnapshot {
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  id: string;
  integrity: EvidenceManifestIntegrity;
  manifest: EvidenceManifest;
  timestamp?: EvidenceTimestampProof;
  workId: string;
  workspaceId: string;
}

export class EvidencePackage {
  private constructor(private readonly state: EvidencePackageSnapshot) {}

  static create(input: CreateEvidencePackageSnapshot): EvidencePackage {
    if (input.manifest.packageId !== input.id) {
      throw new DomainValidationError(
        "증거 manifest의 패키지 식별자가 일치하지 않습니다.",
      );
    }

    if (
      input.manifest.workspaceId !== input.workspaceId ||
      input.manifest.case.workspaceId !== input.workspaceId ||
      input.manifest.detection.workspaceId !== input.workspaceId ||
      input.manifest.work.workspaceId !== input.workspaceId ||
      input.manifest.case.id !== input.caseId ||
      input.manifest.work.id !== input.workId ||
      input.manifest.detection.id !== input.manifest.case.detectionId
    ) {
      throw new DomainValidationError(
        "증거 manifest의 업무 연결 정보가 일치하지 않습니다.",
      );
    }

    if (
      input.manifest.captures.some(
        (capture) =>
          capture.workspaceId !== input.workspaceId ||
          capture.caseId !== input.caseId,
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 캡처 연결 정보가 일치하지 않습니다.",
      );
    }

    if (
      input.manifest.attachments.some(
        (attachment) =>
          attachment.workspaceId !== input.workspaceId ||
          attachment.caseId !== input.caseId ||
          attachment.status !== "available",
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 사용자 제출 첨부 연결 정보가 일치하지 않습니다.",
      );
    }

    if (
      input.manifest.responses.some(
        (response) =>
          response.workspaceId !== input.workspaceId ||
          response.caseId !== input.caseId ||
          response.status !== "approved",
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 승인 대응 문서 연결 정보가 일치하지 않습니다.",
      );
    }

    if (
      (input.manifest.deliveries ?? []).some(
        (delivery) =>
          delivery.workspaceId !== input.workspaceId ||
          delivery.caseId !== input.caseId ||
          delivery.approvedRevision.revisionNumber !==
            delivery.approvedRevisionNumber,
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 대응 발송 연결 정보가 일치하지 않습니다.",
      );
    }

    const deliveryIds = new Set(
      (input.manifest.deliveries ?? []).map((delivery) => delivery.id),
    );
    const inboundResponseIds = new Set(
      (input.manifest.inboundResponses ?? []).map((inbound) => inbound.id),
    );
    if (
      (input.manifest.inboundResponses ?? []).some(
        (inbound) =>
          inbound.workspaceId !== input.workspaceId ||
          !deliveryIds.has(inbound.deliveryId),
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 수신 응답 연결 정보가 일치하지 않습니다.",
      );
    }
    if (
      input.manifest.attachments.some(
        (attachment) =>
          attachment.origin === "provider_inbound" &&
          (!attachment.inboundResponseId ||
            !inboundResponseIds.has(attachment.inboundResponseId)),
      )
    ) {
      throw new DomainValidationError(
        "증거 manifest의 공급자 수신 첨부 연결 정보가 일치하지 않습니다.",
      );
    }

    if (
      input.manifest.generatedAt !== input.createdAt ||
      input.manifest.generatedBySubject !== input.createdBySubject
    ) {
      throw new DomainValidationError(
        "증거 manifest의 생성 정보가 일치하지 않습니다.",
      );
    }

    if (!input.integrity.keyId.trim() || input.integrity.keyId.length > 200) {
      throw new DomainValidationError(
        "증거 manifest 서명 정보가 올바르지 않습니다.",
      );
    }

    if (!/^[a-f0-9]{64}$/u.test(input.integrity.manifestSha256)) {
      throw new DomainValidationError(
        "증거 manifest SHA-256이 올바르지 않습니다.",
      );
    }

    const validSignature =
      input.integrity.algorithm === "hmac-sha256"
        ? /^[a-f0-9]{64}$/u.test(input.integrity.signature)
        : (input.integrity.algorithm === "ed25519" ||
            input.integrity.algorithm === "ed25519-sha256") &&
          /^[A-Za-z0-9_-]{86}$/u.test(input.integrity.signature);
    if (!validSignature) {
      throw new DomainValidationError(
        "증거 manifest 서명이 올바르지 않습니다.",
      );
    }

    if (input.timestamp) {
      requireEvidenceTimestampProof(input.integrity, input.timestamp);
    }

    return new EvidencePackage(structuredClone(input));
  }

  static restore(snapshot: EvidencePackageSnapshot): EvidencePackage {
    return new EvidencePackage(structuredClone(snapshot));
  }

  snapshot(): EvidencePackageSnapshot {
    return structuredClone(this.state);
  }
}

export function requireEvidenceTimestampProof(
  integrity: EvidenceManifestIntegrity,
  proof: EvidenceTimestampProof,
): void {
  const request = decodeTimestampBytes(proof.requestBase64, 64 * 1024);
  const response = decodeTimestampBytes(proof.responseBase64, 1024 * 1024);
  const valid =
    request.byteLength > 0 &&
    request.byteLength <= 64 * 1024 &&
    response.byteLength > 0 &&
    response.byteLength <= 1024 * 1024 &&
    proof.hashAlgorithm === "sha256" &&
    proof.commitmentSha256 ===
      evidenceTimestampCommitmentSha256(integrity) &&
    /^[a-f0-9]{64}$/u.test(proof.requestSha256) &&
    /^[a-f0-9]{64}$/u.test(proof.responseSha256) &&
    createHash("sha256").update(request).digest("hex") ===
      proof.requestSha256 &&
    createHash("sha256").update(response).digest("hex") ===
      proof.responseSha256 &&
    proof.authority.trim().length > 0 &&
    proof.authority.length <= 100 &&
    /^\d+(?:\.\d+)+$/u.test(proof.policyOid) &&
    proof.policyOid.length <= 200 &&
    /^(?:0x)?[A-Fa-f0-9]{1,40}$/u.test(proof.serialNumber) &&
    validTimestamp(proof.generatedAt) &&
    validTimestamp(proof.verifiedAt) &&
    proof.verifiedAt >= proof.generatedAt;
  if (!valid) {
    throw new DomainValidationError(
      "증거 manifest 독립 타임스탬프 증명이 올바르지 않습니다.",
    );
  }
  if (proof.certificateStatus) {
    requireTimestampCertificateStatusProof(
      proof.generatedAt,
      proof.certificateStatus,
    );
  }
}

function requireTimestampCertificateStatusProof(
  timestampGeneratedAt: string,
  proof: EvidenceTimestampCertificateStatusProof,
): void {
  const signer = decodeTimestampBytes(
    proof.signerCertificateBase64,
    64 * 1024,
  );
  const issuer = decodeTimestampBytes(
    proof.issuerCertificateBase64,
    64 * 1024,
  );
  const commonValid =
    proof.status === "good" &&
    validTimestamp(proof.checkedAt) &&
    Date.parse(proof.checkedAt) + 5 * 60_000 >=
      Date.parse(timestampGeneratedAt) &&
    signer.byteLength > 0 &&
    signer.byteLength <= 64 * 1024 &&
    issuer.byteLength > 0 &&
    issuer.byteLength <= 64 * 1024 &&
    /^[a-f0-9]{64}$/u.test(proof.signerCertificateSha256) &&
    /^[a-f0-9]{64}$/u.test(proof.issuerCertificateSha256) &&
    createHash("sha256").update(signer).digest("hex") ===
      proof.signerCertificateSha256 &&
    createHash("sha256").update(issuer).digest("hex") ===
      proof.issuerCertificateSha256;
  if (!commonValid) return invalidTimestampCertificateStatus();

  if (proof.method === "crl") {
    let totalBytes = 0;
    if (proof.crls.length < 1 || proof.crls.length > 20) {
      return invalidTimestampCertificateStatus();
    }
    for (const crl of proof.crls) {
      const bytes = decodeTimestampBytes(crl.contentBase64, 1024 * 1024);
      totalBytes += bytes.byteLength;
      if (
        bytes.byteLength < 1 ||
        bytes.byteLength > 1024 * 1024 ||
        !/^[a-f0-9]{64}$/u.test(crl.sha256) ||
        createHash("sha256").update(bytes).digest("hex") !== crl.sha256 ||
        !validTimestamp(crl.thisUpdate) ||
        !validTimestamp(crl.nextUpdate) ||
        crl.thisUpdate > proof.checkedAt ||
        crl.nextUpdate < proof.checkedAt
      ) {
        return invalidTimestampCertificateStatus();
      }
    }
    if (totalBytes > 4 * 1024 * 1024) {
      return invalidTimestampCertificateStatus();
    }
    return;
  }

  const request = decodeTimestampBytes(proof.requestBase64, 64 * 1024);
  const response = decodeTimestampBytes(proof.responseBase64, 1024 * 1024);
  const ocspValid =
    request.byteLength > 0 &&
    request.byteLength <= 64 * 1024 &&
    response.byteLength > 0 &&
    response.byteLength <= 1024 * 1024 &&
    /^[a-f0-9]{64}$/u.test(proof.requestSha256) &&
    /^[a-f0-9]{64}$/u.test(proof.responseSha256) &&
    createHash("sha256").update(request).digest("hex") ===
      proof.requestSha256 &&
    createHash("sha256").update(response).digest("hex") ===
      proof.responseSha256 &&
    validTimestamp(proof.producedAt) &&
    Date.parse(proof.producedAt) <= Date.parse(proof.checkedAt) + 5 * 60_000 &&
    validTimestamp(proof.thisUpdate) &&
    proof.thisUpdate <= proof.checkedAt &&
    (!proof.nextUpdate ||
      (validTimestamp(proof.nextUpdate) &&
        proof.nextUpdate >= proof.checkedAt)) &&
    (!proof.archiveCutoff ||
      (validTimestamp(proof.archiveCutoff) &&
        proof.archiveCutoff <= proof.producedAt));
  if (!ocspValid) invalidTimestampCertificateStatus();
}

function invalidTimestampCertificateStatus(): never {
  throw new DomainValidationError(
    "증거 TSA 인증서 상태 증명이 올바르지 않습니다.",
  );
}

function decodeTimestampBytes(value: string, maxBytes: number): Uint8Array {
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(value)) {
    return new Uint8Array(maxBytes + 1);
  }
  const bytes = Buffer.from(value, "base64");
  return bytes.byteLength > 0 && bytes.byteLength <= maxBytes
    ? bytes
    : new Uint8Array(maxBytes + 1);
}

function validTimestamp(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

export function summarizeEvidencePackage(
  snapshot: EvidencePackageSnapshot,
): EvidencePackageSummaryResponse {
  return {
    caseId: snapshot.caseId,
    createdAt: snapshot.createdAt,
    createdBySubject: snapshot.createdBySubject,
    id: snapshot.id,
    integrity: structuredClone(snapshot.integrity),
    workId: snapshot.workId,
    workspaceId: snapshot.workspaceId,
  };
}

export function canonicalizeEvidenceManifest(
  manifest: EvidenceManifest,
): Uint8Array {
  return new TextEncoder().encode(stableJson(manifest));
}

function stableJson(value: unknown): string {
  if (value === undefined) {
    return "null";
  }

  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${stableJson(record[key])}`,
    );
  return `{${entries.join(",")}}`;
}
