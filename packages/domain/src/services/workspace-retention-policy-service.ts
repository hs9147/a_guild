import type { WorkspaceRetentionPolicyResponse } from "@artist-guild/contracts";
import { DomainForbiddenError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import { createWorkspaceRetentionPolicy } from "../model/workspace-retention-policy.js";
import type { WorkspaceDependencies } from "../model/workspace.js";
import type { WorkspaceRetentionPolicyRepository } from "../ports/workspace-retention-policy-repository.js";
import { WorkspaceService } from "./workspace-service.js";

export class WorkspaceRetentionPolicyService {
  constructor(private readonly policies: WorkspaceRetentionPolicyRepository, private readonly workspaces: WorkspaceService, private readonly dependencies: WorkspaceDependencies) {}

  async create(input: { activeLicenseRetentionDays: number; changeReason: string; confirmation: string; evidencePackageRetentionDays: number; licenseDocumentRetentionDays: number; subject: string; version: string; workspaceId: string }): Promise<WorkspaceRetentionPolicyResponse> {
    const actor = await this.workspaces.requirePermission(input.workspaceId, input.subject, "manage_members");
    if (actor.role !== "owner") throw new DomainForbiddenError("보존 정책은 작업공간 소유자만 승인할 수 있습니다.");
    if (input.confirmation.trim() !== input.workspaceId) throw new DomainForbiddenError("보존 정책 승인 확인 문자열이 일치하지 않습니다.");
    const base = createWorkspaceRetentionPolicy({ ...input, approvedBySubject: actor.subject, revision: 1 }, this.dependencies);
    const { revision: _revision, ...withoutRevision } = base;
    return this.policies.create(withoutRevision, (revision) => createOutboxEvent({
      aggregateId: `${input.workspaceId}:${revision}`,
      aggregateType: "workspace_retention_policy",
      occurredAt: base.approvedAt,
      payload: { policyVersion: base.version, revision },
      type: "workspace.retention.policy.approved",
      workspaceId: input.workspaceId,
    }, this.dependencies));
  }

  async list(workspaceId: string, subject: string): Promise<WorkspaceRetentionPolicyResponse[]> {
    const actor = await this.workspaces.requirePermission(workspaceId, subject, "manage_members");
    if (actor.role !== "owner") throw new DomainForbiddenError("보존 정책 원장은 작업공간 소유자만 조회할 수 있습니다.");
    return this.policies.listByWorkspace(workspaceId);
  }
}
