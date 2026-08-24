import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import type {
  CreateWorkspaceEmailInvitationResponse,
  WorkspaceEmailInvitationDeliveryResponse,
  WorkspaceEmailInvitationResponse,
  WorkspaceMembershipResponse,
  WorkspaceRole,
} from "@artist-guild/contracts";

import {
  DomainConflictError,
  DomainForbiddenError,
  DomainNotFoundError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  invitationEmail,
  presentWorkspaceEmailInvitation,
  WorkspaceEmailInvitation,
} from "../model/workspace-email-invitation.js";
import { createWorkspaceMembership, type WorkspaceDependencies } from "../model/workspace.js";
import type { WorkspaceEmailInvitationRepository } from "../ports/workspace-email-invitation-repository.js";
import {
  WorkspaceEmailInvitationProviderError,
  type WorkspaceEmailInvitationProvider,
} from "../ports/workspace-email-invitation-provider.js";
import type { WorkspaceRepository } from "../ports/workspace-repository.js";
import { WorkspaceService } from "./workspace-service.js";

type InviteeRole = Exclude<WorkspaceRole, "owner">;

export interface WorkspaceEmailInvitationServiceOptions {
  acceptanceBaseUrl?: string;
  maximumTtlMs?: number;
  provider?: WorkspaceEmailInvitationProvider;
  tokenGenerator?: () => string;
}

export class WorkspaceEmailInvitationService {
  private readonly maximumTtlMs: number;
  private readonly acceptanceBaseUrl: URL | undefined;
  private readonly provider: WorkspaceEmailInvitationProvider | undefined;
  private readonly tokenGenerator: () => string;

  constructor(
    private readonly invitations: WorkspaceEmailInvitationRepository,
    private readonly workspaces: WorkspaceRepository,
    private readonly workspaceService: WorkspaceService,
    private readonly dependencies: WorkspaceDependencies,
    options: WorkspaceEmailInvitationServiceOptions = {},
  ) {
    this.maximumTtlMs = options.maximumTtlMs ?? 30 * 86_400_000;
    if (!Number.isSafeInteger(this.maximumTtlMs) || this.maximumTtlMs < 60_000 || this.maximumTtlMs > 90 * 86_400_000) {
      throw new Error("작업공간 이메일 초대 최대 유효기간이 올바르지 않습니다.");
    }
    this.tokenGenerator = options.tokenGenerator ?? (() => randomBytes(32).toString("base64url"));
    if (Boolean(options.provider) !== Boolean(options.acceptanceBaseUrl)) {
      throw new Error(
        "이메일 초대 공급자와 수락 기준 URL은 함께 구성해야 합니다.",
      );
    }
    this.acceptanceBaseUrl = options.acceptanceBaseUrl
      ? acceptanceBaseUrl(options.acceptanceBaseUrl)
      : undefined;
    this.provider = options.provider;
  }

