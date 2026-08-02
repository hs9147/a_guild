import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  CaseResponse,
  CaseResponseSnapshot,
} from "../model/case-response.js";

export interface CaseResponseRepository {
  create(
    response: CaseResponse,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
  findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseResponseSnapshot[]>;
  findById(
    workspaceId: string,
    responseId: string,
  ): Promise<CaseResponseSnapshot | null>;
  save(
    response: CaseResponse,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
