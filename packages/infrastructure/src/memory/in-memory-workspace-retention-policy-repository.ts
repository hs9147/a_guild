import type { OutboxEvent, WorkspaceRetentionPolicyRepository, WorkspaceRetentionPolicySnapshot } from "@artist-guild/domain";

export class InMemoryWorkspaceRetentionPolicyRepository implements WorkspaceRetentionPolicyRepository {
  private readonly policies: WorkspaceRetentionPolicySnapshot[] = [];
  readonly recordedEvents: OutboxEvent[] = [];
  async create(input: Omit<WorkspaceRetentionPolicySnapshot, "revision">, eventFactory: (revision: number) => OutboxEvent): Promise<WorkspaceRetentionPolicySnapshot> {
    const revision = this.policies.filter((item) => item.workspaceId === input.workspaceId).length + 1;
    const policy = { ...structuredClone(input), revision };
    this.policies.push(policy); this.recordedEvents.push(eventFactory(revision));
    return structuredClone(policy);
  }
  async listByWorkspace(workspaceId: string): Promise<WorkspaceRetentionPolicySnapshot[]> {
    return this.policies.filter((item) => item.workspaceId === workspaceId).sort((a, b) => b.revision - a.revision).map((item) => structuredClone(item));
  }
}