  async create(input: {
    email: string;
    expiresInSeconds?: number;
    role: InviteeRole;
    subject: string;
    workspaceId: string;
  }): Promise<CreateWorkspaceEmailInvitationResponse> {
    const actor = await this.workspaceService.requirePermission(
      input.workspaceId,
      input.subject,
      "manage_members",
    );
    const role = invitationRole(input.role);
    if (actor.role !== "owner" && role === "admin") {
      throw new DomainForbiddenError("관리자 이메일 초대는 작업공간 소유자만 생성할 수 있습니다.");
    }
    const workspace = await this.workspaces.findById(input.workspaceId);
    if (!workspace) throw new DomainNotFoundError("작업공간을 찾을 수 없습니다.");
    const now = this.dependencies.clock.now();
    const ttlMs = ttl(input.expiresInSeconds, this.maximumTtlMs);
    const accessToken = requiredToken(this.tokenGenerator());
    const invitation = WorkspaceEmailInvitation.create(
      {
        createdBySubject: actor.subject,
        email: input.email,
        expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
        role,
        tokenHash: hash(accessToken),
        workspaceId: input.workspaceId,
      },
      this.dependencies,
    );
    const snapshot = invitation.snapshot();
    await this.invitations.create(invitation, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "workspace_email_invitation",
          occurredAt: snapshot.createdAt,
          payload: {
            emailHash: hash(invitationEmail(snapshot.email)),
            role: snapshot.role,
          },
          type: "workspace.invitation.created",
          workspaceId: snapshot.workspaceId,
        },
        this.dependencies,
      ),
    ]);
    const result: CreateWorkspaceEmailInvitationResponse = {
      accessToken,
      invitation: presentWorkspaceEmailInvitation(snapshot, now),
    };
    if (this.provider) {
      result.delivery = await this.deliver(snapshot, accessToken);
    }
    return result;
  }

  async listDeliveries(
    workspaceId: string,
    invitationId: string,
    subject: string,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse[]> {
    await this.workspaceService.requirePermission(
      workspaceId,
      subject,
      "manage_members",
    );
    const invitation = await this.invitations.findById(
      workspaceId,
      invitationId,
    );
    if (!invitation) {
      throw new DomainNotFoundError("작업공간 이메일 초대를 찾을 수 없습니다.");
    }
    return this.invitations.listDeliveries(workspaceId, invitationId);
  }

  async retryDelivery(input: {
    accessToken: string;
    invitationId: string;
    subject: string;
    workspaceId: string;
  }): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    await this.workspaceService.requirePermission(
      input.workspaceId,
      input.subject,
      "manage_members",
    );
    if (!this.provider) {
      throw new DomainConflictError(
        "작업공간 이메일 초대 전달 공급자가 구성되지 않았습니다.",
      );
    }
    const snapshot = await this.invitations.findById(
      input.workspaceId,
      input.invitationId,
    );
    if (!snapshot) {
      throw new DomainNotFoundError("작업공간 이메일 초대를 찾을 수 없습니다.");
    }
    verifyToken(input.accessToken, snapshot.tokenHash);
    const invitation = presentWorkspaceEmailInvitation(
      snapshot,
      this.dependencies.clock.now(),
    );
    if (invitation.status !== "pending") {
      throw new DomainConflictError(
        "대기 중인 작업공간 이메일 초대만 다시 전달할 수 있습니다.",
      );
    }
    const deliveries = await this.invitations.listDeliveries(
      input.workspaceId,
      input.invitationId,
    );
    const sending = deliveries.findLast((item) => item.status === "sending");
    return sending
      ? this.sendDelivery(snapshot, input.accessToken, sending)
      : this.deliver(snapshot, input.accessToken);
  }

  async list(
    workspaceId: string,
    subject: string,
  ): Promise<WorkspaceEmailInvitationResponse[]> {
    await this.workspaceService.requirePermission(workspaceId, subject, "manage_members");
    const now = this.dependencies.clock.now();
    const invitations = await this.invitations.findAllByWorkspace(workspaceId);
    return invitations.map((invitation) => presentWorkspaceEmailInvitation(invitation, now));
  }

  async cancel(input: {
    invitationId: string;
    subject: string;
    workspaceId: string;
  }): Promise<WorkspaceEmailInvitationResponse> {
    await this.workspaceService.requirePermission(input.workspaceId, input.subject, "manage_members");
    const snapshot = await this.invitations.findById(input.workspaceId, input.invitationId);
    if (!snapshot) throw new DomainNotFoundError("작업공간 이메일 초대를 찾을 수 없습니다.");
    const invitation = WorkspaceEmailInvitation.restore(snapshot);
    const changed = invitation.cancel(this.dependencies.clock.now().toISOString());
    const saved = changed
      ? await this.invitations.save(invitation, [
          createOutboxEvent(
            {
              aggregateId: snapshot.id,
              aggregateType: "workspace_email_invitation",
              payload: {},
              type: "workspace.invitation.cancelled",
              workspaceId: snapshot.workspaceId,
            },
            this.dependencies,
          ),
        ])
      : snapshot;
    return presentWorkspaceEmailInvitation(saved, this.dependencies.clock.now());
  }

  async accept(input: {
    accessToken: string;
    email: string;
    invitationId: string;
    subject: string;
    workspaceId: string;
  }): Promise<WorkspaceMembershipResponse> {
    const snapshot = await this.invitations.findById(input.workspaceId, input.invitationId);
    if (!snapshot) throw new DomainNotFoundError("작업공간 이메일 초대를 찾을 수 없습니다.");
    verifyToken(input.accessToken, snapshot.tokenHash);
    const invitation = WorkspaceEmailInvitation.restore(snapshot);
    const acceptedAt = this.dependencies.clock.now().toISOString();
    const changed = invitation.accept({
      acceptedAt,
      acceptedByEmail: input.email,
      acceptedBySubject: input.subject,
    });
    if (!changed) {
      if (snapshot.acceptedBySubject === input.subject) {
        const membership = await this.workspaces.findMembership(input.workspaceId, input.subject);
        if (membership) return membership;
      }
      throw new DomainConflictError("이 작업공간 초대는 이미 다른 사용자에게 수락되었습니다.");
    }
    const existingMembership = await this.workspaces.findMembership(
      input.workspaceId,
      input.subject,
    );
    const membership =
      existingMembership ??
      createWorkspaceMembership(
        input.workspaceId,
        input.subject,
        snapshot.role,
        this.dependencies,
      );
    await this.invitations.accept(invitation, membership, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "workspace_email_invitation",
          occurredAt: acceptedAt,
          payload: {
            acceptedBySubjectHash: hash(input.subject.trim()),
            role: snapshot.role,
          },
          type: "workspace.invitation.accepted",
          workspaceId: input.workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return membership;
  }

  private async deliver(
    invitation: ReturnType<WorkspaceEmailInvitation["snapshot"]>,
    accessToken: string,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    const provider = this.provider;
    const baseUrl = this.acceptanceBaseUrl;
    if (!provider || !baseUrl) {
      throw new DomainConflictError(
        "작업공간 이메일 초대 전달 공급자가 구성되지 않았습니다.",
      );
    }
    const attemptedAt = this.dependencies.clock.now().toISOString();
    const deliveryId = this.dependencies.ids.next();
    const requested = await this.invitations.beginDelivery(
      {
        attemptedAt,
        deliveryId,
        invitationId: invitation.id,
        provider: provider.providerId,
        workspaceId: invitation.workspaceId,
      },
      createOutboxEvent(
        {
          aggregateId: invitation.id,
          aggregateType: "workspace_email_invitation",
          occurredAt: attemptedAt,
          payload: { deliveryId, provider: provider.providerId },
          type: "workspace.invitation.delivery.requested",
          workspaceId: invitation.workspaceId,
        },
        this.dependencies,
      ),
    );
    return this.sendDelivery(invitation, accessToken, requested);
  }

  private async sendDelivery(
    invitation: ReturnType<WorkspaceEmailInvitation["snapshot"]>,
    accessToken: string,
    requested: WorkspaceEmailInvitationDeliveryResponse,
  ): Promise<WorkspaceEmailInvitationDeliveryResponse> {
    const provider = this.provider;
    const baseUrl = this.acceptanceBaseUrl;
    if (!provider || !baseUrl || requested.provider !== provider.providerId) {
      throw new DomainConflictError(
        "작업공간 이메일 초대 전달 공급자 구성이 시도 원장과 일치하지 않습니다.",
      );
    }
    let result;
    try {
      result = validProviderDeliveryResult(
        await provider.send({
        acceptUrl: invitationAcceptUrl(baseUrl, invitation, accessToken),
        email: invitation.email,
        expiresAt: invitation.expiresAt,
        idempotencyKey: requested.id,
        invitationId: invitation.id,
        role: invitation.role,
        workspaceId: invitation.workspaceId,
        }),
        requested.attemptedAt,
      );
    } catch (error) {
      const failedAt = this.dependencies.clock.now().toISOString();
      const failure = deliveryFailure(error);
      return this.invitations.failDelivery(
        {
          deliveryId: requested.id,
          failedAt,
          ...failure,
          workspaceId: invitation.workspaceId,
        },
        createOutboxEvent(
          {
            aggregateId: invitation.id,
            aggregateType: "workspace_email_invitation",
            occurredAt: failedAt,
            payload: {
              attemptNumber: requested.attemptNumber,
              deliveryId: requested.id,
              failureCode: failure.failureCode,
              provider: provider.providerId,
            },
            type: "workspace.invitation.delivery.failed",
            workspaceId: invitation.workspaceId,
          },
          this.dependencies,
        ),
      );
    }
    return this.invitations.completeDelivery(
      {
        deliveryId: requested.id,
        providerMessageId: result.providerMessageId,
        sentAt: result.sentAt,
        workspaceId: invitation.workspaceId,
      },
      createOutboxEvent(
        {
          aggregateId: invitation.id,
          aggregateType: "workspace_email_invitation",
          occurredAt: result.sentAt,
          payload: {
            attemptNumber: requested.attemptNumber,
            deliveryId: requested.id,
            provider: provider.providerId,
          },
          type: "workspace.invitation.delivery.sent",
          workspaceId: invitation.workspaceId,
        },
        this.dependencies,
      ),
    );
  }
}

