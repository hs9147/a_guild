export interface SendWorkspaceEmailInvitationInput {
  acceptUrl: string;
  email: string;
  expiresAt: string;
  idempotencyKey: string;
  invitationId: string;
  role: "admin" | "editor" | "support" | "viewer";
  workspaceId: string;
}

export interface SendWorkspaceEmailInvitationResult {
  providerMessageId: string;
  sentAt: string;
}

export interface WorkspaceEmailInvitationProvider {
  readonly providerId: string;
  send(
    input: SendWorkspaceEmailInvitationInput,
  ): Promise<SendWorkspaceEmailInvitationResult>;
}

export class WorkspaceEmailInvitationProviderError extends Error {
  override readonly name = "WorkspaceEmailInvitationProviderError";

  constructor(readonly code: string, message: string) {
    super(message);
  }
}
