import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  WorkspaceSupportAccessGrant,
  WorkspaceSupportAccessGrantSnapshot,
} from "../model/workspace-support-access.js";

export interface WorkspaceSupportAccessRepository {
  create(grant: WorkspaceSupportAccessGrant, events: readonly OutboxEvent[]): Promise<void>;
  findActiveByWorkspaceAndSubject(
    workspaceId: string,
    subject: string,
    now: string,
  ): Promise<WorkspaceSupportAccessGrantSnapshot | null>;
  findById(
    workspaceId: string,
    grantId: string,
  ): Promise<WorkspaceSupportAccessGrantSnapshot | null>;
  listByWorkspace(workspaceId: string): Promise<WorkspaceSupportAccessGrantSnapshot[]>;
  save(
    grant: WorkspaceSupportAccessGrant,
    events: readonly OutboxEvent[],
  ): Promise<WorkspaceSupportAccessGrantSnapshot>;
}
