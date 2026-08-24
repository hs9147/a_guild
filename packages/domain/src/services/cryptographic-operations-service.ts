import type { CryptographicOperationsQuery } from "../ports/cryptographic-operations.js";
import type { WorkspaceService } from "./workspace-service.js";

export class CryptographicOperationsService {
  constructor(
    private readonly operations: CryptographicOperationsQuery,
    private readonly workspaces:
      | Pick<WorkspaceService, "requirePermission">
      | undefined,
  ) {}

  async status(input: { subject: string; workspaceId: string }) {
    if (!this.workspaces) {
      throw new Error("작업공간 권한 서비스가 필요합니다.");
    }
    await this.workspaces.requirePermission(
      input.workspaceId,
      input.subject,
      "manage_audit",
    );
    return this.operations.status();
  }
}
