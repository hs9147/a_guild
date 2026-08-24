import type {
  OutboxEvent,
  VaultFileSnapshot,
} from "@artist-guild/domain";
import { describe, expect, it, vi } from "vitest";

import { createIntegrationEventHandler } from "../src/integration-event-handler.js";

const event: OutboxEvent = {
  aggregateId: "file-1",
  aggregateType: "vault_file",
  id: "event-1",
  occurredAt: "2026-07-28T00:00:00.000Z",
  payload: {
    fileKind: "source",
    workId: "work-1",
  },
  type: "vault.file.quarantined",
  version: 1,
  workspaceId: "workspace-1",
};
const verifiedEvent: OutboxEvent = {
  ...event,
  id: "event-2",
  type: "vault.file.verified",
};
const validatedEvent: OutboxEvent = {
  ...event,
  id: "event-3",
  type: "vault.file.validated",
};
const availableEvent: OutboxEvent = {
  ...event,
  id: "event-4",
  type: "vault.file.available",
};
const captureRequestedEvent: OutboxEvent = {
  aggregateId: "capture-1",
  aggregateType: "case_capture",
  id: "event-capture-1",
  occurredAt: "2026-08-01T00:00:00.000Z",
  payload: { caseId: "case-1" },
  type: "case.capture.requested",
  version: 1,
  workspaceId: "workspace-1",
};
const attachmentQuarantinedEvent: OutboxEvent = {
  aggregateId: "attachment-1",
  aggregateType: "case_evidence_attachment",
  id: "event-attachment-1",
  occurredAt: "2026-08-01T00:00:00.000Z",
  payload: { caseId: "case-1" },
  type: "case.evidence.attachment.quarantined",
  version: 1,
  workspaceId: "workspace-1",
};
const attachmentVerifiedEvent: OutboxEvent = {
  ...attachmentQuarantinedEvent,
  id: "event-attachment-2",
  type: "case.evidence.attachment.verified",
};
const detectionCreatedEvent: OutboxEvent = {
  aggregateId: "detection-1",
  aggregateType: "detection",
  id: "event-detection-1",
  occurredAt: "2026-08-20T00:00:00.000Z",
  payload: { workId: "work-1" },
  type: "detection.created",
  version: 1,
  workspaceId: "workspace-1",
};

