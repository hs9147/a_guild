import type {
  EvidenceManifest,
  EvidencePackageResponse,
  EvidencePackageSummaryResponse,
  ApprovedCaseResponseEvidence,
  LicenseResponse,
  VaultFileResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainNotFoundError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  EvidencePackage,
  summarizeEvidencePackage,
} from "../model/evidence-package.js";
import { presentCaseCapture } from "../model/case-capture.js";
import type { LicenseSnapshot } from "../model/license.js";
import {
  monitoringDomainMatches,
} from "../model/monitoring-allowlist-entry.js";
import type { VaultFileSnapshot } from "../model/vault-file.js";
import type { WorkDependencies } from "../model/work.js";
import type { CaseRepository } from "../ports/case-repository.js";
import type { CaseCaptureRepository } from "../ports/case-capture-repository.js";
import type { CaseEvidenceAttachmentRepository } from "../ports/case-evidence-attachment-repository.js";
import type { CaseResponseRepository } from "../ports/case-response-repository.js";
import type { CaseResponseDeliveryRepository } from "../ports/case-response-delivery.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { EvidenceManifestIntegrityService } from "../ports/evidence-manifest-integrity.js";
import type { EvidencePackageRepository } from "../ports/evidence-package-repository.js";
import type { EvidencePdfRenderer } from "../ports/evidence-pdf-renderer.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";
import { presentLicense } from "../model/license.js";

export type EvidenceDownloadFormat = "csv" | "json" | "pdf";

export class EvidencePackageService {
  constructor(
    private readonly cases: CaseRepository,
    private readonly captures: CaseCaptureRepository,
    private readonly attachments: CaseEvidenceAttachmentRepository,
    private readonly responses: CaseResponseRepository,
    private readonly deliveries: CaseResponseDeliveryRepository,
    private readonly detections: DetectionRepository,
    private readonly works: WorkRepository,
    private readonly files: VaultFileRepository,
    private readonly licenses: LicenseRepository,
    private readonly packages: EvidencePackageRepository,
    private readonly integrity: EvidenceManifestIntegrityService,
    private readonly pdfRenderer: EvidencePdfRenderer,
    private readonly dependencies: WorkDependencies,
  ) {}

