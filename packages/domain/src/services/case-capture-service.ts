import { createHash } from "node:crypto";

import type {
  CaseCaptureArtifactKind,
  CaseCaptureArtifactResponse,
  CaseCaptureResponse,
  CaseCaptureType,
  CreateCaseCaptureArtifactDownloadResponse,
  CreateCaseCaptureDownloadResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  CaseCapture,
  type CaseCaptureArtifactSnapshot,
  type CaseCaptureSnapshot,
  normalizeCaseCaptureUrl,
  presentCaseCapture,
} from "../model/case-capture.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseCaptureRepository } from "../ports/case-capture-repository.js";
import type { CaseRepository } from "../ports/case-repository.js";
import type { VaultObjectStore } from "../ports/vault-object-store.js";
import {
  VaultDownloadAuthorizationError,
  VaultObjectNotFoundError,
} from "../ports/vault-object-store.js";
import {
  WebCaptureFailure,
  type ApprovedLivePageCaptureProvider,
  type CaseCaptureObjectStore,
  type WebCaptureProvider,
} from "../ports/web-capture.js";

export interface CaseCaptureProcessor {
  approvedLivePageProvider?: ApprovedLivePageCaptureProvider;
  browserScreenshotProvider?: WebCaptureProvider;
  objectStore: CaseCaptureObjectStore;
  provider: WebCaptureProvider;
}

export interface AuthenticatedCaseCaptureRequest {
  approvalExpiresAt: string;
  approvalReason: string;
  riskAcknowledged: true;
  sessionSecretReference: string;
  sourceUrl: string;
}

export interface CaseCaptureServiceOptions {
  liveCaptureSecretReferencePrefix?: string;
  maximumLiveCaptureApprovalTtlMs?: number;
}

export interface CaseCaptureDownloadOptions {
  downloadTtlMs?: number;
  objects: Pick<VaultObjectStore, "createDownloadTarget" | "inspectAndHash" | "readDownloadTarget">;
}

export class CaseCaptureService {
  private readonly downloadTtlMs: number;

  constructor(
    private readonly cases: CaseRepository,
    private readonly captures: CaseCaptureRepository,
    private readonly dependencies: RightsCaseDependencies,
    private readonly processor?: CaseCaptureProcessor,
    private readonly downloadOptions?: CaseCaptureDownloadOptions,
    private readonly options: CaseCaptureServiceOptions = {},
  ) {
    this.downloadTtlMs = downloadOptions?.downloadTtlMs ?? 5 * 60_000;
    if (
      !Number.isSafeInteger(this.downloadTtlMs) ||
      this.downloadTtlMs < 1 ||
      this.downloadTtlMs > 15 * 60_000
    ) {
      throw new Error("사건 캡처 다운로드 TTL이 올바르지 않습니다.");
    }
    const maximumLiveCaptureApprovalTtlMs =
      this.options.maximumLiveCaptureApprovalTtlMs ?? 15 * 60_000;
    if (
      !Number.isSafeInteger(maximumLiveCaptureApprovalTtlMs) ||
      maximumLiveCaptureApprovalTtlMs < 1 ||
      maximumLiveCaptureApprovalTtlMs > 15 * 60_000
    ) {
      throw new Error("로그인 세션 캡처 승인 TTL 상한이 올바르지 않습니다.");
    }
  }

