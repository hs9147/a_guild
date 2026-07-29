import type {
  OutboxEvent,
  OutboxEventHandler,
  MonitoringExecutionService,
  VaultFormatValidationService,
  VaultMalwareScanService,
  VaultPublicationService,
} from "@artist-guild/domain";

export interface IntegrationEventHandlerOptions {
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
