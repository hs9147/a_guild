import type {
  LicenseAcceptanceSnapshot,
  LicenseAcceptanceSessionResponse,
  PublicLicenseAcceptanceSessionResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainValidationError,
} from "../errors.js";
import type { WorkDependencies } from "./work.js";

export const LICENSE_ACCEPTANCE_CONSENT_VERSION =
  "artist-guild-license-clickwrap-v1" as const;
export const LICENSE_ACCEPTANCE_CONSENT_TEXT =
  "본인은 표시된 라이선스 조건과 이용 기간을 확인했으며 해당 조건에 동의하고 라이선스를 수락합니다.";

export interface LicenseAcceptanceSessionSnapshot
  extends LicenseAcceptanceSessionResponse {
  consentText: string;
  licenseSnapshot: LicenseAcceptanceSnapshot;
  tokenHash: string;
  workTitle: string;
}

export interface CreateLicenseAcceptanceSessionCommand {
  buyerEmail: string;
  createdBySubject: string;
  expiresAt: string;
  licenseId: string;
  licenseRevisionNumber: number;
  licenseSnapshot: LicenseAcceptanceSnapshot;
  licenseSnapshotSha256: string;
  tokenHash: string;
  workTitle: string;
  workspaceId: string;
}

export interface AcceptLicenseSessionCommand {
  acceptedAt: string;
  acceptedByEmail: string;
  acceptedByName: string;
  acceptanceEvidenceSha256: string;
  clientIp: string;
  userAgent: string;
}

export class LicenseAcceptanceSession {
  private constructor(private readonly state: LicenseAcceptanceSessionSnapshot) {}

  static create(
    command: CreateLicenseAcceptanceSessionCommand,
    dependencies: WorkDependencies,
  ): LicenseAcceptanceSession {
    const now = dependencies.clock.now().toISOString();
    const expiresAt = timestamp(command.expiresAt, "수락 세션 만료 시각");
    const publicLicenseSnapshot = licenseAcceptanceSnapshot(
      command.licenseSnapshot,
    );
    if (expiresAt <= now) {
      throw new DomainValidationError(
        "수락 세션 만료 시각은 생성 시각보다 늦어야 합니다.",
      );
    }
    if (
      !Number.isSafeInteger(command.licenseRevisionNumber) ||
      command.licenseRevisionNumber < 1 ||
      publicLicenseSnapshot.id !== command.licenseId ||
      publicLicenseSnapshot.workspaceId !== command.workspaceId ||
      publicLicenseSnapshot.revisionNumber !== command.licenseRevisionNumber ||
      publicLicenseSnapshot.status !== "issued"
    ) {
      throw new DomainValidationError(
        "수락 세션의 발급 라이선스 스냅샷이 올바르지 않습니다.",
      );
    }
    return new LicenseAcceptanceSession({
      buyerEmail: email(command.buyerEmail, "구매자 이메일"),
      consentText: LICENSE_ACCEPTANCE_CONSENT_TEXT,
      consentVersion: LICENSE_ACCEPTANCE_CONSENT_VERSION,
      createdAt: now,
      createdBySubject: text(command.createdBySubject, "생성 주체", 500),
      expiresAt,
      id: dependencies.ids.next(),
      licenseId: text(command.licenseId, "라이선스 식별자", 200),
      licenseRevisionNumber: command.licenseRevisionNumber,
      licenseSnapshot: publicLicenseSnapshot,
      licenseSnapshotSha256: sha256(
        command.licenseSnapshotSha256,
        "라이선스 스냅샷 SHA-256",
      ),
      signatureMethod: "clickwrap",
      status: "pending",
      tokenHash: sha256(command.tokenHash, "수락 토큰 해시"),
      updatedAt: now,
      workTitle: text(command.workTitle, "작품 제목", 200),
      workspaceId: text(command.workspaceId, "작업공간 식별자", 200),
    });
  }

  static restore(snapshot: LicenseAcceptanceSessionSnapshot) {
    return new LicenseAcceptanceSession(structuredClone(snapshot));
  }