  async requestAuthenticated(
    workspaceId: string,
    caseId: string,
    approvedBySubject: string,
    input: AuthenticatedCaseCaptureRequest,
  ): Promise<CaseCaptureResponse> {
    if (input.riskAcknowledged !== true) {
      throw new DomainForbiddenError("로그인 세션 캡처 위험 확인이 필요합니다.");
    }
    const prefix = this.options.liveCaptureSecretReferencePrefix?.trim();
    if (
      !prefix ||
      !prefix.startsWith("aws-secrets-manager:") ||
      !prefix.endsWith("/")
    ) {
      throw new DomainConflictError("로그인 세션 캡처 승인 기능이 구성되지 않았습니다.");
    }
    const sessionSecretReference = input.sessionSecretReference.trim();
    if (!sessionSecretReference.startsWith(prefix)) {
      throw new DomainForbiddenError("허용되지 않은 로그인 세션 비밀 참조입니다.");
    }
    const rightsCase = await this.cases.findById(workspaceId, caseId);
    if (!rightsCase) throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    const requestedAt = this.dependencies.clock.now().toISOString();
    let approvalExpiresAt: string;
    try {
      approvalExpiresAt = new Date(input.approvalExpiresAt).toISOString();
    } catch {
      throw new DomainValidationError("로그인 세션 캡처 승인 만료 시각이 올바르지 않습니다.");
    }
    const maximumTtlMs = this.options.maximumLiveCaptureApprovalTtlMs ?? 15 * 60_000;
    const ttlMs = Date.parse(approvalExpiresAt) - Date.parse(requestedAt);
    if (ttlMs < 1 || ttlMs > maximumTtlMs) {
      throw new DomainConflictError("로그인 세션 캡처 승인이 허용된 유효기간을 벗어났습니다.");
    }
    const captureId = this.dependencies.ids.next();
    const normalizedUrl = normalizeCaseCaptureUrl(input.sourceUrl);
    const captureType: CaseCaptureType = "authenticated_browser_screenshot";
    const event = createOutboxEvent(
      {
        aggregateId: captureId,
        aggregateType: "case_capture",
        occurredAt: requestedAt,
        payload: {
          approvalExpiresAt,
          captureType,
          caseId: rightsCase.id,
          sourceOrigin: new URL(normalizedUrl).origin,
        },
        type: "case.capture.requested",
        workspaceId,
      },
      this.dependencies,
    );
    const snapshot = await this.captures.createRequested(
      {
        approvalExpiresAt,
        approvalReason: input.approvalReason,
        approvedAt: requestedAt,
        approvedBySubject,
        caseId: rightsCase.id,
        captureType,
        id: captureId,
        requestedAt,
        requestedBySubject: approvedBySubject,
        sessionSecretReference,
        sessionSecretReferenceHash: createHash("sha256").update(sessionSecretReference).digest("hex"),
        sourceUrl: normalizedUrl,
        workspaceId,
      },
      [event],
    );
    return presentCaseCapture(snapshot);
  }