  async createForCase(
    workspaceId: string,
    caseId: string,
    createdBySubject: string,
  ): Promise<EvidencePackageResponse> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);

    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const [
      work,
      detection,
      files,
      licenseSnapshots,
      captures,
      attachmentSnapshots,
      responseSnapshots,
    ] = await Promise.all([
      this.works.findById(workspaceId, rightsCase.workId),
      this.detections.findById(workspaceId, rightsCase.detectionId),
      this.files.findAllByWork(workspaceId, rightsCase.workId),
      this.licenses.findAllByWorkspace(workspaceId, rightsCase.workId),
      this.captures.findAllByCase(workspaceId, rightsCase.id),
      this.attachments.findAllByCase(workspaceId, rightsCase.id),
      this.responses.findAllByCase(workspaceId, rightsCase.id),
    ]);

    const deliverySnapshots = (
      await Promise.all(
        responseSnapshots.map((response) =>
          this.deliveries.findAllByResponse(workspaceId, response.id),
        ),
      )
    ).flat();
    const inboundSnapshots = (
      await Promise.all(
        deliverySnapshots.map((delivery) =>
          this.deliveries.listInbound(workspaceId, delivery.id),
        ),
      )
    ).flat();

    if (!work || !detection) {
      throw new DomainConflictError(
        "사건에 연결된 작품 또는 탐지 기록을 찾을 수 없습니다.",
      );
    }

    if (
      detection.workId !== work.id ||
      rightsCase.workId !== work.id ||
      rightsCase.detectionId !== detection.id
    ) {
      throw new DomainConflictError(
        "사건·작품·탐지 연결 정보가 일치하지 않습니다.",
      );
    }

    const now = this.dependencies.clock.now();
    const generatedAt = now.toISOString();
    const packageId = this.dependencies.ids.next();
    const manifest: EvidenceManifest = {
      attachments: attachmentSnapshots
        .filter((attachment) => attachment.status === "available")
        .map((attachment) => {
          const {
            evidenceObjectKey: _evidenceObjectKey,
            uploadObjectKey: _uploadObjectKey,
            ...response
          } = structuredClone(attachment);
          return response;
        }),
      case: structuredClone(rightsCase),
      captures: captures.map(presentCaseCapture),
      detection: structuredClone(detection),
      deliveries: deliverySnapshots.map((delivery) =>
        structuredClone(delivery),
      ),
      disclosures: [
        "이 패키지는 Artist Guild가 보유한 기록의 생성 시점 스냅샷입니다.",
        "해시와 타임스탬프는 자료 무결성 보조 수단이며 공식 저작권 등록이나 권리 귀속의 확정적 증명이 아닙니다.",
        "이미지 탐지 결과는 참고 신호이며 침해 여부의 법적 판정이 아닙니다.",
        "기본 패키지는 원본 파일 바이트를 포함하지 않습니다.",
      ],
      files: files.map(publicVaultFile),
      generatedAt,
      generatedBySubject: requiredSubject(createdBySubject),
      inboundResponses: inboundSnapshots.map((inbound) =>
        structuredClone(inbound),
      ),
      licenses: relatedLicenses(
        licenseSnapshots,
        detection.domain,
        now,
      ),
      packageId,
      recordOrigins: {
        attachments: "user_submitted",
        case: "user_submitted",
        captures: "system_generated",
        detection: "provider_recorded",
        deliveries: "system_generated",
        files: "system_generated",
        licenses: "user_submitted",
        inboundResponses: "user_submitted",
        responses: "user_submitted",
        work: "user_submitted",
      },
      responses: responseSnapshots
        .filter((response) => response.status === "approved")
        .map(approvedResponseEvidence),
      schemaVersion: 1,
      work: structuredClone(work),
      workspaceId,
    };
    const integrity = this.integrity.seal(manifest);
    const evidencePackage = EvidencePackage.create({
      caseId: rightsCase.id,
      createdAt: generatedAt,
      createdBySubject: manifest.generatedBySubject,
      id: packageId,
      integrity,
      manifest,
      workId: work.id,
      workspaceId,
    });
    const snapshot = evidencePackage.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "evidence_package",
        occurredAt: snapshot.createdAt,
        payload: {
          caseId: snapshot.caseId,
          manifestSha256: snapshot.integrity.manifestSha256,
          workId: snapshot.workId,
        },
        type: "evidence.package.created",
        workspaceId,
      },
      this.dependencies,
    );

    await this.packages.save(evidencePackage, [event]);
    return snapshot;
  }

  async get(
    workspaceId: string,
    packageId: string,
  ): Promise<EvidencePackageResponse> {
    const snapshot = await this.packages.findById(workspaceId, packageId);

    if (!snapshot) {
      throw new DomainNotFoundError("증거 패키지를 찾을 수 없습니다.");
    }

    this.requireIntegrity(snapshot);
    return snapshot;
  }

  async list(
    workspaceId: string,
    caseId: string,
  ): Promise<EvidencePackageSummaryResponse[]> {
    const snapshots = await this.packages.findAllByCase(
      workspaceId,
      caseId,
    );

    for (const snapshot of snapshots) {
      this.requireIntegrity(snapshot);
    }

    return snapshots.map(summarizeEvidencePackage);
  }

  async renderPdf(
    workspaceId: string,
    packageId: string,
    downloadedBySubject: string,
  ): Promise<Uint8Array> {
    const snapshot = await this.get(workspaceId, packageId);
    const bytes = await this.pdfRenderer.render(snapshot);
    await this.recordDownload(snapshot, "pdf", downloadedBySubject);
    return bytes;
  }

  async exportJson(
    workspaceId: string,
    packageId: string,
    downloadedBySubject: string,
  ): Promise<string> {
    const snapshot = await this.get(workspaceId, packageId);
    const body = `${JSON.stringify(snapshot, null, 2)}\n`;
    await this.recordDownload(snapshot, "json", downloadedBySubject);
    return body;
  }

  async exportCsv(
    workspaceId: string,
    packageId: string,
    downloadedBySubject: string,
  ): Promise<string> {
    const snapshot = await this.get(workspaceId, packageId);
    const body = toEvidenceCsv(snapshot);
    await this.recordDownload(snapshot, "csv", downloadedBySubject);
    return body;
  }

  private requireIntegrity(snapshot: EvidencePackageResponse): void {
    if (!this.integrity.verify(snapshot.manifest, snapshot.integrity)) {
      throw new DomainConflictError(
        "증거 manifest 무결성 검증에 실패했습니다.",
      );
    }
  }

  private async recordDownload(
    snapshot: EvidencePackageResponse,
    format: EvidenceDownloadFormat,
    downloadedBySubject: string,
  ): Promise<void> {
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "evidence_package",
        payload: {
          downloadedBySubject: requiredSubject(downloadedBySubject),
          format,
          manifestSha256: snapshot.integrity.manifestSha256,
        },
        type: "evidence.package.downloaded",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );
    await this.packages.appendEvent(snapshot.workspaceId, event);
  }
}

