import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  CaseCapture,
  CaseCaptureSnapshot,
  RequestCaseCaptureInput,
} from "../model/case-capture.js";

export type AllocateCaseCaptureInput = Omit<
  RequestCaseCaptureInput,
  "versionNumber"
>;

export interface CaseCaptureRepository {
  createRequested(
    input: AllocateCaseCaptureInput,
    events?: readonly OutboxEvent[],
  ): Promise<CaseCaptureSnapshot>;
  findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseCaptureSnapshot[]>;
  findById(
    workspaceId: string,
    captureId: string,
  ): Promise<CaseCaptureSnapshot | null>;
  save(
    capture: CaseCapture,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
