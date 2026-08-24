import type {
  EvidenceManifest,
  EvidenceManifestIntegrity,
  EvidenceManifestVerificationKeyResponse,
  EvidencePackageResponse,
  EvidencePackageSummaryResponse,
  EvidenceTimestampProof,
  VerifyEvidenceManifestResponse,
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
  requireEvidenceTimestampProof,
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
import type {
  EvidenceArchiveEntry,
  EvidenceArchiveRenderer,
} from "../ports/evidence-archive-renderer.js";
import type { CaseResponseRepository } from "../ports/case-response-repository.js";
import type { CaseResponseDeliveryRepository } from "../ports/case-response-delivery.js";
import type { DetectionRepository } from "../ports/detection-repository.js";
import type { EvidenceManifestIntegrityService } from "../ports/evidence-manifest-integrity.js";
import {
  evidenceTimestampCommitmentSha256,
  type EvidenceTimestampAuthority,
} from "../ports/evidence-timestamp-authority.js";
import type { EvidencePackageRepository } from "../ports/evidence-package-repository.js";
import type { EvidencePdfRenderer } from "../ports/evidence-pdf-renderer.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";
import type { WorkRepository } from "../ports/work-repository.js";
import { presentLicense } from "../model/license.js";

export type EvidenceDownloadFormat = "csv" | "json" | "pdf" | "zip";

export interface EvidencePackageArchiveOptions {
  archiveRenderer: EvidenceArchiveRenderer;
  caseCaptureObjects?: Pick<
    VaultObjectStore,
    "inspectAndHash" | "readObject"
  >;
  caseEvidenceObjects: Pick<
    VaultObjectStore,
    "inspectAndHash" | "readObject"
  >;
  maxEntries?: number;
  maxTotalBytes?: number;
  vaultObjects: Pick<VaultObjectStore, "inspectAndHash" | "readObject">;
}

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
    private readonly archiveOptions?: EvidencePackageArchiveOptions,
    private readonly timestampAuthority?: EvidenceTimestampAuthority,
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
        attachments: combinedOrigin(
          attachmentSnapshots
            .filter((attachment) => attachment.status === "available")
            .map((attachment) =>
              attachment.origin === "provider_inbound"
                ? "provider_recorded"
                : "user_submitted",
            ),
        ),
        case: "user_submitted",
        captures: "system_generated",
        detection: "provider_recorded",
        deliveries: "system_generated",
        files: "system_generated",
        licenses: "user_submitted",
        inboundResponses: combinedOrigin(
          inboundSnapshots.map((inbound) =>
            inbound.source === "provider_webhook"
              ? "provider_recorded"
              : "user_submitted",
          ),
        ),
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
    const integrity = await this.integrity.seal(manifest);
    const timestamp: EvidenceTimestampProof | undefined =
      this.timestampAuthority
        ? await this.timestampAuthority.timestamp(
            evidenceTimestampCommitmentSha256(integrity),
            generatedAt,
          )
        : undefined;
    const evidencePackage = EvidencePackage.create({
      caseId: rightsCase.id,
      createdAt: generatedAt,
      createdBySubject: manifest.generatedBySubject,
      id: packageId,
      integrity,
      manifest,
      ...(timestamp ? { timestamp } : {}),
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
          ...(snapshot.timestamp
            ? {
                timestampAuthority: snapshot.timestamp.authority,
                timestampResponseSha256:
                  snapshot.timestamp.responseSha256,
              }
            : {}),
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

  verificationKey(
    keyId: string,
  ): EvidenceManifestVerificationKeyResponse {
    const key = this.integrity.verificationKey(keyId.trim());
    if (!key) {
      throw new DomainNotFoundError("공개 검증 키를 찾을 수 없습니다.");
    }
    return key;
  }

  verifyManifest(
    manifest: EvidenceManifest,
    integrity: EvidenceManifestIntegrity,
  ): VerifyEvidenceManifestResponse {
    return {
      algorithm: integrity.algorithm,
      keyId: integrity.keyId,
      manifestSha256: integrity.manifestSha256,
      valid: this.integrity.verify(manifest, integrity),
      verificationMode:
        integrity.algorithm === "hmac-sha256"
          ? "server_secret"
          : "public_key",
    };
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

  async exportArchive(
    workspaceId: string,
    packageId: string,
    downloadedBySubject: string,
  ): Promise<AsyncIterable<Uint8Array>> {
    const snapshot = await this.get(workspaceId, packageId);
    const options = this.archiveOptions;
    if (!options) {
      throw new DomainConflictError(
        "원본 포함 확장 증거 패키지가 구성되지 않았습니다.",
      );
    }
    const entries = await this.archiveEntries(snapshot, options);
    await this.recordDownload(snapshot, "zip", downloadedBySubject);
    return options.archiveRenderer.render(entries);
  }

  private async archiveEntries(
    snapshot: EvidencePackageResponse,
    options: EvidencePackageArchiveOptions,
  ): Promise<EvidenceArchiveEntry[]> {
    const maxEntries = boundedArchiveLimit(
      options.maxEntries,
      1_000,
      1,
      10_000,
      "확장 증거 패키지 항목 수",
    );
    const maxTotalBytes = boundedArchiveLimit(
      options.maxTotalBytes,
      1024 * 1024 * 1024,
      1,
      2 * 1024 * 1024 * 1024,
      "확장 증거 패키지 전체 크기",
    );
    const manifestBytes = new TextEncoder().encode(
      `${JSON.stringify(snapshot, null, 2)}\n`,
    );
    const readmeBytes = new TextEncoder().encode(
      [
        "Artist Guild 확장 증거 패키지",
        "",
        "manifest.json은 생성 시점에 봉인된 기본 증거 manifest와 무결성 정보를 포함합니다.",
        "timestamp에는 구성된 경우 RFC 3161 원 요청·응답과 TSA signer 상태 증명(CRL/OCSP)이 포함됩니다.",
        "originals/vault에는 manifest에 기록된 불변 Vault source가 포함됩니다.",
        "originals/case-evidence에는 manifest에 기록된 검증 완료 사용자 증거가 포함됩니다.",
        "originals/case-response-inbound에는 공급자 수신 원본 RFC822가 포함됩니다.",
        "originals/case-captures에는 manifest에 기록된 snapshot·screenshot·DOM·응답 헤더·PDF가 포함됩니다.",
        "이 패키지는 공식 저작권 등록이나 침해 여부의 법적 판정을 의미하지 않습니다.",
        "",
      ].join("\n"),
    );
    const entries: EvidenceArchiveEntry[] = [
      byteEntry("manifest.json", manifestBytes),
      byteEntry("README.txt", readmeBytes),
    ];
    if (snapshot.timestamp) {
      entries.push(
        byteEntry(
          "timestamp/request.tsq",
          Buffer.from(snapshot.timestamp.requestBase64, "base64"),
        ),
        byteEntry(
          "timestamp/response.tsr",
          Buffer.from(snapshot.timestamp.responseBase64, "base64"),
        ),
      );
      const status = snapshot.timestamp.certificateStatus;
      if (status) {
        entries.push(
          byteEntry(
            "timestamp/certificate-status/signer.cer",
            Buffer.from(status.signerCertificateBase64, "base64"),
          ),
          byteEntry(
            "timestamp/certificate-status/issuer.cer",
            Buffer.from(status.issuerCertificateBase64, "base64"),
          ),
        );
        if (status.method === "crl") {
          for (const [index, crl] of status.crls.entries()) {
            entries.push(
              byteEntry(
                `timestamp/certificate-status/crl-${String(index + 1).padStart(2, "0")}.crl`,
                Buffer.from(crl.contentBase64, "base64"),
              ),
            );
          }
        } else {
          entries.push(
            byteEntry(
              "timestamp/certificate-status/request.ocsp",
              Buffer.from(status.requestBase64, "base64"),
            ),
            byteEntry(
              "timestamp/certificate-status/response.ocsp",
              Buffer.from(status.responseBase64, "base64"),
            ),
          );
        }
      }
    }

    const currentFiles = new Map(
      (
        await this.files.findAllByWork(
          snapshot.workspaceId,
          snapshot.workId,
        )
      ).map((file) => [file.id, file]),
    );
    for (const file of [...snapshot.manifest.files].sort(
      (left, right) =>
        left.versionNumber - right.versionNumber ||
        left.id.localeCompare(right.id),
    )) {
      if (
        file.fileKind !== "source" ||
        !file.sourceStoredAt ||
        !file.sha256 ||
        file.actualSizeBytes === undefined
      ) {
        continue;
      }
      const current = currentFiles.get(file.id);
      if (
        !current ||
        current.workspaceId !== snapshot.workspaceId ||
        current.workId !== snapshot.workId ||
        current.objectKey.startsWith("source/") === false ||
        current.sha256 !== file.sha256 ||
        current.actualSizeBytes !== file.actualSizeBytes ||
        current.sourceStoredAt !== file.sourceStoredAt
      ) {
        return invalidArchiveSource("Vault source 원장");
      }
      await requireObjectIntegrity(
        options.vaultObjects,
        current.objectKey,
        file.sha256,
        file.actualSizeBytes,
        file.contentType,
      );
      entries.push({
        openBody: () => options.vaultObjects.readObject(current.objectKey),
        path: archivePath(
          "originals/vault",
          file.versionNumber,
          file.id,
          file.fileName,
        ),
        sizeBytes: file.actualSizeBytes,
      });
    }

    const currentAttachments = new Map(
      (
        await this.attachments.findAllByCase(
          snapshot.workspaceId,
          snapshot.caseId,
        )
      ).map((attachment) => [attachment.id, attachment]),
    );
    for (const attachment of [...snapshot.manifest.attachments].sort(
      (left, right) =>
        left.versionNumber - right.versionNumber ||
        left.id.localeCompare(right.id),
    )) {
      const current = currentAttachments.get(attachment.id);
      if (
        !attachment.sha256 ||
        attachment.actualSizeBytes === undefined ||
        !current ||
        current.status !== "available" ||
        !current.evidenceObjectKey ||
        current.sha256 !== attachment.sha256 ||
        current.actualSizeBytes !== attachment.actualSizeBytes ||
        current.evidenceStoredAt !== attachment.evidenceStoredAt
      ) {
        return invalidArchiveSource("사건 증거 원장");
      }
      await requireObjectIntegrity(
        options.caseEvidenceObjects,
        current.evidenceObjectKey,
        attachment.sha256,
        attachment.actualSizeBytes,
        attachment.contentType,
      );
      entries.push({
        openBody: () =>
          options.caseEvidenceObjects.readObject(current.evidenceObjectKey!),
        path: archivePath(
          "originals/case-evidence",
          attachment.versionNumber,
          attachment.id,
          attachment.fileName,
        ),
        sizeBytes: attachment.actualSizeBytes,
      });
    }

    const providerInboundResponses = [
      ...(snapshot.manifest.inboundResponses ?? []),
    ]
      .filter((inbound) => inbound.source === "provider_webhook")
      .sort(
        (left, right) =>
          left.receivedAt.localeCompare(right.receivedAt) ||
          left.id.localeCompare(right.id),
      );
    for (const [index, inbound] of providerInboundResponses.entries()) {
      const proof = inbound.providerProof;
      const original = await this.deliveries.findInboundOriginalMessage(
        snapshot.workspaceId,
        inbound.id,
      );
      if (
        !proof ||
        !original ||
        original.inboundResponseId !== inbound.id ||
        original.sha256 !== proof.originalMessageSha256 ||
        original.sizeBytes !== proof.originalMessageSizeBytes ||
        original.contentType !== proof.originalMessageContentType ||
        original.storedAt !== proof.originalMessageStoredAt
      ) {
        return invalidArchiveSource("공급자 수신 메일 원본 원장");
      }
      await requireObjectIntegrity(
        options.caseEvidenceObjects,
        original.objectKey,
        original.sha256,
        original.sizeBytes,
        original.contentType,
      );
      entries.push({
        openBody: () =>
          options.caseEvidenceObjects.readObject(original.objectKey),
        path: archivePath(
          "originals/case-response-inbound",
          index + 1,
          inbound.id,
          "original-message.eml",
        ),
        sizeBytes: original.sizeBytes,
      });
    }

    const manifestCaptureArtifacts = snapshot.manifest.captures.flatMap(
      (capture) => (capture.artifacts ?? []).map((artifact) => ({ artifact, capture })),
    );
    if (manifestCaptureArtifacts.length > 0) {
      if (!options.caseCaptureObjects) {
        throw new DomainConflictError(
          "캡처 원본 포함 확장 증거 패키지 저장소가 구성되지 않았습니다.",
        );
      }
      const currentCaptures = new Map(
        (
          await this.captures.findAllByCase(
            snapshot.workspaceId,
            snapshot.caseId,
          )
        ).map((capture) => [capture.id, capture]),
      );
      for (const { artifact, capture } of manifestCaptureArtifacts.sort(
        (left, right) =>
          left.capture.versionNumber - right.capture.versionNumber ||
          left.capture.id.localeCompare(right.capture.id) ||
          left.artifact.kind.localeCompare(right.artifact.kind),
      )) {
        const current = currentCaptures.get(capture.id);
        const currentArtifact = current?.artifacts?.find(
          (candidate) => candidate.kind === artifact.kind,
        );
        if (
          !current ||
          !currentArtifact ||
          current.workspaceId !== snapshot.workspaceId ||
          current.caseId !== snapshot.caseId ||
          currentArtifact.contentType !== artifact.contentType ||
          currentArtifact.sizeBytes !== artifact.sizeBytes ||
          currentArtifact.sha256 !== artifact.sha256 ||
          currentArtifact.capturedAt !== artifact.capturedAt
        ) {
          return invalidArchiveSource("사건 캡처 증거 원장");
        }
        await requireObjectIntegrity(
          options.caseCaptureObjects,
          currentArtifact.objectKey,
          artifact.sha256,
          artifact.sizeBytes,
          artifact.contentType,
        );
        entries.push({
          openBody: () =>
            options.caseCaptureObjects!.readObject(currentArtifact.objectKey),
          path: archivePath(
            "originals/case-captures",
            capture.versionNumber,
            capture.id,
            captureArtifactFileName(artifact.kind),
          ),
          sizeBytes: artifact.sizeBytes,
        });
      }
    }

    if (entries.length > maxEntries) {
      throw new DomainConflictError(
        `확장 증거 패키지는 최대 ${maxEntries}개 항목까지 생성할 수 있습니다.`,
      );
    }
    const totalBytes = entries.reduce(
      (sum, entry) => sum + entry.sizeBytes,
      0,
    );
    if (!Number.isSafeInteger(totalBytes) || totalBytes > maxTotalBytes) {
      throw new DomainConflictError(
        `확장 증거 패키지는 최대 ${maxTotalBytes}바이트까지 생성할 수 있습니다.`,
      );
    }
    return entries;
  }

  private requireIntegrity(snapshot: EvidencePackageResponse): void {
    if (!this.integrity.verify(snapshot.manifest, snapshot.integrity)) {
      throw new DomainConflictError(
        "증거 manifest 무결성 검증에 실패했습니다.",
      );
    }
    if (
      snapshot.timestamp &&
      snapshot.timestamp.commitmentSha256 !==
        evidenceTimestampCommitmentSha256(snapshot.integrity)
    ) {
      throw new DomainConflictError(
        "증거 manifest 독립 타임스탬프 연결 검증에 실패했습니다.",
      );
    }
    if (snapshot.timestamp) {
      try {
        requireEvidenceTimestampProof(
          snapshot.integrity,
          snapshot.timestamp,
        );
      } catch {
        throw new DomainConflictError(
          "증거 manifest 독립 타임스탬프 원문 검증에 실패했습니다.",
        );
      }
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

function byteEntry(path: string, bytes: Uint8Array): EvidenceArchiveEntry {
  return {
    openBody: async () =>
      (async function* () {
        yield bytes;
      })(),
    path,
    sizeBytes: bytes.byteLength,
  };
}

async function requireObjectIntegrity(
  objects: Pick<VaultObjectStore, "inspectAndHash">,
  objectKey: string,
  expectedSha256: string,
  expectedSizeBytes: number,
  expectedContentType: string,
): Promise<void> {
  const actual = await objects.inspectAndHash(objectKey);
  if (
    actual.sha256 !== expectedSha256 ||
    actual.sizeBytes !== expectedSizeBytes ||
    actual.contentType !== expectedContentType
  ) {
    return invalidArchiveSource("원본 객체 무결성");
  }
}

function invalidArchiveSource(label: string): never {
  throw new DomainConflictError(
    `${label}이 봉인된 증거 manifest와 일치하지 않습니다.`,
  );
}

function archivePath(
  prefix: string,
  versionNumber: number,
  id: string,
  fileName: string,
): string {
  const version = String(versionNumber).padStart(6, "0");
  const safeId = id.replace(/[^A-Za-z0-9_-]/gu, "_").slice(0, 80) || "item";
  const leaf =
    fileName
      .split(/[\\/]/u)
      .at(-1)
      ?.replace(/[\u0000-\u001f\u007f]/gu, "_")
      .replace(/^\.+/u, "")
      .slice(0, 200) || "original.bin";
  return `${prefix}/${version}-${safeId}-${leaf}`;
}

function captureArtifactFileName(kind: string): string {
  return {
    dom: "document.html",
    pdf: "document.pdf",
    response_headers: "response-headers.json",
    screenshot: "screenshot.png",
    snapshot: "response.snapshot",
  }[kind] ?? "artifact.bin";
}

function boundedArchiveLimit(
  value: number | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
  label: string,
): number {
  const result = value ?? fallback;
  if (!Number.isSafeInteger(result) || result < minimum || result > maximum) {
    throw new Error(`${label} 설정이 올바르지 않습니다.`);
  }
  return result;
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
    ["work", snapshot.manifest.work.id, "ai_classification", snapshot.manifest.work.aiDisclosure?.classification ?? "not_declared", "user_submitted"],
    ["work", snapshot.manifest.work.id, "ai_declared_by_subject", snapshot.manifest.work.aiDisclosure?.declaredBySubject ?? "legacy-unknown", "user_submitted"],
    ["work", snapshot.manifest.work.id, "ai_declared_at", snapshot.manifest.work.aiDisclosure?.declaredAt ?? "", "user_submitted"],
    ["work", snapshot.manifest.work.id, "ai_tools", (snapshot.manifest.work.aiDisclosure?.tools ?? []).join(" | "), "user_submitted"],
    ["work", snapshot.manifest.work.id, "ai_process_note", snapshot.manifest.work.aiDisclosure?.processNote ?? "", "user_submitted"],
    ["detection", snapshot.manifest.detection.id, "source_url", snapshot.manifest.detection.sourceUrl, "provider_recorded"],
    ["detection", snapshot.manifest.detection.id, "detected_at", snapshot.manifest.detection.detectedAt, "provider_recorded"],
    ["case", snapshot.manifest.case.id, "status", snapshot.manifest.case.status, "user_submitted"],
  ];

  if (snapshot.timestamp) {
    rows.push(
      ["timestamp", snapshot.id, "authority", snapshot.timestamp.authority, "provider_recorded"],
      ["timestamp", snapshot.id, "generated_at", snapshot.timestamp.generatedAt, "provider_recorded"],
      ["timestamp", snapshot.id, "policy_oid", snapshot.timestamp.policyOid, "provider_recorded"],
      ["timestamp", snapshot.id, "serial_number", snapshot.timestamp.serialNumber, "provider_recorded"],
      ["timestamp", snapshot.id, "commitment_sha256", snapshot.timestamp.commitmentSha256, "system_generated"],
      ["timestamp", snapshot.id, "response_sha256", snapshot.timestamp.responseSha256, "system_generated"],
    );
    const status = snapshot.timestamp.certificateStatus;
    if (status) {
      rows.push(
        ["timestamp_certificate_status", snapshot.id, "method", status.method, "provider_recorded"],
        ["timestamp_certificate_status", snapshot.id, "status", status.status, "provider_recorded"],
        ["timestamp_certificate_status", snapshot.id, "checked_at", status.checkedAt, "system_generated"],
        ["timestamp_certificate_status", snapshot.id, "signer_certificate_sha256", status.signerCertificateSha256, "system_generated"],
        ["timestamp_certificate_status", snapshot.id, "issuer_certificate_sha256", status.issuerCertificateSha256, "system_generated"],
      );
      if (status.method === "crl") {
        for (const [index, crl] of status.crls.entries()) {
          rows.push(
            ["timestamp_certificate_status", snapshot.id, `crl_${index + 1}_sha256`, crl.sha256, "system_generated"],
            ["timestamp_certificate_status", snapshot.id, `crl_${index + 1}_this_update`, crl.thisUpdate, "provider_recorded"],
            ["timestamp_certificate_status", snapshot.id, `crl_${index + 1}_next_update`, crl.nextUpdate, "provider_recorded"],
          );
        }
      } else {
        rows.push(
          ["timestamp_certificate_status", snapshot.id, "ocsp_produced_at", status.producedAt, "provider_recorded"],
          ["timestamp_certificate_status", snapshot.id, "ocsp_this_update", status.thisUpdate, "provider_recorded"],
          ["timestamp_certificate_status", snapshot.id, "ocsp_response_sha256", status.responseSha256, "system_generated"],
        );
      }
    }
  }

  for (const url of snapshot.manifest.work.publicationUrls ?? []) {
    rows.push(["work", snapshot.manifest.work.id, "publication_url", url, "user_submitted"]);
  }
  for (const revision of snapshot.manifest.work.revisions ?? []) {
    rows.push(
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "title", revision.title, "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "changed_by_subject", revision.changedBySubject, "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "changed_at", revision.changedAt, "system_generated"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "ai_classification", revision.aiDisclosure?.classification ?? "not_declared", "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "ai_declared_by_subject", revision.aiDisclosure?.declaredBySubject ?? "legacy-unknown", "user_submitted"],
      ["work_revision", `${snapshot.manifest.work.id}:${revision.revisionNumber}`, "ai_declared_at", revision.aiDisclosure?.declaredAt ?? "", "user_submitted"],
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
      ["capture", capture.id, "approved_by_subject", capture.approvedBySubject ?? "", "user_submitted"],
      ["capture", capture.id, "approval_reason", capture.approvalReason ?? "", "user_submitted"],
      ["capture", capture.id, "approval_expires_at", capture.approvalExpiresAt ?? "", "system_generated"],
      ["capture", capture.id, "approval_consumed_at", capture.approvalConsumedAt ?? "", "system_generated"],
      ["capture", capture.id, "session_secret_reference_hash", capture.sessionSecretReferenceHash ?? "", "system_generated"],
    );
    for (const artifact of capture.artifacts ?? []) {
      const artifactId = `${capture.id}:${artifact.kind}`;
      rows.push(
        ["capture_artifact", artifactId, "content_type", artifact.contentType, "system_generated"],
        ["capture_artifact", artifactId, "size_bytes", String(artifact.sizeBytes), "system_generated"],
        ["capture_artifact", artifactId, "sha256", artifact.sha256, "system_generated"],
        ["capture_artifact", artifactId, "captured_at", artifact.capturedAt, "system_generated"],
      );
    }
  }

  for (const attachment of snapshot.manifest.attachments ?? []) {
    const origin = attachment.origin === "provider_inbound"
      ? "provider_recorded"
      : "user_submitted";
    rows.push(
      ["attachment", attachment.id, "file_name", attachment.fileName, origin],
      ["attachment", attachment.id, "version_number", String(attachment.versionNumber), origin],
      ["attachment", attachment.id, "content_type", attachment.detectedContentType ?? attachment.contentType, origin],
      ["attachment", attachment.id, "sha256", attachment.sha256 ?? "", origin],
      ["attachment", attachment.id, "inbound_response_id", attachment.inboundResponseId ?? "", origin],
      ["attachment", attachment.id, "evidence_stored_at", attachment.evidenceStoredAt ?? "", origin],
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
    const origin = inbound.source === "provider_webhook"
      ? "provider_recorded"
      : "user_submitted";
    rows.push(
      ["inbound_response", inbound.id, "delivery_id", inbound.deliveryId, origin],
      ["inbound_response", inbound.id, "channel", inbound.channel, origin],
      ["inbound_response", inbound.id, "sender_address", inbound.senderAddress, origin],
      ["inbound_response", inbound.id, "subject", inbound.subject ?? "", origin],
      ["inbound_response", inbound.id, "received_at", inbound.receivedAt, origin],
      ["inbound_response", inbound.id, "recorded_by_subject", inbound.recordedBySubject, origin],
      ["inbound_response", inbound.id, "attachment_ids", inbound.attachmentIds.join(" | "), origin],
    );
    if (inbound.providerProof) {
      rows.push(
        ["inbound_response", inbound.id, "provider", inbound.providerProof.provider, "provider_recorded"],
        ["inbound_response", inbound.id, "provider_event_id", inbound.providerProof.eventId, "provider_recorded"],
        ["inbound_response", inbound.id, "provider_payload_sha256", inbound.providerProof.payloadSha256, "provider_recorded"],
        ["inbound_response", inbound.id, "original_message_sha256", inbound.providerProof.originalMessageSha256, "provider_recorded"],
        ["inbound_response", inbound.id, "original_message_size_bytes", String(inbound.providerProof.originalMessageSizeBytes), "provider_recorded"],
        ["inbound_response", inbound.id, "original_message_stored_at", inbound.providerProof.originalMessageStoredAt, "provider_recorded"],
      );
    }
  }

  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

function csvCell(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function combinedOrigin(
  values: Array<"provider_recorded" | "user_submitted">,
): "mixed_sources" | "provider_recorded" | "user_submitted" {
  const origins = new Set(values);
  if (origins.has("provider_recorded") && origins.has("user_submitted")) {
    return "mixed_sources";
  }
  return origins.has("provider_recorded")
    ? "provider_recorded"
    : "user_submitted";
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
