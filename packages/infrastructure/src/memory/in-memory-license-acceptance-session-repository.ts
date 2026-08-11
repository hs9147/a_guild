import {
  DomainConflictError,
  type License,
  type LicenseAcceptanceSession,
  type LicenseAcceptanceSessionRepository,
  type LicenseAcceptanceSessionSnapshot,
  type OutboxEvent,
} from "@artist-guild/domain";

import { InMemoryLicenseRepository } from "./in-memory-license-repository.js";

export class InMemoryLicenseAcceptanceSessionRepository
  implements LicenseAcceptanceSessionRepository
{
  private readonly sessions = new Map<
    string,
    LicenseAcceptanceSessionSnapshot
  >();

  constructor(private readonly licenses: InMemoryLicenseRepository) {}

  async create(
    session: LicenseAcceptanceSession,
    _events: readonly OutboxEvent[] = [],
  ): Promise<void> {
    const snapshot = session.snapshot();
    for (const [id, existing] of this.sessions) {
      if (
        existing.workspaceId === snapshot.workspaceId &&
        existing.licenseId === snapshot.licenseId &&
        existing.licenseRevisionNumber === snapshot.licenseRevisionNumber &&
        existing.status === "pending"
      ) {
        if (existing.expiresAt > snapshot.createdAt) {
          throw new DomainConflictError(
            "이 라이선스 리비전에 활성 구매자 수락 세션이 이미 있습니다.",
          );
        }
        this.sessions.set(id, {
          ...existing,
          status: "expired",
          updatedAt: snapshot.createdAt,
        });
      }
    }
    this.sessions.set(snapshot.id, structuredClone(snapshot));
  }

  async findAllByLicense(workspaceId: string, licenseId: string) {
    return [...this.sessions.values()]
      .filter(
        (session) =>
          session.workspaceId === workspaceId &&
          session.licenseId === licenseId,
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
      .map((session) => structuredClone(session));
  }

  async findById(workspaceId: string, sessionId: string) {
    const session = this.sessions.get(sessionId);
    return session?.workspaceId === workspaceId
      ? structuredClone(session)
      : null;
  }

  async save(
    session: LicenseAcceptanceSession,
    _events: readonly OutboxEvent[] = [],
  ): Promise<LicenseAcceptanceSessionSnapshot> {
    const snapshot = session.snapshot();
    if (!this.sessions.has(snapshot.id)) {
      throw new Error("라이선스 수락 세션 저장 대상을 찾을 수 없습니다.");
    }
    this.sessions.set(snapshot.id, structuredClone(snapshot));
    return structuredClone(snapshot);
  }

  async accept(
    session: LicenseAcceptanceSession,
    license: License,
    _events: readonly OutboxEvent[],
  ): Promise<LicenseAcceptanceSessionSnapshot> {
    const snapshot = session.snapshot();
    const stored = this.sessions.get(snapshot.id);
    if (!stored || stored.workspaceId !== snapshot.workspaceId) {
      throw new Error("라이선스 수락 세션을 찾을 수 없습니다.");
    }
    if (stored.status === "accepted") {
      return structuredClone(stored);
    }
    const currentLicense = await this.licenses.findById(
      snapshot.workspaceId,
      snapshot.licenseId,
    );
    if (!currentLicense || currentLicense.status !== "issued") {
      throw new DomainConflictError(
        "라이선스가 더 이상 구매자 수락 가능한 상태가 아닙니다.",
      );
    }
    await this.licenses.save(license);
    this.sessions.set(snapshot.id, structuredClone(snapshot));
    return structuredClone(snapshot);
  }
}
