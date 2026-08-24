import type {
  CaseCaptureArtifactKind,
  CaseCaptureArtifactResponse,
  CaseCaptureResponse,
  CaseCaptureStatus,
  CaseCaptureType,
} from "@artist-guild/contracts";

import { DomainConflictError, DomainValidationError } from "../errors.js";

export interface CaseCaptureArtifactSnapshot extends CaseCaptureArtifactResponse {
  objectKey: string;
}

export interface CaseCaptureSnapshot extends Omit<CaseCaptureResponse, "artifacts"> {
  artifacts?: CaseCaptureArtifactSnapshot[];
  objectKey?: string;
  sessionSecretReference?: string;
}

export interface RequestCaseCaptureInput {
  approvalExpiresAt?: string;
  approvalReason?: string;
  approvedAt?: string;
  approvedBySubject?: string;
  caseId: string;
  captureType: CaseCaptureType;
  id: string;
  requestedAt: string;
  requestedBySubject: string;
  sourceUrl: string;
  sessionSecretReference?: string;
  sessionSecretReferenceHash?: string;
  versionNumber: number;
  workspaceId: string;
}

export interface CompleteCaseCaptureInput {
  artifacts?: readonly CaseCaptureArtifactSnapshot[];
  browserRenderer?: string;
  capturedAt: string;
  contentType: string;
  finalUrl: string;
  httpStatus: number;
  objectKey: string;
  sha256: string;
  screenshotHeight?: number;
  screenshotWidth?: number;
  sizeBytes: number;
}

export class CaseCapture {
  private constructor(private readonly state: CaseCaptureSnapshot) {}

  static request(input: RequestCaseCaptureInput): CaseCapture {
    const requestedAt = requiredTimestamp(input.requestedAt);
    const requestedBySubject = input.requestedBySubject.trim();

    if (!requestedBySubject || requestedBySubject.length > 500) {
      throw new DomainValidationError("캡처 요청 사용자 식별자가 올바르지 않습니다.");
    }

    if (!Number.isSafeInteger(input.versionNumber) || input.versionNumber < 1) {
      throw new DomainValidationError("캡처 버전은 1 이상의 정수여야 합니다.");
    }

    const captureType = caseCaptureType(input.captureType);
    const liveApproval = captureType === "authenticated_browser_screenshot"
      ? authenticatedApproval(input, requestedAt)
      : undefined;
    if (!liveApproval && (
      input.approvalExpiresAt !== undefined ||
      input.approvalReason !== undefined ||
      input.approvedAt !== undefined ||
      input.approvedBySubject !== undefined ||
      input.sessionSecretReference !== undefined ||
      input.sessionSecretReferenceHash !== undefined
    )) {
      throw new DomainValidationError(
        "공개 URL 캡처에는 로그인 세션 승인 정보를 기록할 수 없습니다.",
      );
    }

    return new CaseCapture({
      ...liveApproval,
      caseId: input.caseId,
      captureType,
      id: input.id,
      requestedAt,
      requestedBySubject,
      sourceUrl: normalizeCaseCaptureUrl(input.sourceUrl),
      status: "requested",
      updatedAt: requestedAt,
      versionNumber: input.versionNumber,
      workspaceId: input.workspaceId,
    });
  }

  static restore(snapshot: CaseCaptureSnapshot): CaseCapture {
    return new CaseCapture(structuredClone(snapshot));
  }