  async request(
    workspaceId: string,
    caseId: string,
    requestedBySubject: string,
    sourceUrl?: string,
    captureType: CaseCaptureType = "http_snapshot",
  ): Promise<CaseCaptureResponse> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);

    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const requestedAt = this.dependencies.clock.now().toISOString();
    const captureId = this.dependencies.ids.next();
    const normalizedUrl = normalizeCaseCaptureUrl(
      sourceUrl ?? rightsCase.subjectUrl,
    );
    const event = createOutboxEvent(
      {
        aggregateId: captureId,
        aggregateType: "case_capture",
        occurredAt: requestedAt,
        payload: { captureType, caseId: rightsCase.id },
        type: "case.capture.requested",
        workspaceId,
      },
      this.dependencies,
    );
    const snapshot = await this.captures.createRequested(
      {
        caseId: rightsCase.id,
        captureType,
        id: captureId,
        requestedAt,
        requestedBySubject,
        sourceUrl: normalizedUrl,
        workspaceId,
      },
      [event],
    );
    return presentCaseCapture(snapshot);
  }

  async list(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseCaptureResponse[]> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);

    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const captures = await this.captures.findAllByCase(
      workspaceId,
      caseId,
    );
    return captures.map(presentCaseCapture);
  }

  async execute(
    workspaceId: string,
    captureId: string,
  ): Promise<CaseCaptureResponse> {
    const snapshot = await this.captures.findById(
      workspaceId,
      captureId,
    );

    if (!snapshot) {
      throw new DomainNotFoundError("캡처 요청을 찾을 수 없습니다.");
    }

    if (snapshot.status !== "requested") {
      return presentCaseCapture(snapshot);
    }

    if (!this.processor) {
      throw new Error("사건 URL 캡처 처리기가 구성되지 않았습니다.");
    }

    try {
      if (
        snapshot.captureType === "authenticated_browser_screenshot" &&
        Date.parse(snapshot.approvalExpiresAt ?? "") <= this.dependencies.clock.now().getTime()
      ) {
        throw new WebCaptureFailure("live_capture_approval_expired", "로그인 세션 캡처 승인이 만료되었습니다.");
      }
      if (
        snapshot.captureType === "authenticated_browser_screenshot" &&
        (!snapshot.sessionSecretReference ||
          !this.options.liveCaptureSecretReferencePrefix ||
          !snapshot.sessionSecretReference.startsWith(
            this.options.liveCaptureSecretReferencePrefix,
          ))
      ) {
        throw new WebCaptureFailure(
          "live_capture_session_reference_rejected",
          "로그인 세션 비밀 참조가 허용된 경계와 일치하지 않습니다.",
        );
      }
      const provider =
        snapshot.captureType === "authenticated_browser_screenshot"
          ? this.processor.approvedLivePageProvider
          : snapshot.captureType === "browser_screenshot"
          ? this.processor.browserScreenshotProvider
          : this.processor.provider;
      if (!provider) {
        throw new WebCaptureFailure(
          snapshot.captureType === "authenticated_browser_screenshot"
            ? "live_capture_unavailable"
            : "browser_capture_unavailable",
          snapshot.captureType === "authenticated_browser_screenshot"
            ? "격리 live-page 캡처 처리기가 구성되지 않았습니다."
            : "격리 브라우저 스크린샷 처리기가 구성되지 않았습니다.",
        );
      }
      const result = snapshot.captureType === "authenticated_browser_screenshot"
        ? await (provider as ApprovedLivePageCaptureProvider).capture({
            sessionSecretReference: snapshot.sessionSecretReference!,
            sourceUrl: snapshot.sourceUrl,
          })
        : await (provider as WebCaptureProvider).capture(snapshot.sourceUrl);
      const capturedAt = this.dependencies.clock.now().toISOString();
      const artifactSources = captureArtifactSources(snapshot.captureType, result);
      const artifacts: CaseCaptureArtifactSnapshot[] = [];
      for (const artifact of artifactSources) {
        const artifactSha256 = createHash("sha256")
          .update(artifact.bytes)
          .digest("hex");
        const artifactObjectKey = await this.processor.objectStore.store({
          artifactKind: artifact.kind,
          bytes: artifact.bytes,
          captureId: snapshot.id,
          caseId: snapshot.caseId,
          captureType: snapshot.captureType,
          contentType: artifact.contentType,
          sha256: artifactSha256,
          workspaceId: snapshot.workspaceId,
        });
        artifacts.push({
          capturedAt,
          contentType: artifact.contentType,
          kind: artifact.kind,
          objectKey: artifactObjectKey,
          sha256: artifactSha256,
          sizeBytes: artifact.bytes.byteLength,
        });
      }
      const primaryKind = primaryArtifactKind(snapshot.captureType);
      const primary = artifacts.find((artifact) => artifact.kind === primaryKind)!;
      const capture = CaseCapture.restore(snapshot);
      capture.complete({
        artifacts,
        ...(result.browserRenderer
          ? { browserRenderer: result.browserRenderer }
          : {}),
        capturedAt,
        contentType: result.contentType,
        finalUrl: result.finalUrl,
        httpStatus: result.httpStatus,
        objectKey: primary.objectKey,
        sha256: primary.sha256,
        ...(result.screenshotHeight !== undefined
          ? { screenshotHeight: result.screenshotHeight }
          : {}),
        ...(result.screenshotWidth !== undefined
          ? { screenshotWidth: result.screenshotWidth }
          : {}),
        sizeBytes: primary.sizeBytes,
      });
      const completed = capture.snapshot();
      const event = createOutboxEvent(
        {
          aggregateId: completed.id,
          aggregateType: "case_capture",
          occurredAt: capturedAt,
          payload: {
            caseId: completed.caseId,
            captureType: completed.captureType,
            contentType: completed.contentType,
            artifacts: completed.artifacts?.map(({ objectKey: _objectKey, ...artifact }) => artifact),
            sha256: completed.sha256,
            sizeBytes: completed.sizeBytes,
          },
          type: "case.capture.completed",
          workspaceId,
        },
        this.dependencies,
      );
      await this.captures.save(capture, [event]);
      return presentCaseCapture(completed);
    } catch (error) {
      if (!(error instanceof WebCaptureFailure)) {
        throw error;
      }

      const capture = CaseCapture.restore(snapshot);
      const failedAt = this.dependencies.clock.now().toISOString();
      capture.fail(error.code, error.message, failedAt);
      const failed = capture.snapshot();
      const event = createOutboxEvent(
        {
          aggregateId: failed.id,
          aggregateType: "case_capture",
          occurredAt: failedAt,
          payload: {
            caseId: failed.caseId,
            captureType: failed.captureType,
            errorCode: failed.errorCode,
          },
          type: "case.capture.failed",
          workspaceId,
        },
        this.dependencies,
      );
      await this.captures.save(capture, [event]);
      return presentCaseCapture(failed);
    }
  }

  async createDownload(
    workspaceId: string,
    captureId: string,
    requestedBySubject: string,
  ): Promise<CreateCaseCaptureDownloadResponse> {
    const snapshot = await this.requireCaptured(workspaceId, captureId);
    const objects = this.downloadOptions?.objects;
    if (!objects?.createDownloadTarget) {
      throw new DomainConflictError(
        "사건 캡처 다운로드 대상을 생성할 수 없는 저장소입니다.",
      );
    }
    await this.verifyObject(snapshot, objects);
    const expiresAt = new Date(
      this.dependencies.clock.now().getTime() + this.downloadTtlMs,
    ).toISOString();
    const target = await objects.createDownloadTarget({
      contentType: snapshot.contentType!,
      expiresAt,
      fileId: snapshot.id,
      fileName: captureFileName(snapshot),
      objectKey: snapshot.objectKey!,
    });
    await this.captures.recordEvents(workspaceId, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "case_capture",
          payload: {
            caseId: snapshot.caseId,
            captureType: snapshot.captureType,
            expiresAt,
            requestedBySubjectHash: createHash("sha256")
              .update(requestedBySubject.trim())
              .digest("hex"),
            sha256: snapshot.sha256,
          },
          type: "case.capture.downloaded",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return { capture: presentCaseCapture(snapshot), target };
  }

  async createArtifactDownload(
    workspaceId: string,
    captureId: string,
    artifactKind: CaseCaptureArtifactKind,
    requestedBySubject: string,
  ): Promise<CreateCaseCaptureArtifactDownloadResponse> {
    const snapshot = await this.requireCaptured(workspaceId, captureId);
    const artifact = requireCaptureArtifact(snapshot, artifactKind);
    const objects = this.downloadOptions?.objects;
    if (!objects?.createDownloadTarget) {
      throw new DomainConflictError(
        "사건 캡처 증거 다운로드 대상을 생성할 수 없는 저장소입니다.",
      );
    }
    await this.verifyArtifact(artifact, objects);
    const expiresAt = new Date(
      this.dependencies.clock.now().getTime() + this.downloadTtlMs,
    ).toISOString();
    const target = await objects.createDownloadTarget({
      contentType: artifact.contentType,
      downloadPath: `/v1/case-captures/${encodeURIComponent(snapshot.id)}/artifacts/${artifact.kind}/content`,
      expiresAt,
      fileId: artifactDownloadId(snapshot.id, artifact.kind),
      fileName: artifactFileName(snapshot.id, artifact.kind),
      objectKey: artifact.objectKey,
    });
    await this.recordArtifactDownload(snapshot, artifact, expiresAt, requestedBySubject);
    return {
      artifact: presentCaptureArtifact(artifact),
      capture: presentCaseCapture(snapshot),
      target,
    };
  }

  async openDownload(
    workspaceId: string,
    captureId: string,
    token: string,
  ): Promise<{ body: AsyncIterable<Uint8Array>; capture: CaseCaptureResponse }> {
    const snapshot = await this.requireCaptured(workspaceId, captureId);
    const objects = this.downloadOptions?.objects;
    if (!objects?.readDownloadTarget) {
      throw new DomainConflictError(
        "이 저장소의 사건 캡처는 발급된 외부 다운로드 URL을 사용해야 합니다.",
      );
    }
    let body: AsyncIterable<Uint8Array>;
    try {
      body = await objects.readDownloadTarget({
        fileId: snapshot.id,
        now: this.dependencies.clock.now().toISOString(),
        objectKey: snapshot.objectKey!,
        token,
      });
    } catch (error) {
      if (error instanceof VaultDownloadAuthorizationError) {
        throw new DomainForbiddenError(
          "사건 캡처 다운로드 승인이 만료되었거나 올바르지 않습니다.",
        );
      }
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError("사건 캡처 원본 객체를 찾을 수 없습니다.");
      }
      throw error;
    }
    await this.verifyObject(snapshot, objects);
    return { body, capture: presentCaseCapture(snapshot) };
  }

  async openArtifactDownload(
    workspaceId: string,
    captureId: string,
    artifactKind: CaseCaptureArtifactKind,
    token: string,
  ): Promise<{
    artifact: CaseCaptureArtifactResponse;
    body: AsyncIterable<Uint8Array>;
    capture: CaseCaptureResponse;
  }> {
    const snapshot = await this.requireCaptured(workspaceId, captureId);
    const artifact = requireCaptureArtifact(snapshot, artifactKind);
    const objects = this.downloadOptions?.objects;
    if (!objects?.readDownloadTarget) {
      throw new DomainConflictError(
        "이 저장소의 사건 캡처 증거는 발급된 외부 다운로드 URL을 사용해야 합니다.",
      );
    }
    let body: AsyncIterable<Uint8Array>;
    try {
      body = await objects.readDownloadTarget({
        fileId: artifactDownloadId(snapshot.id, artifact.kind),
        now: this.dependencies.clock.now().toISOString(),
        objectKey: artifact.objectKey,
        token,
      });
    } catch (error) {
      if (error instanceof VaultDownloadAuthorizationError) {
        throw new DomainForbiddenError(
          "사건 캡처 증거 다운로드 승인이 만료되었거나 올바르지 않습니다.",
        );
      }
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError("사건 캡처 증거 객체를 찾을 수 없습니다.");
      }
      throw error;
    }
    await this.verifyArtifact(artifact, objects);
    return {
      artifact: presentCaptureArtifact(artifact),
      body,
      capture: presentCaseCapture(snapshot),
    };
  }

  private async requireCaptured(workspaceId: string, captureId: string) {
    const snapshot = await this.captures.findById(workspaceId, captureId);
    if (!snapshot) throw new DomainNotFoundError("캡처 기록을 찾을 수 없습니다.");
    if (
      snapshot.status !== "captured" ||
      !snapshot.objectKey ||
      !snapshot.contentType ||
      !snapshot.sha256 ||
      snapshot.sizeBytes === undefined
    ) {
      throw new DomainConflictError("완료된 사건 캡처만 다운로드할 수 있습니다.");
    }
    return snapshot;
  }

  private async verifyObject(
    snapshot: Awaited<ReturnType<CaseCaptureService["requireCaptured"]>>,
    objects: CaseCaptureDownloadOptions["objects"],
  ): Promise<void> {
    try {
      const actual = await objects.inspectAndHash(snapshot.objectKey!);
      if (
        actual.sha256 !== snapshot.sha256 ||
        actual.sizeBytes !== snapshot.sizeBytes ||
        actual.contentType !== snapshot.contentType
      ) {
        throw new DomainConflictError("사건 캡처 원본 무결성 검증에 실패했습니다.");
      }
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError("사건 캡처 원본 객체를 찾을 수 없습니다.");
      }
      throw error;
    }
  }

  private async verifyArtifact(
    artifact: CaseCaptureArtifactSnapshot,
    objects: CaseCaptureDownloadOptions["objects"],
  ): Promise<void> {
    try {
      const actual = await objects.inspectAndHash(artifact.objectKey);
      if (
        actual.sha256 !== artifact.sha256 ||
        actual.sizeBytes !== artifact.sizeBytes ||
        actual.contentType !== artifact.contentType
      ) {
        throw new DomainConflictError("사건 캡처 증거 무결성 검증에 실패했습니다.");
      }
    } catch (error) {
      if (error instanceof VaultObjectNotFoundError) {
        throw new DomainConflictError("사건 캡처 증거 객체를 찾을 수 없습니다.");
      }
      throw error;
    }
  }

  private async recordArtifactDownload(
    snapshot: Awaited<ReturnType<CaseCaptureService["requireCaptured"]>>,
    artifact: CaseCaptureArtifactSnapshot,
    expiresAt: string,
    requestedBySubject: string,
  ): Promise<void> {
    await this.captures.recordEvents(snapshot.workspaceId, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "case_capture",
          payload: {
            artifactKind: artifact.kind,
            caseId: snapshot.caseId,
            captureType: snapshot.captureType,
            expiresAt,
            requestedBySubjectHash: createHash("sha256")
              .update(requestedBySubject.trim())
              .digest("hex"),
            sha256: artifact.sha256,
          },
          type: "case.capture.artifact.downloaded",
          workspaceId: snapshot.workspaceId,
        },
        this.dependencies,
      ),
    ]);
  }
}

