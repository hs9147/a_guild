import type {
  OutboxEvent,
  WorkspaceSupportAccessGrant,
  WorkspaceSupportAccessGrantSnapshot,
  WorkspaceSupportAccessRepository,
} from "@artist-guild/domain";

export class InMemoryWorkspaceSupportAccessRepository
  implements WorkspaceSupportAccessRepository
{
  private readonly grants = new Map<string, WorkspaceSupportAccessGrantSnapshot>();
  readonly recordedEvents: OutboxEvent[] = [];

  async create(grant: WorkspaceSupportAccessGrant, events: readonly OutboxEvent[]): Promise<void> {
    const snapshot = grant.snapshot();
    this.grants.set(snapshot.id, structuredClone(snapshot));
    this.recordedEvents.push(...structuredClone(events));
  }

  async findActiveByWorkspaceAndSubject(
    workspaceId: string,
    subject: string,
    now: string,
  ): Promise<WorkspaceSupportAccessGrantSnapshot | null> {
    return [...this.grants.values()].find((grant) =>
      grant.workspaceId === workspaceId && grant.supportSubject === subject &&
      grant.status === "active" && grant.expiresAt > now,
    ) ?? null;
  }

  async findById(workspaceId: string, grantId: string): Promise<WorkspaceSupportAccessGrantSnapshot | null> {
    const grant = this.grants.get(grantId);
    return grant?.workspaceId === workspaceId ? structuredClone(grant) : null;
  }

  async listByWorkspace(workspaceId: string): Promise<WorkspaceSupportAccessGrantSnapshot[]> {
    return [...this.grants.values()]
      .filter((grant) => grant.workspaceId === workspaceId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id))
      .map((grant) => structuredClone(grant));
  }

  async save(grant: WorkspaceSupportAccessGrant, events: readonly OutboxEvent[]): Promise<WorkspaceSupportAccessGrantSnapshot> {
    const snapshot = grant.snapshot();
    if (!this.grants.has(snapshot.id)) throw new Error("Support 접근 승인을 찾을 수 없습니다.");
    this.grants.set(snapshot.id, structuredClone(snapshot));
    this.recordedEvents.push(...structuredClone(events));
    return structuredClone(snapshot);
  }
}