  complete(input: CompleteCaseCaptureInput): boolean {
    this.requireRequested("완료");
    const capturedAt = requiredTimestamp(input.capturedAt);
    const contentType = input.contentType.trim().toLowerCase();
    const objectKey = input.objectKey.trim();

    if (!/^[-\w+.]+\/[-\w+.]+$/u.test(contentType)) {
      throw new DomainValidationError("캡처 Content-Type이 올바르지 않습니다.");
    }

    if (
      !Number.isSafeInteger(input.httpStatus) ||
      input.httpStatus < 200 ||
      input.httpStatus > 299
    ) {
      throw new DomainValidationError("캡처 HTTP 상태가 성공 범위가 아닙니다.");
    }

    if (!Number.isSafeInteger(input.sizeBytes) || input.sizeBytes < 1) {
      throw new DomainValidationError("캡처 크기는 1바이트 이상이어야 합니다.");
    }

    if (!/^[a-f0-9]{64}$/u.test(input.sha256)) {
      throw new DomainValidationError("캡처 SHA-256이 올바르지 않습니다.");
    }

    if (!objectKey || objectKey.length > 2_000) {
      throw new DomainValidationError("캡처 저장 위치가 올바르지 않습니다.");
    }

    if (
      this.state.captureType === "browser_screenshot" ||
      this.state.captureType === "authenticated_browser_screenshot"
    ) {
      if (contentType !== "image/png") {
        throw new DomainValidationError(
          "브라우저 스크린샷 Content-Type은 image/png여야 합니다.",
        );
      }
      const browserRenderer = input.browserRenderer?.trim();
      if (!browserRenderer || browserRenderer.length > 200) {
        throw new DomainValidationError(
          "브라우저 스크린샷 렌더러가 올바르지 않습니다.",
        );
      }
      const screenshotHeight = input.screenshotHeight;
      const screenshotWidth = input.screenshotWidth;
      if (
        typeof screenshotHeight !== "number" ||
        !Number.isSafeInteger(screenshotHeight) ||
        screenshotHeight < 1 ||
        typeof screenshotWidth !== "number" ||
        !Number.isSafeInteger(screenshotWidth) ||
        screenshotWidth < 1
      ) {
        throw new DomainValidationError(
          "브라우저 스크린샷 크기가 올바르지 않습니다.",
        );
      }
      this.state.browserRenderer = browserRenderer;
      this.state.screenshotHeight = screenshotHeight;
      this.state.screenshotWidth = screenshotWidth;
    } else if (
      input.browserRenderer !== undefined ||
      input.screenshotHeight !== undefined ||
      input.screenshotWidth !== undefined
    ) {
      throw new DomainValidationError(
        "HTTP 응답 스냅샷에는 브라우저 렌더링 메타데이터를 기록할 수 없습니다.",
      );
    }

    const artifacts = completeArtifacts(
      this.state.captureType,
      input.artifacts,
      {
        capturedAt,
        contentType,
        objectKey,
        sha256: input.sha256,
        sizeBytes: input.sizeBytes,
      },
    );

    this.state.status = "captured";
    this.state.finalUrl = normalizeCaseCaptureUrl(input.finalUrl);
    this.state.httpStatus = input.httpStatus;
    this.state.contentType = contentType;
    this.state.sizeBytes = input.sizeBytes;
    this.state.sha256 = input.sha256;
    this.state.objectKey = objectKey;
    this.state.artifacts = artifacts;
    this.state.capturedAt = capturedAt;
    this.state.completedAt = capturedAt;
    this.consumeApproval(capturedAt);
    this.state.updatedAt = capturedAt;
    return true;
  }

  fail(code: string, message: string, failedAt: string): boolean {
    this.requireRequested("실패 처리");
    const normalizedCode = code.trim().toLowerCase();
    const normalizedMessage = message.trim();
    const completedAt = requiredTimestamp(failedAt);

    if (!/^[a-z0-9_]{1,100}$/u.test(normalizedCode)) {
      throw new DomainValidationError("캡처 실패 코드가 올바르지 않습니다.");
    }

    if (!normalizedMessage || normalizedMessage.length > 1_000) {
      throw new DomainValidationError("캡처 실패 메시지가 올바르지 않습니다.");
    }

    this.state.status = "failed";
    this.state.errorCode = normalizedCode;
    this.state.errorMessage = normalizedMessage;
    this.state.completedAt = completedAt;
    this.consumeApproval(completedAt);
    this.state.updatedAt = completedAt;
    return true;
  }

  snapshot(): CaseCaptureSnapshot {
    return structuredClone(this.state);
  }

  private requireRequested(operation: string): void {
    if (this.state.status !== "requested") {
      throw new DomainConflictError(
        `${this.state.status} 캡처는 ${operation}할 수 없습니다. 새 버전을 요청해야 합니다.`,
      );
    }
  }

