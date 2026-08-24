import type {
  AcceptLicenseRequest,
  CreateLicenseAcceptanceSessionResponse,
  LicenseAcceptanceSessionResponse,
  PublicLicenseAcceptanceViewResponse,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { License, presentLicense } from "../model/license.js";
import {
  canonicalLicenseAcceptanceValue,
  licenseAcceptanceSnapshot,
  LicenseAcceptanceSession,
  presentLicenseAcceptanceSession,
  presentPublicLicenseAcceptanceSession,
  type LicenseAcceptanceSessionSnapshot,
} from "../model/license-acceptance-session.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseAcceptanceSessionRepository } from "../ports/license-acceptance-session-repository.js";
import type { LicenseAcceptanceSecurity } from "../ports/license-acceptance-security.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

const DEFAULT_EXPIRES_IN_SECONDS = 72 * 60 * 60;
const MIN_EXPIRES_IN_SECONDS = 5 * 60;
const MAX_EXPIRES_IN_SECONDS = 7 * 24 * 60 * 60;

export interface AcceptPublicLicenseCommand extends AcceptLicenseRequest {
  accessToken: string;
  clientIp: string;
  sessionId: string;
  userAgent: string;
  workspaceId: string;
}

export class LicenseAcceptanceService {
  constructor(
    private readonly sessions: LicenseAcceptanceSessionRepository,
    private readonly licenses: LicenseRepository,
    private readonly works: WorkRepository,
    private readonly security: LicenseAcceptanceSecurity,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    workspaceId: string,
    licenseId: string,
    createdBySubject: string,
    expiresInSeconds = DEFAULT_EXPIRES_IN_SECONDS,
  ): Promise<CreateLicenseAcceptanceSessionResponse> {
    if (
      !Number.isSafeInteger(expiresInSeconds) ||
      expiresInSeconds < MIN_EXPIRES_IN_SECONDS ||
      expiresInSeconds > MAX_EXPIRES_IN_SECONDS
    ) {
      throw new DomainValidationError(
        "수락 세션 유효 시간은 5분~7일 사이의 정수여야 합니다.",
      );
    }
    const license = await this.licenses.findById(workspaceId, licenseId);
    if (!license) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    if (license.status !== "issued") {
      throw new DomainConflictError(
        "발급된 라이선스만 구매자 수락 세션을 만들 수 있습니다.",
      );
    }
    if (!license.buyerEmail) {
      throw new DomainConflictError(
        "구매자 이메일이 있는 라이선스만 제한 수락 세션을 만들 수 있습니다.",
      );
    }
    const work = await this.works.findById(workspaceId, license.workId);
    if (!work) {
      throw new DomainNotFoundError("라이선스 작품을 찾을 수 없습니다.");
    }
    const now = this.dependencies.clock.now();
    const licenseSnapshot = licenseAcceptanceSnapshot(
      presentLicense(license, now),
    );
    const licenseSnapshotSha256 = this.security.sha256(
      canonicalLicenseAcceptanceValue(licenseSnapshot),
    );
    const issuedToken = this.security.issueToken();
    const session = LicenseAcceptanceSession.create(
      {
        buyerEmail: license.buyerEmail,
        createdBySubject,
        expiresAt: new Date(
          now.getTime() + expiresInSeconds * 1_000,
        ).toISOString(),
        licenseId: license.id,
        licenseRevisionNumber: license.revisionNumber,
        licenseSnapshot,
        licenseSnapshotSha256,
        tokenHash: issuedToken.tokenHash,
        workTitle: work.title,
        workspaceId,
      },
      {
        clock: { now: () => now },
        ids: this.dependencies.ids,
      },
    );
    const snapshot = session.snapshot();
    await this.sessions.create(session, [
      createOutboxEvent(
        {
          aggregateId: license.id,
          aggregateType: "license",
          occurredAt: snapshot.createdAt,
          payload: {
            expiresAt: snapshot.expiresAt,
            licenseRevisionNumber: snapshot.licenseRevisionNumber,
            sessionId: snapshot.id,
          },
          type: "license.acceptance.session.created",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return {
      ...presentLicenseAcceptanceSession(snapshot, now),
      accessToken: issuedToken.token,
      publicPath: `/v1/public/license-acceptance-sessions/${encodeURIComponent(workspaceId)}/${encodeURIComponent(snapshot.id)}`,
    };
  }

  async list(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseAcceptanceSessionResponse[]> {
    const license = await this.licenses.findById(workspaceId, licenseId);
    if (!license) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }
    const now = this.dependencies.clock.now();
    return (await this.sessions.findAllByLicense(workspaceId, licenseId)).map(
      (session) => presentLicenseAcceptanceSession(session, now),
    );
  }

  async viewPublic(
    workspaceId: string,
    sessionId: string,
    accessToken: string,
  ): Promise<PublicLicenseAcceptanceViewResponse> {
    const snapshot = await this.requireAuthorizedSession(
      workspaceId,
      sessionId,
      accessToken,
    );
    return {
      consentText: snapshot.consentText,
      licenseSnapshot: structuredClone(snapshot.licenseSnapshot),
      session: presentPublicLicenseAcceptanceSession(
        snapshot,
        this.dependencies.clock.now(),
      ),
      workTitle: snapshot.workTitle,
    };
  }

  async acceptPublic(
    command: AcceptPublicLicenseCommand,
  ): Promise<PublicLicenseAcceptanceViewResponse> {
    if (command.consent !== true) {
      throw new DomainValidationError(
        "라이선스 조건에 대한 명시적 동의가 필요합니다.",
      );
    }
    const stored = await this.requireAuthorizedSession(
      command.workspaceId,
      command.sessionId,
      command.accessToken,
    );
    if (stored.status === "accepted") {
      return this.publicView(stored);
    }
    const licenseSnapshot = await this.licenses.findById(
      command.workspaceId,
      stored.licenseId,
    );
    if (!licenseSnapshot) {
      throw new DomainNotFoundError("수락할 라이선스를 찾을 수 없습니다.");
    }
    if (
      licenseSnapshot.status !== "issued" ||
      licenseSnapshot.revisionNumber !== stored.licenseRevisionNumber
    ) {
      // Another identical request can commit the license and session between
      // the initial session read and this license read. The repository commits
      // both rows atomically, so re-reading the session distinguishes that
      // successful replay from a genuine license/session conflict.
      const replayed = await this.sessions.findById(
        command.workspaceId,
        command.sessionId,
      );
      if (replayed?.status === "accepted") {
        return this.publicView(replayed);
      }
      throw new DomainConflictError(
        "라이선스 상태 또는 리비전이 수락 세션과 일치하지 않습니다.",
      );
    }
    const acceptedAt = this.dependencies.clock.now().toISOString();
    const evidence = {
      acceptedAt,
      clientIp: command.clientIp.trim(),
      consentTextSha256: this.security.sha256(stored.consentText),
      consentVersion: stored.consentVersion,
      licenseId: stored.licenseId,
      licenseRevisionNumber: stored.licenseRevisionNumber,
      licenseSnapshotSha256: stored.licenseSnapshotSha256,
      sessionId: stored.id,
      signerEmail: command.signerEmail.trim().toLowerCase(),
      signerName: command.signerName.trim(),
      signatureMethod: stored.signatureMethod,
      userAgent: command.userAgent.trim(),
      workspaceId: stored.workspaceId,
    };
    const session = LicenseAcceptanceSession.restore(stored);
    session.accept({
      acceptanceEvidenceSha256: this.security.sha256(
        canonicalLicenseAcceptanceValue(evidence),
      ),
      acceptedAt,
      acceptedByEmail: command.signerEmail,
      acceptedByName: command.signerName,
      clientIp: command.clientIp,
      userAgent: command.userAgent,
    });
    const license = License.restore(licenseSnapshot);
    license.changeStatus(
      {
        changedBySubject: `license-acceptance-session:${stored.id}`,
        status: "accepted",
      },
      {
        clock: { now: () => new Date(acceptedAt) },
        ids: this.dependencies.ids,
      },
    );
    const updated = session.snapshot();
    const result = await this.sessions.accept(session, license, [
      createOutboxEvent(
        {
          aggregateId: stored.licenseId,
          aggregateType: "license",
          occurredAt: acceptedAt,
          payload: {
            fromStatus: "issued",
            toStatus: "accepted",
            workId: licenseSnapshot.workId,
          },
          type: "license.status.changed",
          workspaceId: stored.workspaceId,
        },
        this.dependencies,
      ),
      createOutboxEvent(
        {
          aggregateId: stored.licenseId,
          aggregateType: "license",
          occurredAt: acceptedAt,
          payload: {
            acceptanceEvidenceSha256: updated.acceptanceEvidenceSha256,
            licenseRevisionNumber: stored.licenseRevisionNumber,
            sessionId: stored.id,
            signatureMethod: stored.signatureMethod,
          },
          type: "license.acceptance.completed",
          workspaceId: stored.workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return this.publicView(result);
  }

  async cancel(
    workspaceId: string,
    sessionId: string,
  ): Promise<LicenseAcceptanceSessionResponse> {
    const stored = await this.sessions.findById(workspaceId, sessionId);
    if (!stored) {
      throw new DomainNotFoundError("라이선스 수락 세션을 찾을 수 없습니다.");
    }
    const session = LicenseAcceptanceSession.restore(stored);
    if (!session.cancel(this.dependencies)) {
      return presentLicenseAcceptanceSession(
        stored,
        this.dependencies.clock.now(),
      );
    }
    const updated = session.snapshot();
    const result = await this.sessions.save(session, [
      createOutboxEvent(
        {
          aggregateId: stored.licenseId,
          aggregateType: "license",
          occurredAt: updated.updatedAt,
          payload: {
            sessionId: stored.id,
            status: updated.status,
          },
          type:
            updated.status === "expired"
              ? "license.acceptance.session.expired"
              : "license.acceptance.session.cancelled",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return presentLicenseAcceptanceSession(
      result,
      this.dependencies.clock.now(),
    );
  }

  private async requireAuthorizedSession(
    workspaceId: string,
    sessionId: string,
    accessToken: string,
  ) {
    const session = await this.sessions.findById(workspaceId, sessionId);
    const now = this.dependencies.clock.now().toISOString();
    if (
      !session ||
      !this.security.verifyToken(accessToken.trim(), session.tokenHash) ||
      session.status === "cancelled" ||
      session.status === "expired" ||
      now >= session.expiresAt
    ) {
      throw new DomainForbiddenError(
        "라이선스 수락 세션 접근 토큰이 올바르지 않습니다.",
      );
    }
    return session;
  }

  private publicView(
    snapshot: LicenseAcceptanceSessionSnapshot,
  ): PublicLicenseAcceptanceViewResponse {
    return {
      consentText: snapshot.consentText,
      licenseSnapshot: structuredClone(snapshot.licenseSnapshot),
      session: presentPublicLicenseAcceptanceSession(
        snapshot,
        this.dependencies.clock.now(),
      ),
      workTitle: snapshot.workTitle,
    };
  }
}
