import type {
  OutboxEvent,
  OutboxEventHandler,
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

    log({
      event: "integration_event_handled",
      message: event,
    });
  };
}
