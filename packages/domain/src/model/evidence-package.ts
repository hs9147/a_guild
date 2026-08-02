import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidencePackageResponse,
  EvidencePackageSummaryResponse,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";

export type EvidencePackageSnapshot = EvidencePackageResponse;

export interface CreateEvidencePackageSnapshot {
  caseId: string;
  createdAt: string;
  createdBySubject: string;
  id: string;
  integrity: EvidenceManifestIntegrity;
  manifest: EvidenceManifest;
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
      input.manifest.generatedAt !== input.createdAt ||
      input.manifest.generatedBySubject !== input.createdBySubject
    ) {
      throw new DomainValidationError(
        "증거 manifest의 생성 정보가 일치하지 않습니다.",
      );
    }

    if (
      input.integrity.algorithm !== "hmac-sha256" ||
      !input.integrity.keyId.trim() ||
      input.integrity.keyId.length > 200
    ) {
      throw new DomainValidationError(
        "증거 manifest 서명 정보가 올바르지 않습니다.",
      );
    }

    if (!/^[a-f0-9]{64}$/u.test(input.integrity.manifestSha256)) {
      throw new DomainValidationError(
        "증거 manifest SHA-256이 올바르지 않습니다.",
      );
    }

    if (!/^[a-f0-9]{64}$/u.test(input.integrity.signature)) {
      throw new DomainValidationError(
        "증거 manifest 서명이 올바르지 않습니다.",
      );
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