function publicVaultFile(file: VaultFileSnapshot): VaultFileResponse {
  const {
    derivativeObjectKey: _derivativeObjectKey,
    objectKey: _objectKey,
    ...response
  } = file;
  return structuredClone(response);
}

function relatedLicenses(
  snapshots: LicenseSnapshot[],
  detectionDomain: string,
  now: Date,
): LicenseResponse[] {
  return snapshots
    .filter((license) =>
      license.domains.some((rule) =>
        monitoringDomainMatches(detectionDomain, rule),
      ),
    )
    .map((license) => presentLicense(license, now));
}

function requiredSubject(value: string): string {
  const normalized = value.trim();

  if (!normalized || normalized.length > 500) {
    throw new DomainConflictError("사용자 식별자가 올바르지 않습니다.");
  }

  return normalized;
}

function toEvidenceCsv(snapshot: EvidencePackageResponse): string {
  const rows: string[][] = [
    ["category", "record_id", "field", "value", "origin"],
    ["package", snapshot.id, "manifest_sha256", snapshot.integrity.manifestSha256, "system_generated"],
    ["work", snapshot.manifest.work.id, "title", snapshot.manifest.work.title, "user_submitted"],
    ["work", snapshot.manifest.work.id, "created_by_subject", snapshot.manifest.work.createdBySubject ?? "legacy-unknown", "user_submitted"],
    ["work", snapshot.manifest.work.id, "registered_at", snapshot.manifest.work.createdAt, "system_generated"],
    ["work", snapshot.manifest.work.id, "authored_at", snapshot.manifest.work.authoredAt ?? "", "user_submitted"],
    ["work", snapshot.manifest.work.id, "first_published_at", snapshot.manifest.work.firstPublishedAt ?? "", "user_submitted"],
    ["detection", snapshot.manifest.detection.id, "source_url", snapshot.manifest.detection.sourceUrl, "provider_recorded"],
    ["detection", snapshot.manifest.detection.id, "detected_at", snapshot.manifest.detection.detectedAt, "provider_recorded"],
    ["case", snapshot.manifest.case.id, "status", snapshot.manifest.case.status, "user_submitted"],
  ];

  for (const url of snapshot.manifest.work.publicationUrls ?? []) {
    rows.push(["work", snapshot.manifest.work.id, "publication_url", url, "user_submitted"]);
  }
  for (const revision of snapshot.manifest.work.revisions ?? []) {
    rows.push(
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "title", revision.title, "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "changed_by_subject", revision.changedBySubject, "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "changed_at", revision.changedAt, "system_generated"],
    );
  }

  for (const file of snapshot.manifest.files) {
    rows.push(
      ["file", file.id, "file_name", file.fileName, "system_generated"],
      ["file", file.id, "version_number", String(file.versionNumber), "system_generated"],
      ["file", file.id, "sha256", file.sha256 ?? "", "system_generated"],
      ["file", file.id, "received_at", file.receivedAt ?? "", "system_generated"],
    );
  }

  for (const capture of snapshot.manifest.captures ?? []) {
    rows.push(
      ["capture", capture.id, "source_url", capture.sourceUrl, "system_generated"],
      ["capture", capture.id, "capture_type", capture.captureType ?? "http_snapshot", "system_generated"],
      ["capture", capture.id, "version_number", String(capture.versionNumber), "system_generated"],
      ["capture", capture.id, "status", capture.status, "system_generated"],
      ["capture", capture.id, "sha256", capture.sha256 ?? "", "system_generated"],
      ["capture", capture.id, "completed_at", capture.completedAt ?? "", "system_generated"],
      ["capture", capture.id, "browser_renderer", capture.browserRenderer ?? "", "system_generated"],
      ["capture", capture.id, "screenshot_height", capture.screenshotHeight?.toString() ?? "", "system_generated"],
      ["capture", capture.id, "screenshot_width", capture.screenshotWidth?.toString() ?? "", "system_generated"],
    );
  }

  for (const attachment of snapshot.manifest.attachments ?? []) {
    rows.push(
      ["attachment", attachment.id, "file_name", attachment.fileName, "user_submitted"],
      ["attachment", attachment.id, "version_number", String(attachment.versionNumber), "user_submitted"],
      ["attachment", attachment.id, "content_type", attachment.detectedContentType ?? attachment.contentType, "user_submitted"],
      ["attachment", attachment.id, "sha256", attachment.sha256 ?? "", "user_submitted"],
      ["attachment", attachment.id, "evidence_stored_at", attachment.evidenceStoredAt ?? "", "user_submitted"],
    );
  }

  for (const license of snapshot.manifest.licenses) {
    rows.push(
      ["license", license.id, "buyer_name", license.buyerName, "user_submitted"],
      ["license", license.id, "status", license.status, "user_submitted"],
      ["license", license.id, "valid_from", license.validFrom, "user_submitted"],
      ["license", license.id, "valid_until", license.validUntil, "user_submitted"],
    );
  }

  for (const response of snapshot.manifest.responses ?? []) {
    rows.push(
      ["response", response.id, "response_type", response.responseType, "user_submitted"],
      ["response", response.id, "revision_number", String(response.approvedRevision.revisionNumber), "user_submitted"],
      ["response", response.id, "channel", response.approvedRevision.channel, "user_submitted"],
      ["response", response.id, "recipient_address", response.approvedRevision.recipientAddress, "user_submitted"],
      ["response", response.id, "subject", response.approvedRevision.subject, "user_submitted"],
      ["response", response.id, "approved_at", response.approvedAt, "user_submitted"],
      ["response", response.id, "approved_by_subject", response.approvedBySubject, "user_submitted"],
    );
  }

  for (const delivery of snapshot.manifest.deliveries ?? []) {
    rows.push(
      ["delivery", delivery.id, "response_id", delivery.responseId, "system_generated"],
      ["delivery", delivery.id, "revision_number", String(delivery.approvedRevisionNumber), "system_generated"],
      ["delivery", delivery.id, "provider", delivery.provider, "system_generated"],
      ["delivery", delivery.id, "provider_message_id", delivery.providerMessageId ?? "", "system_generated"],
      ["delivery", delivery.id, "status", delivery.status, "system_generated"],
      ["delivery", delivery.id, "attempts", String(delivery.attempts), "system_generated"],
      ["delivery", delivery.id, "submitted_at", delivery.submittedAt ?? "", "system_generated"],
      ["delivery", delivery.id, "delivered_at", delivery.deliveredAt ?? "", "system_generated"],
      ["delivery", delivery.id, "bounced_at", delivery.bouncedAt ?? "", "system_generated"],
    );
  }

  for (const inbound of snapshot.manifest.inboundResponses ?? []) {
    rows.push(
      ["inbound_response", inbound.id, "delivery_id", inbound.deliveryId, "user_submitted"],
      ["inbound_response", inbound.id, "channel", inbound.channel, "user_submitted"],
      ["inbound_response", inbound.id, "sender_address", inbound.senderAddress, "user_submitted"],
      ["inbound_response", inbound.id, "subject", inbound.subject ?? "", "user_submitted"],
      ["inbound_response", inbound.id, "received_at", inbound.receivedAt, "user_submitted"],
      ["inbound_response", inbound.id, "recorded_by_subject", inbound.recordedBySubject, "user_submitted"],
    );
  }

  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function approvedResponseEvidence(
  response: import("../model/case-response.js").CaseResponseSnapshot,
): ApprovedCaseResponseEvidence {
  const approvedRevision = response.revisions.find(
    (revision) =>
      revision.revisionNumber === response.approvedRevisionNumber,
  );
  if (
    response.status !== "approved" ||
    !response.approvedAt ||
    !response.approvedBySubject ||
    !approvedRevision
  ) {
    throw new DomainConflictError(
      "승인된 대응 문서의 리비전 정보가 완전하지 않습니다.",
    );
  }
  return {
    approvedAt: response.approvedAt,
    approvedBySubject: response.approvedBySubject,
    approvedRevision: structuredClone(approvedRevision),
    caseId: response.caseId,
    createdAt: response.createdAt,
    createdBySubject: response.createdBySubject,
    id: response.id,
    responseType: response.responseType,
    status: "approved",
    workspaceId: response.workspaceId,
  };
}
