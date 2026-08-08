export interface SendNotificationEmailInput {
  body: string;
  idempotencyKey: string;
  notificationId: string;
  subject: string;
  to: string;
  workspaceId: string;
}

export interface SendNotificationEmailResult {
  providerMessageId: string;
  sentAt: string;
}

export interface NotificationEmailProvider {
  readonly providerId: string;
  send(
    input: SendNotificationEmailInput,
  ): Promise<SendNotificationEmailResult>;
}

export class NotificationEmailProviderError extends Error {
  override readonly name = "NotificationEmailProviderError";

  constructor(readonly code: string, message: string) {
    super(message);
  }
}
