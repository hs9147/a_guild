import type { WorkspaceRetentionPolicyResponse } from "@artist-guild/contracts";
import { DomainValidationError } from "../errors.js";
import type { WorkspaceDependencies } from "./workspace.js";

export type WorkspaceRetentionPolicySnapshot = WorkspaceRetentionPolicyResponse;

export function createWorkspaceRetentionPolicy(input: {
  activeLicenseRetentionDays: number;
  approvedBySubject: string;
  changeReason: string;
  evidencePackageRetentionDays: number;
  licenseDocumentRetentionDays: number;
  revision: number;
  version: string;
  workspaceId: string;
}, dependencies: WorkspaceDependencies): WorkspaceRetentionPolicySnapshot {
  return {
    activeLicenseRetentionDays: days(input.activeLicenseRetentionDays),
    approvedAt: dependencies.clock.now().toISOString(),
    approvedBySubject: text(input.approvedBySubject, "승인 주체", 500),
    changeReason: text(input.changeReason, "변경 사유", 1_000),
    evidencePackageRetentionDays: days(input.evidencePackageRetentionDays),
    licenseDocumentRetentionDays: days(input.licenseDocumentRetentionDays),
    revision: revision(input.revision),
    version: text(input.version, "정책 버전", 100),
    workspaceId: text(input.workspaceId, "작업공간 식별자", 200),
  };
}

function days(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 36_500) {
    throw new DomainValidationError("보존 기간은 1~36500일이어야 합니다.");
  }
  return value;
}
function revision(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new DomainValidationError("정책 리비전이 올바르지 않습니다.");
  return value;
}
function text(value: string, field: string, maximum: number): string {
  const result = value.trim();
  if (!result || result.length > maximum) throw new DomainValidationError(`${field}가 올바르지 않습니다.`);
  return result;
}