function captureFileName(snapshot: { captureType: CaseCaptureType; id: string }): string {
  return `case-capture-${snapshot.id}.${snapshot.captureType === "http_snapshot" ? "snapshot" : "png"}`;
}

function captureArtifactSources(
  captureType: CaseCaptureType,
  result: Awaited<ReturnType<WebCaptureProvider["capture"]>>,
): Array<{
  bytes: Uint8Array;
  contentType: string;
  kind: CaseCaptureArtifactKind;
}> {
  const sources = [
    {
      bytes: result.bytes,
      contentType: result.contentType,
      kind: primaryArtifactKind(captureType),
    },
    ...(result.artifacts ?? []),
  ];
  const expected = captureType === "authenticated_browser_screenshot"
    ? ["dom", "pdf", "response_headers", "screenshot"]
    : [primaryArtifactKind(captureType)];
  if (
    sources.length !== expected.length ||
    new Set(sources.map((artifact) => artifact.kind)).size !== sources.length ||
    expected.some((kind) => !sources.some((artifact) => artifact.kind === kind))
  ) {
    throw new WebCaptureFailure(
      captureType === "authenticated_browser_screenshot"
        ? "live_capture_artifacts_missing"
        : "capture_artifact_set_invalid",
      captureType === "authenticated_browser_screenshot"
        ? "live-page 캡처 서비스가 screenshot·DOM·응답 헤더·PDF 증거를 모두 반환하지 않았습니다."
        : "캡처 처리기가 올바른 원본 증거를 반환하지 않았습니다.",
    );
  }
  if (sources.some((artifact) => artifact.bytes.byteLength < 1)) {
    throw new WebCaptureFailure(
      "capture_artifact_empty",
      "캡처 처리기가 빈 증거 artifact를 반환했습니다.",
    );
  }
  return sources;
}

