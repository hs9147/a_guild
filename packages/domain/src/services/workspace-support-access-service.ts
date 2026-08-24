import type {
  WorkspaceSupportAccessGrantResponse,
} from "@artist-guild/contracts";

import {
  DomainForbiddenError,
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  hasActiveSupportAccess,
  presentWorkspaceSupportAccessGrant,
  WorkspaceSupportAccessGrant,
} from "../model/workspace-support-access.js";
import type { WorkspaceSupportAccessRepository } from "../ports/workspace-support-access-repository.js";
import type { WorkspaceDependencies } from "../model/workspace.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";
import { WorkspaceService } from "./workspace-service.js";

export interface WorkspaceSupportAccessServiceOptions {
  maximumTtlMs?: number;
}

export class WorkspaceSupportAccessService {
  private readonly maximumTtlMs: number;

  constructor(
    private readonly grants: WorkspaceSupportAccessRepository,
    private readonly workspaces: WorkspaceRepository,
    private readonly workspaceService: WorkspaceService,
    private readonly dependencies: WorkspaceDependencies,
    options: WorkspaceSupportAccessServiceOptions = {},
  ) {
    this.maximumTtlMs = options.maximumTtlMs ?? 24 * 60 * 60_000;
    if (!Number.isSafeInteger(this.maximumTtlMs) || this.maximumTtlMs < 60_000 || this.maximumTtlMs > 7 * 86_400_000) {
      throw new Error("Support 접근 최대 유효기간이 올바르지 않습니다.");
    }
  }

  async create(input: {
    expiresInSeconds?: number;
    reason: string;
    subject: string;
    supportSubject: string;
    workspaceId: string;
  }): Promise<WorkspaceSupportAccessGrantResponse> {
    const actor = await this.workspaceService.requirePermission(input.workspaceId, input.subject, "manage_members");
    if (actor.role !== "owner") {
      throw new DomainForbiddenError("Support 임시 접근은 작업공간 소유자만 승인할 수 있습니다.");
    }
    if (input.supportSubject.trim() === actor.subject) {
      throw new DomainValidationError("소유자 자신에게 Support 임시 접근을 승인할 수 없습니다.");
    }
    if (!await this.workspaces.findById(input.workspaceId)) {
      throw new DomainNotFoundError("작업공간을 찾을 수 없습니다.");
    }
    const now = this.dependencies.clock.now();
    const grant = WorkspaceSupportAccessGrant.create({
      createdBySubject: actor.subject,
      expiresAt: new Date(now.getTime() + ttl(input.expiresInSeconds, this.maximumTtlMs)).toISOString(),
      reason: input.reason,
      supportSubject: input.supportSubject,
      workspaceId: input.workspaceId,
    }, this.dependencies);
    const snapshot = grant.snapshot();
    await this.grants.create(grant, [createOutboxEvent({
      aggregateId: snapshot.id,
      aggregateType: "workspace_support_access",
      occurredAt: snapshot.createdAt,
      payload: { supportSubjectHash: subjectHash(snapshot.supportSubject) },
      type: "workspace.support.access.granted",
      workspaceId: snapshot.workspaceId,
    }, this.dependencies)]);
    return presentWorkspaceSupportAccessGrant(snapshot, now);
  }

  async hasActiveReadAccess(workspaceId: string, subject: string): Promise<boolean> {
    const now = this.dependencies.clock.now();
    const grant = await this.grants.findActiveByWorkspaceAndSubject(workspaceId, subject.trim(), now.toISOString());
    return grant !== null && hasActiveSupportAccess(grant, now);
  }

  async list(workspaceId: string, subject: string): Promise<WorkspaceSupportAccessGrantResponse[]> {
    const actor = await this.workspaceService.requirePermission(workspaceId, subject, "manage_members");
    if (actor.role !== "owner") throw new DomainForbiddenError("Support 접근 원장은 작업공간 소유자만 조회할 수 있습니다.");
    const now = this.dependencies.clock.now();
    return (await this.grants.listByWorkspace(workspaceId)).map((grant) => presentWorkspaceSupportAccessGrant(grant, now));
  }

  async revoke(input: { grantId: string; subject: string; workspaceId: string }): Promise<WorkspaceSupportAccessGrantResponse> {
    const actor = await this.workspaceService.requirePermission(input.workspaceId, input.subject, "manage_members");
    if (actor.role !== "owner") throw new DomainForbiddenError("Support 임시 접근은 작업공간 소유자만 철회할 수 있습니다.");
    const snapshot = await this.grants.findById(input.workspaceId, input.grantId);
    if (!snapshot) throw new DomainNotFoundError("Support 접근 승인을 찾을 수 없습니다.");
    const grant = WorkspaceSupportAccessGrant.restore(snapshot);
    const now = this.dependencies.clock.now();
    const changed = grant.revoke({ revokedAt: now.toISOString(), revokedBySubject: actor.subject });
    const saved = changed ? await this.grants.save(grant, [createOutboxEvent({
      aggregateId: snapshot.id,
      aggregateType: "workspace_support_access",
      occurredAt: now.toISOString(),
      payload: { supportSubjectHash: subjectHash(snapshot.supportSubject) },
      type: "workspace.support.access.revoked",
      workspaceId: snapshot.workspaceId,
    }, this.dependencies)]) : snapshot;
    return presentWorkspaceSupportAccessGrant(saved, now);
  }
}

function ttl(value: number | undefined, maximumTtlMs: number): number {
  const seconds = value ?? 60 * 60;
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds * 1_000 > maximumTtlMs) {
    throw new DomainValidationError("Support 접근 유효기간은 1분 이상 정책 상한 이하여야 합니다.");
  }
  return seconds * 1_000;
}

function subjectHash(value: string): string {
  return createHash("sha256").update(value.trim()).digest("hex");
}
import { createHash } from "node:crypto";
