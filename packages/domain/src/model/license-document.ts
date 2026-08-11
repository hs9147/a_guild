import type {
  LicenseDocumentResponse,
  LicenseRecordSnapshot,
  WorkResponse,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";

export type LicenseDocumentSnapshot = LicenseDocumentResponse;

export interface LicenseDocumentRenderInput {
  createdAt: string;
  createdBySubject: string;
  id: string;
  licenseId: string;
  licenseRevisionNumber: number;
  licenseSnapshot: LicenseRecordSnapshot;
  rendererVersion: string;
  workId: string;
  workSnapshot: WorkResponse;
  workspaceId: string;
}

export interface CreateLicenseDocumentInput
  extends LicenseDocumentRenderInput {
  documentSha256: string;
}

export class LicenseDocument {
  private constructor(private readonly state: LicenseDocumentSnapshot) {}

  static create(input: CreateLicenseDocumentInput): LicenseDocument {
    const createdAt = timestamp(input.createdAt, "문서 생성 시각");
    const documentSha256 = input.documentSha256.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/u.test(documentSha256)) {
      throw new DomainValidationError("라이선스 PDF SHA-256이 올바르지 않습니다.");
    }
    if (
      !Number.isSafeInteger(input.licenseRevisionNumber) ||
      input.licenseRevisionNumber < 1 ||
      input.licenseSnapshot.revisionNumber !== input.licenseRevisionNumber
    ) {
      throw new DomainValidationError("라이선스 문서 리비전이 올바르지 않습니다.");
    }
    if (
      input.licenseSnapshot.workspaceId !== input.workspaceId ||
      input.licenseSnapshot.workId !== input.workId ||
      input.licenseSnapshot.id !== input.licenseId ||
      input.workSnapshot.workspaceId !== input.workspaceId ||
      input.workSnapshot.id !== input.workId
    ) {
      throw new DomainValidationError(
        "라이선스 문서의 업무 연결 정보가 일치하지 않습니다.",
      );
    }
    if (
      input.licenseSnapshot.status !== "issued" &&
      input.licenseSnapshot.status !== "accepted"
    ) {
      throw new DomainValidationError(
        "발급 가능 상태의 라이선스만 문서에 고정할 수 있습니다.",
      );
    }
    return new LicenseDocument({
      createdAt,
      createdBySubject: requiredText(
        input.createdBySubject,
        "문서 생성 주체",
        500,
      ),
      documentSha256,
      id: requiredText(input.id, "문서 식별자", 200),
      licenseId: requiredText(input.licenseId, "라이선스 식별자", 200),
      licenseRevisionNumber: input.licenseRevisionNumber,
      licenseSnapshot: structuredClone(input.licenseSnapshot),
      rendererVersion: requiredText(
        input.rendererVersion,
        "PDF 렌더러 버전",
        100,
      ),
      workId: requiredText(input.workId, "작품 식별자", 200),
      workSnapshot: structuredClone(input.workSnapshot),
      workspaceId: requiredText(
        input.workspaceId,
        "작업공간 식별자",
        200,
      ),
    });
  }

  static restore(snapshot: LicenseDocumentSnapshot): LicenseDocument {
    return new LicenseDocument(structuredClone(snapshot));
  }

  snapshot(): LicenseDocumentSnapshot {
    return structuredClone(this.state);
  }
}

export function licenseDocumentRenderInput(
  snapshot: LicenseDocumentSnapshot,
): LicenseDocumentRenderInput {
  const { documentSha256: _documentSha256, ...input } = snapshot;
  return structuredClone(input);
}

function requiredText(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return date.toISOString();
}