  accept(
    command: AcceptLicenseSessionCommand,
  ): boolean {
    if (this.state.status === "accepted") return false;
    if (this.state.status !== "pending") {
      throw new DomainConflictError(
        "대기 중인 라이선스 수락 세션만 완료할 수 있습니다.",
      );
    }
    const now = timestamp(command.acceptedAt, "수락 시각");
    if (now >= this.state.expiresAt) {
      throw new DomainConflictError("라이선스 수락 세션이 만료되었습니다.");
    }
    const acceptedByEmail = email(
      command.acceptedByEmail,
      "수락자 이메일",
    );
    if (acceptedByEmail !== this.state.buyerEmail) {
      throw new DomainValidationError(
        "수락자 이메일이 라이선스 구매자 이메일과 일치하지 않습니다.",
      );
    }
    this.state.acceptanceEvidenceSha256 = sha256(
      command.acceptanceEvidenceSha256,
      "수락 증적 SHA-256",
    );
    this.state.acceptedAt = now;
    this.state.acceptedByEmail = acceptedByEmail;
    this.state.acceptedByName = text(
      command.acceptedByName,
      "수락자 이름",
      200,
    );
    this.state.acceptedClientIp = text(
      command.clientIp,
      "수락 요청 IP",
      64,
    );
    this.state.acceptedUserAgent = text(
      command.userAgent,
      "수락 요청 User-Agent",
      500,
    );
    this.state.status = "accepted";
    this.state.updatedAt = now;
    return true;
  }

  cancel(dependencies: WorkDependencies): boolean {
    if (this.state.status === "cancelled") return false;
    if (this.state.status !== "pending") {
      throw new DomainConflictError(
        "대기 중인 라이선스 수락 세션만 취소할 수 있습니다.",
      );
    }
    const now = dependencies.clock.now().toISOString();
    if (now >= this.state.expiresAt) {
      this.state.status = "expired";
    } else {
      this.state.status = "cancelled";
    }
    this.state.updatedAt = now;
    return true;
  }

  snapshot(): LicenseAcceptanceSessionSnapshot {
    return structuredClone(this.state);
  }
}

export function presentLicenseAcceptanceSession(
  snapshot: LicenseAcceptanceSessionSnapshot,
  at: Date,
): LicenseAcceptanceSessionResponse {
  const {
    licenseSnapshot: _licenseSnapshot,
    consentText: _consentText,
    tokenHash: _tokenHash,
    workTitle: _workTitle,
    ...response
  } = structuredClone(snapshot);
  if (response.status === "pending" && at.toISOString() >= response.expiresAt) {
    response.status = "expired";
  }
  return response;
}

export function presentPublicLicenseAcceptanceSession(
  snapshot: LicenseAcceptanceSessionSnapshot,
  at: Date,
): PublicLicenseAcceptanceSessionResponse {
  const {
    acceptedClientIp: _acceptedClientIp,
    acceptedUserAgent: _acceptedUserAgent,
    createdBySubject: _createdBySubject,
    ...response
  } = presentLicenseAcceptanceSession(snapshot, at);
  return response;
}

export function licenseAcceptanceSnapshot(
  snapshot: LicenseAcceptanceSnapshot &
    Partial<
      Pick<
        import("@artist-guild/contracts").LicenseRecordSnapshot,
        | "acceptedBySubject"
        | "createdBySubject"
        | "issuedBySubject"
        | "revokedBySubject"
      >
    >,
): LicenseAcceptanceSnapshot {
  const {
    acceptedBySubject: _acceptedBySubject,
    createdBySubject: _createdBySubject,
    issuedBySubject: _issuedBySubject,
    revokedBySubject: _revokedBySubject,
    ...publicSnapshot
  } = structuredClone(snapshot);
  return publicSnapshot;
}

export function canonicalLicenseAcceptanceValue(value: unknown): string {
  return JSON.stringify(canonical(value));
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, item]) => item !== undefined)
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([key, item]) => [key, canonical(item)]),
    );
  }
  return value;
}

function email(value: string, field: string): string {
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(normalized)
  ) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return normalized;
}

function sha256(value: string, field: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/u.test(normalized)) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function text(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  }
  return normalized;
}

function timestamp(value: string, field: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return parsed.toISOString();
}
