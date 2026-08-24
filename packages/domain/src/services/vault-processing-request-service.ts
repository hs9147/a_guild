import { createHash } from "node:crypto";
import type { JobEnvelope, RequestVaultProcessingResponse, VaultProcessingPayload, VaultProcessingStage } from "@artist-guild/contracts";
import { DomainConflictError, DomainNotFoundError, DomainValidationError } from "../errors.js";
import type { WorkDependencies } from "../model/work.js";
import type { JobQueue } from "../ports/job-queue.js";
import type { VaultFileRepository } from "../ports/vault-file-repository.js";

export class VaultProcessingRequestService {
  constructor(private readonly files: VaultFileRepository, private readonly queue: JobQueue | undefined, private readonly dependencies: WorkDependencies) {}
  async request(workspaceId: string, fileId: string, idempotencyKey: string): Promise<RequestVaultProcessingResponse> {
    if (!this.queue) throw new DomainConflictError("Vault 처리 작업 큐가 구성되지 않았습니다.");
    const file = await this.files.findById(workspaceId, fileId);
    if (!file) throw new DomainNotFoundError("Vault 파일을 찾을 수 없습니다.");
    const stage = stageFor(file.status);
    const key = idempotencyKey.trim();
    if (!key || key.length > 200) throw new DomainValidationError("Idempotency-Key가 올바르지 않습니다.");
    const jobId = createHash("sha256").update(`${workspaceId}\0${fileId}\0${stage}\0${key}`).digest("hex");
    const occurredAt = this.dependencies.clock.now().toISOString();
    const job: JobEnvelope<VaultProcessingPayload> = {
      id: jobId, occurredAt, payload: { fileId, stage }, traceId: jobId,
      type: "vault.file.processing.requested", version: 1, workspaceId,
    };
    await this.queue.publish(job);
    return { fileId, jobId, stage, status: "queued", workspaceId };
  }
}
function stageFor(status: string): VaultProcessingStage {
  if (status === "quarantined") return "malware_scan";
  if (status === "verified") return "format_validation";
  if (status === "validated") return "publication";
  throw new DomainConflictError("현재 Vault 파일 상태에서는 재처리를 요청할 수 없습니다.");
}
