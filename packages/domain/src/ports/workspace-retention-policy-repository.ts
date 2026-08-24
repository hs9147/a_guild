import type { OutboxEvent } from "../events/outbox-event.js";
import type { WorkspaceRetentionPolicySnapshot } from "../model/workspace-retention-policy.js";

export interface WorkspaceRetentionPolicyRepository {
  create(input: Omit<WorkspaceRetentionPolicySnapshot, "revision">, eventFactory: (revision: number) => OutboxEvent): Promise<WorkspaceRetentionPolicySnapshot>;
  listByWorkspace(workspaceId: string): Promise<WorkspaceRetentionPolicySnapshot[]>;
}