function invitationRole(value: InviteeRole): InviteeRole {
  return value;
}

function ttl(value: number | undefined, maximumTtlMs: number): number {
  const seconds = value ?? 7 * 86_400;
  if (!Number.isSafeInteger(seconds) || seconds < 60 || seconds * 1_000 > maximumTtlMs) {
    throw new DomainConflictError("이메일 초대 유효기간은 1분 이상 정책 상한 이하여야 합니다.");
  }
  return seconds * 1_000;
}

function requiredToken(value: string): string {
  const token = value.trim();
  if (!/^[A-Za-z0-9_-]{43,512}$/u.test(token)) throw new Error("초대 토큰 생성기가 올바른 토큰을 반환하지 않았습니다.");
  return token;
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function verifyToken(value: string, expectedHash: string): void {
  const actual = Buffer.from(hash(value.trim()), "hex");
  const expected = Buffer.from(expectedHash, "hex");
  if (actual.byteLength !== expected.byteLength || !timingSafeEqual(actual, expected)) {
    throw new DomainForbiddenError("작업공간 이메일 초대 토큰이 올바르지 않습니다.");
  }
}

function acceptanceBaseUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("작업공간 이메일 초대 수락 URL이 올바르지 않습니다.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("작업공간 이메일 초대 수락 URL 보안 정책을 충족하지 않습니다.");
  }
  return url;
}

