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

export interface CaseCaptureOperationsMetrics {
  capturedRecent: number;
  failedRecent: number;
  oldestRequestedAt?: string;
  requested: number;
}

export interface CaseCaptureCleanupRunInput {
  completedAt: string;
  cutoffAt: string;
  deletedCount: number;
  errorCode?: string;
  errorMessage?: string;
  id: string;
  nextCursor?: string;
  referencedCount: number;
  scanCursor?: string;
  scannedCount: number;
  skippedCount: number;
  startedAt: string;
  status: "completed" | "failed";
}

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
  isObjectReferenced(
    workspaceId: string,
    objectKey: string,
  ): Promise<boolean>;
  latestCleanupCursor(): Promise<string | undefined>;
  latestCleanupRun(): Promise<CaseCaptureCleanupRunInput | null>;
  metrics(
    workspaceId: string,
    since: string,
  ): Promise<CaseCaptureOperationsMetrics>;
  recordCleanupRun(input: CaseCaptureCleanupRunInput): Promise<void>;
  recordEvents(
    workspaceId: string,
    events: readonly OutboxEvent[],
  ): Promise<void>;
  save(
    capture: CaseCapture,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