function primaryArtifactKind(captureType: CaseCaptureType): CaseCaptureArtifactKind {
  return captureType === "http_snapshot" ? "snapshot" : "screenshot";
}

function requireCaptureArtifact(
  snapshot: CaseCaptureSnapshot,
  kind: CaseCaptureArtifactKind,
): CaseCaptureArtifactSnapshot {
  const artifact = snapshot.artifacts?.find((candidate) => candidate.kind === kind);
  if (!artifact) {
    throw new DomainNotFoundError("요청한 사건 캡처 증거 artifact를 찾을 수 없습니다.");
  }
  return artifact;
}

function presentCaptureArtifact(
  artifact: CaseCaptureArtifactSnapshot,
): CaseCaptureArtifactResponse {
  const { objectKey: _objectKey, ...response } = artifact;
  return structuredClone(response);
}

function artifactDownloadId(captureId: string, kind: CaseCaptureArtifactKind): string {
  return `${captureId}:${kind}`;
}

function artifactFileName(captureId: string, kind: CaseCaptureArtifactKind): string {
  return `case-capture-${captureId}-${kind}.${{
    dom: "html",
    pdf: "pdf",
    response_headers: "headers.json",
    screenshot: "png",
    snapshot: "snapshot",
  }[kind]}`;
}