function invitationAcceptUrl(
  baseUrl: URL,
  invitation: ReturnType<WorkspaceEmailInvitation["snapshot"]>,
  accessToken: string,
): string {
  const url = new URL(baseUrl);
  url.searchParams.set("workspaceId", invitation.workspaceId);
  url.searchParams.set("invitationId", invitation.id);
  url.searchParams.set("accessToken", accessToken);
  if (url.toString().length > 4_000) {
    throw new DomainConflictError("작업공간 이메일 초대 수락 URL이 너무 깁니다.");
  }
  return url.toString();
}

function deliveryFailure(error: unknown): {
  failureCode: string;
  failureMessage: string;
} {
  if (error instanceof WorkspaceEmailInvitationProviderError) {
    return {
      failureCode: error.code.trim().slice(0, 100) || "provider_failed",
      failureMessage: safeDeliveryFailureMessage(error.message),
    };
  }
  return {
    failureCode: "provider_unavailable",
    failureMessage:
      error instanceof Error
        ? `이메일 초대 공급자 호출 실패: ${error.name}`
        : "이메일 초대 공급자 호출 실패",
  };
}

function safeDeliveryFailureMessage(value: string): string {
  return (
    value
      .replace(/([^\s@]+)@([^\s@]+\.[^\s@]+)/gu, "[redacted-email]")
      .replace(/([?&]accessToken=)[^&\s]+/giu, "$1[redacted]")
      .replace(/\b[A-Za-z0-9_-]{43,512}\b/gu, "[redacted-token]")
      .trim()
      .slice(0, 2_000) || "이메일 초대 공급자 실패"
  );
}

function validProviderDeliveryResult(
  result: { providerMessageId: string; sentAt: string },
  attemptedAt: string,
): { providerMessageId: string; sentAt: string } {
  const providerMessageId = result.providerMessageId.trim();
  const sentAt = new Date(result.sentAt);
  if (
    !providerMessageId ||
    providerMessageId.length > 500 ||
    /[\u0000-\u001f\u007f]/u.test(providerMessageId) ||
    Number.isNaN(sentAt.getTime()) ||
    sentAt.toISOString() < attemptedAt
  ) {
    throw new WorkspaceEmailInvitationProviderError(
      "invalid_provider_response",
      "이메일 초대 공급자 응답 계약이 올바르지 않습니다.",
    );
  }
  return {
    providerMessageId,
    sentAt: sentAt.toISOString(),
  };
}
