import type { OutboxEvent } from "../events/outbox-event.js";
import type {
  CaseEvidenceAttachment,
  CaseEvidenceAttachmentSnapshot,
  CreateCaseEvidenceAttachmentInput,
} from "../model/case-evidence-attachment.js";

export type AllocateCaseEvidenceAttachmentInput = Omit<
  CreateCaseEvidenceAttachmentInput,
  "versionNumber"
>;

export interface CaseEvidenceAttachmentRepository {
  createPending(
    input: AllocateCaseEvidenceAttachmentInput,
    events?: readonly OutboxEvent[],
  ): Promise<CaseEvidenceAttachmentSnapshot>;
  findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot[]>;
  findById(
    workspaceId: string,
    attachmentId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot | null>;
  save(
    attachment: CaseEvidenceAttachment,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