  private consumeApproval(consumedAt: string): void {
    if (this.state.captureType !== "authenticated_browser_screenshot") return;
    this.state.approvalConsumedAt = consumedAt;
    delete this.state.sessionSecretReference;
  }
}

export function presentCaseCapture(
  snapshot: CaseCaptureSnapshot,
): CaseCaptureResponse {
  const {
    objectKey: _objectKey,
    sessionSecretReference: _sessionSecretReference,
    artifacts,
    ...response
  } = snapshot;
  return structuredClone({
    ...response,
    ...(artifacts
      ? {
          artifacts: artifacts.map(({ objectKey: _artifactObjectKey, ...artifact }) =>
            artifact
          ),
        }
      : {}),
  });
}

export function normalizeCaseCaptureUrl(value: string): string {
  let parsed: URL;

  try {
    parsed = new URL(value.trim());
  } catch {
    throw new DomainValidationError("캡처 URL이 올바르지 않습니다.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new DomainValidationError("캡처 URL은 HTTP 또는 HTTPS여야 합니다.");
  }

  if (parsed.username || parsed.password) {
    throw new DomainValidationError("인증 정보가 포함된 캡처 URL은 허용하지 않습니다.");
  }

  if (
    (parsed.protocol === "http:" && parsed.port && parsed.port !== "80") ||
    (parsed.protocol === "https:" && parsed.port && parsed.port !== "443")
  ) {
    throw new DomainValidationError("캡처 URL은 기본 HTTP·HTTPS 포트만 사용할 수 있습니다.");
  }

  parsed.hash = "";
  const normalized = parsed.toString();

  if (normalized.length > 4_096) {
    throw new DomainValidationError("캡처 URL은 4,096자를 넘을 수 없습니다.");
  }

  return normalized;
}

function caseCaptureType(value: CaseCaptureType): CaseCaptureType {
  if (
    value !== "http_snapshot" &&
    value !== "browser_screenshot" &&
    value !== "authenticated_browser_screenshot"
  ) {
    throw new DomainValidationError("캡처 유형이 올바르지 않습니다.");
  }
  return value;
}

function authenticatedApproval(
  input: RequestCaseCaptureInput,
  requestedAt: string,
): Pick<
  CaseCaptureSnapshot,
  | "approvalExpiresAt"
  | "approvalReason"
  | "approvedAt"
  | "approvedBySubject"
  | "sessionSecretReference"
  | "sessionSecretReferenceHash"
> {
  const approvedAt = requiredTimestamp(input.approvedAt ?? "");
  const approvalExpiresAt = requiredTimestamp(input.approvalExpiresAt ?? "");
  const approvedBySubject = input.approvedBySubject?.trim() ?? "";
  const approvalReason = input.approvalReason?.trim() ?? "";
  const sessionSecretReference = input.sessionSecretReference?.trim() ?? "";
  const sessionSecretReferenceHash = input.sessionSecretReferenceHash?.trim() ?? "";
  if (approvedAt !== requestedAt) {
    throw new DomainValidationError("로그인 세션 승인 시각이 요청 시각과 일치하지 않습니다.");
  }
  if (Date.parse(approvalExpiresAt) <= Date.parse(approvedAt)) {
    throw new DomainValidationError("로그인 세션 승인은 승인 이후까지 유효해야 합니다.");
  }
  if (!approvedBySubject || approvedBySubject.length > 500) {
    throw new DomainValidationError("로그인 세션 승인 사용자 식별자가 올바르지 않습니다.");
  }
  if (approvalReason.length < 10 || approvalReason.length > 1_000) {
    throw new DomainValidationError("로그인 세션 승인 사유는 10~1,000자여야 합니다.");
  }
  if (!sessionSecretReference || sessionSecretReference.length > 500) {
    throw new DomainValidationError("로그인 세션 비밀 참조가 올바르지 않습니다.");
  }
  if (!/^[a-f0-9]{64}$/u.test(sessionSecretReferenceHash)) {
    throw new DomainValidationError("로그인 세션 비밀 참조 해시가 올바르지 않습니다.");
  }
  return {
    approvalExpiresAt,
    approvalReason,
    approvedAt,
    approvedBySubject,
    sessionSecretReference,
    sessionSecretReferenceHash,
  };
}

function requiredTimestamp(value: string): string {
  const timestamp = new Date(value);

  if (Number.isNaN(timestamp.getTime())) {
    throw new DomainValidationError("캡처 시각이 올바르지 않습니다.");
  }

  return timestamp.toISOString();
}

export function isTerminalCaseCaptureStatus(
  status: CaseCaptureStatus,
): boolean {
  return status === "captured" || status === "failed";
}

function completeArtifacts(
  captureType: CaseCaptureType,
  input: readonly CaseCaptureArtifactSnapshot[] | undefined,
  primary: {
    capturedAt: string;
    contentType: string;
    objectKey: string;
    sha256: string;
    sizeBytes: number;
  },
): CaseCaptureArtifactSnapshot[] {
  const artifacts = (input ?? []).map((artifact) => structuredClone(artifact));
  const primaryKind: CaseCaptureArtifactKind =
    captureType === "http_snapshot" ? "snapshot" : "screenshot";
  const requiredKinds: CaseCaptureArtifactKind[] =
    captureType === "authenticated_browser_screenshot"
      ? ["dom", "pdf", "response_headers", "screenshot"]
      : [primaryKind];
  if (
    artifacts.length !== requiredKinds.length ||
    new Set(artifacts.map((artifact) => artifact.kind)).size !== artifacts.length ||
    requiredKinds.some((kind) => !artifacts.some((artifact) => artifact.kind === kind))
  ) {
    throw new DomainValidationError(
      captureType === "authenticated_browser_screenshot"
        ? "로그인 live-page 캡처에는 screenshot·DOM·응답 헤더·PDF 증거가 모두 필요합니다."
        : "캡처 원본 증거 구성이 올바르지 않습니다.",
    );
  }
  for (const artifact of artifacts) {
    validateArtifact(artifact, primary.capturedAt);
  }
  const primaryArtifact = artifacts.find((artifact) => artifact.kind === primaryKind)!;
  if (
    primaryArtifact.capturedAt !== primary.capturedAt ||
    primaryArtifact.contentType !== primary.contentType ||
    primaryArtifact.objectKey !== primary.objectKey ||
    primaryArtifact.sha256 !== primary.sha256 ||
    primaryArtifact.sizeBytes !== primary.sizeBytes
  ) {
    throw new DomainValidationError("주 캡처 원본과 증거 artifact 기록이 일치하지 않습니다.");
  }
  const expectedTypes: Partial<Record<CaseCaptureArtifactKind, readonly string[]>> = {
    dom: ["application/xhtml+xml", "text/html"],
    pdf: ["application/pdf"],
    response_headers: ["application/json"],
    screenshot: ["image/png"],
  };
  for (const artifact of artifacts) {
    const allowed = expectedTypes[artifact.kind];
    if (allowed && !allowed.includes(artifact.contentType)) {
      throw new DomainValidationError(`${artifact.kind} 증거 Content-Type이 올바르지 않습니다.`);
    }
  }
  return artifacts.sort((left, right) => left.kind.localeCompare(right.kind));
}

function validateArtifact(
  artifact: CaseCaptureArtifactSnapshot,
  capturedAt: string,
): void {
  if (artifact.capturedAt !== capturedAt) {
    throw new DomainValidationError("캡처 증거 생성 시각이 주 캡처와 일치하지 않습니다.");
  }
  if (!/^[-\w+.]+\/[-\w+.]+$/u.test(artifact.contentType)) {
    throw new DomainValidationError("캡처 증거 Content-Type이 올바르지 않습니다.");
  }
  if (!Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 1) {
    throw new DomainValidationError("캡처 증거 크기가 올바르지 않습니다.");
  }
  if (!/^[a-f0-9]{64}$/u.test(artifact.sha256)) {
    throw new DomainValidationError("캡처 증거 SHA-256이 올바르지 않습니다.");
  }
  if (!artifact.objectKey.trim() || artifact.objectKey.length > 2_000) {
    throw new DomainValidationError("캡처 증거 저장 위치가 올바르지 않습니다.");
  }
}
