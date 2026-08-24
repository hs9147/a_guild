import type {
  AllocateCaseEvidenceAttachmentInput,
  CaseEvidenceAttachment,
  CaseEvidenceAttachmentRepository,
  CaseEvidenceAttachmentSnapshot,
} from "@artist-guild/domain";
import { CaseEvidenceAttachment as AttachmentAggregate } from "@artist-guild/domain";

export class InMemoryCaseEvidenceAttachmentRepository
  implements CaseEvidenceAttachmentRepository
{
  private readonly attachments = new Map<
    string,
    CaseEvidenceAttachmentSnapshot
  >();

  async createPending(
    input: AllocateCaseEvidenceAttachmentInput,
  ): Promise<CaseEvidenceAttachmentSnapshot> {
    const existing = this.attachments.get(input.id);
    if (existing) return structuredClone(existing);
    const versionNumber =
      Math.max(
        0,
        ...[...this.attachments.values()]
          .filter(
            (item) =>
              item.workspaceId === input.workspaceId &&
              item.caseId === input.caseId,
          )
          .map((item) => item.versionNumber),
      ) + 1;
    const attachment = AttachmentAggregate.create({
      ...input,
      versionNumber,
    });
    const snapshot = attachment.snapshot();
    this.attachments.set(snapshot.id, snapshot);
    return structuredClone(snapshot);
  }

  async findAllByCase(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot[]> {
    return [...this.attachments.values()]
      .filter(
        (item) =>
          item.workspaceId === workspaceId && item.caseId === caseId,
      )
      .sort(
        (left, right) =>
          right.versionNumber - left.versionNumber ||
          right.id.localeCompare(left.id),
      )
      .map((item) => structuredClone(item));
  }

  async findById(
    workspaceId: string,
    attachmentId: string,
  ): Promise<CaseEvidenceAttachmentSnapshot | null> {
    const item = this.attachments.get(attachmentId);
    return item?.workspaceId === workspaceId
      ? structuredClone(item)
      : null;
  }

  async save(attachment: CaseEvidenceAttachment): Promise<void> {
    const snapshot = attachment.snapshot();
    this.attachments.set(snapshot.id, structuredClone(snapshot));
  }
}
