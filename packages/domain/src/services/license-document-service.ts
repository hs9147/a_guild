import { createHash } from "node:crypto";

import type { LicenseDocumentResponse } from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  LicenseDocument,
  licenseDocumentRenderInput,
  type LicenseDocumentRenderInput,
} from "../model/license-document.js";
import { presentLicense } from "../model/license.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseDocumentRepository } from "../ports/license-document-repository.js";
import type { LicensePdfRenderer } from "../ports/license-pdf-renderer.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

export class LicenseDocumentService {
  constructor(
    private readonly licenses: LicenseRepository,
    private readonly works: WorkRepository,
    private readonly documents: LicenseDocumentRepository,
    private readonly renderer: LicensePdfRenderer,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    workspaceId: string,
    licenseId: string,
    createdBySubject: string,
  ): Promise<LicenseDocumentResponse> {
    const normalizedSubject = subject(createdBySubject, "문서 생성 주체");
    const license = await this.licenses.findById(workspaceId, licenseId);
    if (!license) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    if (license.status !== "issued" && license.status !== "accepted") {
      throw new DomainConflictError(
        "발급되었거나 수락된 라이선스만 PDF 문서로 고정할 수 있습니다.",
      );
    }
    const existing = await this.documents.findByLicenseRevision(
      workspaceId,
      licenseId,
      license.revisionNumber,
    );
    if (existing) {
      return existing;
    }
    const work = await this.works.findById(workspaceId, license.workId);
    if (!work) {
      throw new DomainConflictError(
        "라이선스에 연결된 작품을 찾을 수 없습니다.",
      );
    }
    const now = this.dependencies.clock.now();
    const createdAt = now.toISOString();
    const renderInput: LicenseDocumentRenderInput = {
      createdAt,
      createdBySubject: normalizedSubject,
      id: this.dependencies.ids.next(),
      licenseId,
      licenseRevisionNumber: license.revisionNumber,
      licenseSnapshot: presentLicense(license, now),
      rendererVersion: this.renderer.rendererVersion,
      workId: work.id,
      workSnapshot: structuredClone(work),
      workspaceId,
    };
    const bytes = await this.renderer.render(renderInput);
    const document = LicenseDocument.create({
      ...renderInput,
      documentSha256: sha256(bytes),
    });
    const snapshot = document.snapshot();
    await this.documents.save(document, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "license_document",
          occurredAt: snapshot.createdAt,
          payload: {
            documentSha256: snapshot.documentSha256,
            licenseId,
            licenseRevisionNumber: snapshot.licenseRevisionNumber,
            workId: snapshot.workId,
          },
          type: "license.document.created",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return (
      (await this.documents.findByLicenseRevision(
        workspaceId,
        licenseId,
        license.revisionNumber,
      )) ?? snapshot
    );
  }

  async get(workspaceId: string, documentId: string) {
    const document = await this.documents.findById(workspaceId, documentId);
    if (!document) {
      throw new DomainNotFoundError("라이선스 문서를 찾을 수 없습니다.");
    }
    return document;
  }

  async list(workspaceId: string, licenseId: string) {
    if (!(await this.licenses.findById(workspaceId, licenseId))) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    return this.documents.findAllByLicense(workspaceId, licenseId);
  }

  async renderPdf(
    workspaceId: string,
    documentId: string,
    downloadedBySubject: string,
  ): Promise<Uint8Array> {
    const normalizedSubject = subject(
      downloadedBySubject,
      "문서 다운로드 주체",
    );
    const snapshot = await this.get(workspaceId, documentId);
    const bytes = await this.renderVerified(snapshot);
    await this.documents.appendEvent(
      workspaceId,
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "license_document",
          payload: {
            documentSha256: snapshot.documentSha256,
            downloadedBySubject: normalizedSubject,
            licenseId: snapshot.licenseId,
          },
          type: "license.document.downloaded",
          workspaceId,
        },
        this.dependencies,
      ),
    );
    return bytes;
  }

  async renderForSignature(
    workspaceId: string,
    documentId: string,
  ): Promise<Uint8Array> {
    return this.renderVerified(await this.get(workspaceId, documentId));
  }

  private async renderVerified(
    snapshot: LicenseDocumentResponse,
  ): Promise<Uint8Array> {
    const bytes = await this.renderer.render(
      licenseDocumentRenderInput(snapshot),
    );
    if (sha256(bytes) !== snapshot.documentSha256) {
      throw new DomainConflictError(
        "라이선스 PDF 재현 무결성 검증에 실패했습니다.",
      );
    }
    return bytes;
  }
}

function subject(value: string, field: string): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > 500) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