describe("createIntegrationEventHandler", () => {
  it("routes new detections to member notification generation", async () => {
    const notify = vi.fn(async () => ({
      created: 2,
      recipients: 3,
      skipped: 1,
    }));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      detectionNotificationService: { notify },
      log,
    });

    await handler(detectionCreatedEvent);

    expect(notify).toHaveBeenCalledWith("workspace-1", "detection-1");
    expect(log).toHaveBeenCalledWith({
      created: 2,
      detectionId: "detection-1",
      event: "detection_notifications_created",
      recipients: 3,
      skipped: 1,
      workspaceId: "workspace-1",
    });
  });

  it("rejects malformed or unconfigured new-detection notifications", async () => {
    await expect(
      createIntegrationEventHandler()(detectionCreatedEvent),
    ).rejects.toThrow("알림 처리기가 구성되지 않았습니다.");
    await expect(
      createIntegrationEventHandler({
        detectionNotificationService: {
          notify: async () => ({ created: 0, recipients: 0, skipped: 0 }),
        },
      })({ ...detectionCreatedEvent, aggregateType: "work" }),
    ).rejects.toThrow("aggregateType");
  });
  it("routes capture requests to the URL capture service", async () => {
    const execute = vi.fn(async () => ({
      caseId: "case-1",
      id: "capture-1",
      requestedAt: "2026-08-01T00:00:00.000Z",
      requestedBySubject: "artist-1",
      sourceUrl: "https://public.example.org/",
      status: "captured" as const,
      updatedAt: "2026-08-01T00:01:00.000Z",
      versionNumber: 1,
      workspaceId: "workspace-1",
    }));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      caseCaptureService: { execute },
      log,
    });

    await handler(captureRequestedEvent);

    expect(execute).toHaveBeenCalledWith("workspace-1", "capture-1");
    expect(log).toHaveBeenCalledWith({
      captureId: "capture-1",
      event: "case_capture_processed",
      status: "captured",
      workspaceId: "workspace-1",
    });
  });

  it("fails safely when URL capture processing is not configured", async () => {
    await expect(
      createIntegrationEventHandler()(captureRequestedEvent),
    ).rejects.toThrow("URL 캡처 처리기가 구성되지 않았습니다.");
  });

  it("routes quarantined case evidence to malware scanning", async () => {
    const scan = vi.fn(async () => attachment("verified"));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      caseEvidenceMalwareScanService: { scan },
      log,
    });
    await handler(attachmentQuarantinedEvent);
    expect(scan).toHaveBeenCalledWith("workspace-1", "attachment-1");
    expect(log).toHaveBeenCalledWith({
      attachmentId: "attachment-1",
      event: "case_evidence_malware_scan_completed",
      status: "verified",
      workspaceId: "workspace-1",
    });
  });

  it("routes verified case evidence to format validation", async () => {
    const validate = vi.fn(async () => attachment("available"));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      caseEvidenceFormatValidationService: { validate },
      log,
    });
    await handler(attachmentVerifiedEvent);
    expect(validate).toHaveBeenCalledWith(
      "workspace-1",
      "attachment-1",
    );
    expect(log).toHaveBeenCalledWith({
      attachmentId: "attachment-1",
      event: "case_evidence_format_validation_completed",
      status: "available",
      workspaceId: "workspace-1",
    });
  });

  it("fails safely when case evidence processors are not configured", async () => {
    const handler = createIntegrationEventHandler();
    await expect(handler(attachmentQuarantinedEvent)).rejects.toThrow(
      "악성 파일 검사기가 구성되지 않았습니다.",
    );
    await expect(handler(attachmentVerifiedEvent)).rejects.toThrow(
      "형식 검사기가 구성되지 않았습니다.",
    );
  });

  it("routes quarantined Vault events to the malware scanner", async () => {
    const scan = vi.fn(async () => verifiedFile());
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      log,
      vaultScanService: { scan },
    });

    await handler(event);

    expect(scan).toHaveBeenCalledWith("workspace-1", "file-1");
    expect(log).toHaveBeenCalledWith({
      event: "vault_malware_scan_completed",
      fileId: "file-1",
      status: "verified",
      workspaceId: "workspace-1",
    });
  });

  it("fails safely when Vault scanning is not configured", async () => {
    const handler = createIntegrationEventHandler();

    await expect(handler(event)).rejects.toThrow(
      "악성 파일 검사기가 구성되지 않았습니다.",
    );
  });

  it("routes verified Vault events to the format validator", async () => {
    const validate = vi.fn(async () => ({
      ...verifiedFile(),
      formatValidationCompletedAt:
        "2026-07-28T00:02:00.000Z",
      formatValidator: "png-structure-v1",
      status: "validated" as const,
    }));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      log,
      vaultFormatValidationService: { validate },
    });

    await handler(verifiedEvent);

    expect(validate).toHaveBeenCalledWith("workspace-1", "file-1");
    expect(log).toHaveBeenCalledWith({
      event: "vault_format_validation_completed",
      fileId: "file-1",
      status: "validated",
      workspaceId: "workspace-1",
    });
  });

  it("fails safely when Vault format validation is not configured", async () => {
    const handler = createIntegrationEventHandler();

    await expect(handler(verifiedEvent)).rejects.toThrow(
      "파일 형식 검사기가 구성되지 않았습니다.",
    );
  });

  it("routes validated Vault events to the publication service", async () => {
    const publish = vi.fn(async () => ({
      ...verifiedFile(),
      formatValidationCompletedAt:
        "2026-07-28T00:02:00.000Z",
      formatValidator: "png-structure-v1",
      sourceStoredAt: "2026-07-28T00:03:00.000Z",
      status: "available" as const,
    }));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      log,
      vaultPublicationService: { publish },
    });

    await handler(validatedEvent);

    expect(publish).toHaveBeenCalledWith(
      "workspace-1",
      "file-1",
    );
    expect(log).toHaveBeenCalledWith({
      event: "vault_publication_completed",
      fileId: "file-1",
      status: "available",
      workspaceId: "workspace-1",
    });
  });

  it("fails safely when Vault publication is not configured", async () => {
    const handler = createIntegrationEventHandler();

    await expect(handler(validatedEvent)).rejects.toThrow(
      "공개 파생본 처리기가 구성되지 않았습니다.",
    );
  });

  it("routes available derivatives to the configured monitoring provider", async () => {
    const execute = vi.fn(async () => executionResult());
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      log,
      monitoringExecutionService: { execute },
    });

    await handler(availableEvent);

    expect(execute).toHaveBeenCalledWith({
      idempotencyKey: "event-4",
      trigger: "vault_file_available",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(log).toHaveBeenCalledWith({
      derivativeFileId: "file-1",
      event: "work_monitoring_completed",
      executionStatus: "executed",
      fileId: "file-1",
      matchesReceived: 3,
      provider: "google-cloud-vision-web-v1",
      recorded: 2,
      runId: "run-1",
      runStatus: "completed",
      status: "completed",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
  });

  it("rechecks an available derivative when its work becomes active", async () => {
    const execute = vi.fn(async () => ({
      executionStatus: "executed" as const,
      monitoring: {
        provider: "google-cloud-vision-web-v1",
        reason: "derivative_unavailable" as const,
        status: "skipped" as const,
      },
      run: {
        ...completedRun(),
        derivativeFileId: undefined,
        matchesReceived: undefined,
        recorded: undefined,
        skipReason: "derivative_unavailable" as const,
        status: "skipped" as const,
        trigger: "work_activated" as const,
      },
    }));
    const log = vi.fn();
    const handler = createIntegrationEventHandler({
      log,
      monitoringExecutionService: { execute },
    });
    const activated: OutboxEvent = {
      ...event,
      aggregateId: "work-1",
      aggregateType: "work",
      id: "work-event-1",
      payload: {
        fromStatus: "draft",
        toStatus: "active",
      },
      type: "work.activated",
    };

    await handler(activated);

    expect(execute).toHaveBeenCalledWith({
      idempotencyKey: "work-event-1",
      trigger: "work_activated",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    expect(log).toHaveBeenCalledWith({
      event: "work_monitoring_completed",
      executionStatus: "executed",
      provider: "google-cloud-vision-web-v1",
      reason: "derivative_unavailable",
      runId: "run-1",
      runStatus: "skipped",
      status: "skipped",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
  });

  it("rejects malformed available derivative events before provider access", async () => {
    const execute = vi.fn();
    const handler = createIntegrationEventHandler({
      monitoringExecutionService: { execute },
    });

    await expect(
      handler({
        ...availableEvent,
        aggregateType: "work",
      }),
    ).rejects.toThrow("aggregateType");
    await expect(
      handler({
        ...availableEvent,
        payload: {},
      }),
    ).rejects.toThrow("workId");
    expect(execute).not.toHaveBeenCalled();
  });

  it("rejects a Vault event with an inconsistent aggregate type", async () => {
    const handler = createIntegrationEventHandler({
      vaultScanService: { scan: async () => verifiedFile() },
    });

    await expect(
      handler({
        ...event,
        aggregateType: "work",
      }),
    ).rejects.toThrow("aggregateType");
  });

  it("rejects a verified event with an inconsistent aggregate type", async () => {
    const handler = createIntegrationEventHandler({
      vaultFormatValidationService: {
        validate: async () => verifiedFile(),
      },
    });

    await expect(
      handler({
        ...verifiedEvent,
        aggregateType: "work",
      }),
    ).rejects.toThrow("aggregateType");
  });

  it("rejects a validated event with an inconsistent aggregate type", async () => {
    const handler = createIntegrationEventHandler({
      vaultPublicationService: {
        publish: async () => verifiedFile(),
      },
    });

    await expect(
      handler({
        ...validatedEvent,
        aggregateType: "work",
      }),
    ).rejects.toThrow("aggregateType");
  });

  it("keeps unrelated integration events on the generic handler", async () => {
    const log = vi.fn();
    const scan = vi.fn(async () => verifiedFile());
    const handler = createIntegrationEventHandler({
      log,
      vaultScanService: { scan },
    });
    const workEvent: OutboxEvent = {
      ...event,
      aggregateId: "work-1",
      aggregateType: "work",
      type: "work.created",
    };

    await handler(workEvent);

    expect(scan).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({
      event: "integration_event_handled",
      message: workEvent,
    });
  });
});

function attachment(status: "available" | "verified") {
  return {
    caseId: "case-1",
    clientSha256: "a".repeat(64),
    contentType: "image/png",
    createdAt: "2026-08-01T00:00:00.000Z",
    createdBySubject: "artist-1",
    expectedSizeBytes: 10,
    expiresAt: "2026-08-01T00:15:00.000Z",
    fileName: "submitted.png",
    id: "attachment-1",
    origin: "user_submitted" as const,
    status,
    updatedAt: "2026-08-01T00:01:00.000Z",
    versionNumber: 1,
    workspaceId: "workspace-1",
  };
}

function verifiedFile(): VaultFileSnapshot {
  return {
    contentType: "image/png",
    createdAt: "2026-07-28T00:00:00.000Z",
    detectedContentType: "image/png",
    expectedSizeBytes: 8,
    expiresAt: "2026-07-28T00:15:00.000Z",
    fileKind: "source",
    fileName: "original.png",
    id: "file-1",
    malwareScanCompletedAt: "2026-07-28T00:01:00.000Z",
    malwareScanner: "clamav",
    objectKey: "quarantine/workspace-1/work-1/file-1",
    status: "verified",
    updatedAt: "2026-07-28T00:01:00.000Z",
    versionNumber: 1,
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}

function executionResult() {
  return {
    executionStatus: "executed" as const,
    monitoring: {
      derivativeFileId: "file-1",
      matchesReceived: 3,
      provider: "google-cloud-vision-web-v1",
      recorded: 2,
      status: "completed" as const,
    },
    run: completedRun(),
  };
}

function completedRun() {
  return {
    attemptCount: 1,
    derivativeFileId: "file-1",
    finishedAt: "2026-07-29T00:00:01.000Z",
    id: "run-1",
    idempotencyKey: "event-4",
    matchesReceived: 3,
    provider: "google-cloud-vision-web-v1",
    recorded: 2,
    startedAt: "2026-07-29T00:00:00.000Z",
    status: "completed" as const,
    trigger: "vault_file_available" as const,
    updatedAt: "2026-07-29T00:00:01.000Z",
    workId: "work-1",
    workspaceId: "workspace-1",
  };
}
