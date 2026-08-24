import type {
  CaseCaptureService,
  CaseEvidenceFormatValidationService,
  CaseEvidenceMalwareScanService,
  DetectionNotificationService,
  OutboxEvent,
  OutboxEventHandler,
  MonitoringExecutionService,
  VaultFormatValidationService,
  VaultMalwareScanService,
  VaultPublicationService,
} from "@artist-guild/domain";

export interface IntegrationEventHandlerOptions {
  caseCaptureService?: Pick<CaseCaptureService, "execute">;
  caseEvidenceFormatValidationService?: Pick<
    CaseEvidenceFormatValidationService,
    "validate"
  >;
  caseEvidenceMalwareScanService?: Pick<
    CaseEvidenceMalwareScanService,
    "scan"
  >;
  detectionNotificationService?: Pick<
    DetectionNotificationService,
    "notify"
  >;
  log?: (entry: Record<string, unknown>) => void;
  vaultFormatValidationService?: Pick<
    VaultFormatValidationService,
    "validate"
  >;
  vaultPublicationService?: Pick<
    VaultPublicationService,
    "publish"
  >;
  vaultScanService?: Pick<VaultMalwareScanService, "scan">;
  monitoringExecutionService?: Pick<
    MonitoringExecutionService,
    "execute"
  >;
}

export function createIntegrationEventHandler(
  options: IntegrationEventHandlerOptions = {},
): OutboxEventHandler {
  const log = options.log ?? (() => undefined);

  return async (event: OutboxEvent): Promise<void> => {
    if (event.type === "detection.created") {
      if (event.aggregateType !== "detection") {
        throw new Error(
          "신규 탐지 알림 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }
      if (!options.detectionNotificationService) {
        throw new Error("신규 탐지 알림 처리기가 구성되지 않았습니다.");
      }
      const result = await options.detectionNotificationService.notify(
        event.workspaceId,
        event.aggregateId,
      );
      log({
        created: result.created,
        detectionId: event.aggregateId,
        event: "detection_notifications_created",
        recipients: result.recipients,
        skipped: result.skipped,
        workspaceId: event.workspaceId,
      });
      return;
    }

    if (event.type === "case.capture.requested") {
      if (event.aggregateType !== "case_capture") {
        throw new Error(
          "사건 캡처 요청 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      if (!options.caseCaptureService) {
        throw new Error("사건 URL 캡처 처리기가 구성되지 않았습니다.");
      }

      const capture = await options.caseCaptureService.execute(
        event.workspaceId,
        event.aggregateId,
      );
      log({
        captureId: capture.id,
        event: "case_capture_processed",
        status: capture.status,
        workspaceId: capture.workspaceId,
      });
      return;
    }

    if (event.type === "case.evidence.attachment.quarantined") {
      if (event.aggregateType !== "case_evidence_attachment") {
        throw new Error(
          "사건 증거 격리 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }
      if (!options.caseEvidenceMalwareScanService) {
        throw new Error(
          "사건 증거 악성 파일 검사기가 구성되지 않았습니다.",
        );
      }
      const attachment =
        await options.caseEvidenceMalwareScanService.scan(
          event.workspaceId,
          event.aggregateId,
        );
      log({
        attachmentId: attachment.id,
        event: "case_evidence_malware_scan_completed",
        status: attachment.status,
        workspaceId: attachment.workspaceId,
      });
      return;
    }

    if (event.type === "case.evidence.attachment.verified") {
      if (event.aggregateType !== "case_evidence_attachment") {
        throw new Error(
          "사건 증거 검증 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }
      if (!options.caseEvidenceFormatValidationService) {
        throw new Error(
          "사건 증거 형식 검사기가 구성되지 않았습니다.",
        );
      }
      const attachment =
        await options.caseEvidenceFormatValidationService.validate(
          event.workspaceId,
          event.aggregateId,
        );
      log({
        attachmentId: attachment.id,
        event: "case_evidence_format_validation_completed",
        status: attachment.status,
        workspaceId: attachment.workspaceId,
      });
      return;
    }

    if (event.type === "vault.file.quarantined") {
      if (event.aggregateType !== "vault_file") {
        throw new Error(
          "Vault 격리 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      if (!options.vaultScanService) {
        throw new Error(
          "Vault 악성 파일 검사기가 구성되지 않았습니다.",
        );
      }

      const file = await options.vaultScanService.scan(
        event.workspaceId,
        event.aggregateId,
      );
      log({
        event: "vault_malware_scan_completed",
        fileId: file.id,
        status: file.status,
        workspaceId: file.workspaceId,
      });
      return;
    }

    if (event.type === "vault.file.verified") {
      if (event.aggregateType !== "vault_file") {
        throw new Error(
          "Vault 검증 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      if (!options.vaultFormatValidationService) {
        throw new Error(
          "Vault 파일 형식 검사기가 구성되지 않았습니다.",
        );
      }

      const file = await options.vaultFormatValidationService.validate(
        event.workspaceId,
        event.aggregateId,
      );
      log({
        event: "vault_format_validation_completed",
        fileId: file.id,
        status: file.status,
        workspaceId: file.workspaceId,
      });
      return;
    }

    if (event.type === "vault.file.validated") {
      if (event.aggregateType !== "vault_file") {
        throw new Error(
          "Vault 발행 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      if (!options.vaultPublicationService) {
        throw new Error(
          "Vault 공개 파생본 처리기가 구성되지 않았습니다.",
        );
      }

      const file = await options.vaultPublicationService.publish(
        event.workspaceId,
        event.aggregateId,
      );
      log({
        event: "vault_publication_completed",
        fileId: file.id,
        status: file.status,
        workspaceId: file.workspaceId,
      });
      return;
    }

    if (
      event.type === "vault.file.available" &&
      options.monitoringExecutionService
    ) {
      if (event.aggregateType !== "vault_file") {
        throw new Error(
          "Vault 탐지 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      const workId = event.payload.workId;

      if (typeof workId !== "string" || workId.trim().length === 0) {
        throw new Error(
          "Vault 탐지 이벤트의 workId가 올바르지 않습니다.",
        );
      }

      const result = await options.monitoringExecutionService.execute({
        idempotencyKey: event.id,
        trigger: "vault_file_available",
        workId,
        workspaceId: event.workspaceId,
      });
      log({
        event: "work_monitoring_completed",
        executionStatus: result.executionStatus,
        fileId: event.aggregateId,
        runId: result.run.id,
        runStatus: result.run.status,
        workId,
        workspaceId: event.workspaceId,
        ...(result.executionStatus === "executed"
          ? result.monitoring
          : {}),
      });
      return;
    }

    if (
      event.type === "work.activated" &&
      options.monitoringExecutionService
    ) {
      if (event.aggregateType !== "work") {
        throw new Error(
          "작품 탐지 이벤트의 aggregateType이 올바르지 않습니다.",
        );
      }

      const result = await options.monitoringExecutionService.execute({
        idempotencyKey: event.id,
        trigger: "work_activated",
        workId: event.aggregateId,
        workspaceId: event.workspaceId,
      });
      log({
        event: "work_monitoring_completed",
        executionStatus: result.executionStatus,
        runId: result.run.id,
        runStatus: result.run.status,
        workId: event.aggregateId,
        workspaceId: event.workspaceId,
        ...(result.executionStatus === "executed"
          ? result.monitoring
          : {}),
      });
      return;
    }

    log({
      event: "integration_event_handled",
      message: event,
    });
  };
}
