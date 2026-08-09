import type { MonitoringProviderBillingRecordResponse } from "@artist-guild/contracts";
import type {
  MonitoringProviderBillingRepository,
  SaveMonitoringProviderBillingRecordResult,
} from "@artist-guild/domain";

export class InMemoryMonitoringProviderBillingRepository
  implements MonitoringProviderBillingRepository
{
  private readonly records = new Map<
    string,
    MonitoringProviderBillingRecordResponse
  >();

  async appendCorrection(
    candidate: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    const existing = [...this.records.values()].find(
      (record) =>
        record.workspaceId === candidate.workspaceId &&
        record.monitoringProviderCallId ===
          candidate.monitoringProviderCallId &&
        record.idempotencyKey === candidate.idempotencyKey,
    );

    if (existing) {
      return {
        created: false,
        record: structuredClone(existing),
      };
    }

    const current = (
      await this.findAllByCallId(
        candidate.workspaceId,
        candidate.monitoringProviderCallId,
      )
    )[0];

    if (!current) {
      throw new Error(
        "최초 청구 대조 없이 정정 리비전을 저장할 수 없습니다.",
      );
    }

    const record: MonitoringProviderBillingRecordResponse = {
      ...structuredClone(candidate),
      revisionNumber: current.revisionNumber + 1,
      supersedesBillingRecordId: current.id,
    };
    this.records.set(record.id, record);

    return { created: true, record: structuredClone(record) };
  }

  async findAllByCallId(
    workspaceId: string,
    callId: string,
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.workspaceId === workspaceId &&
          record.monitoringProviderCallId === callId,
      )
      .sort(
        (left, right) =>
          right.revisionNumber - left.revisionNumber ||
          right.id.localeCompare(left.id),
      )
      .map((record) => structuredClone(record));
  }

  async findByCallIds(
    workspaceId: string,
    callIds: readonly string[],
  ): Promise<MonitoringProviderBillingRecordResponse[]> {
    const ids = new Set(callIds);

    const latest = new Map<
      string,
      MonitoringProviderBillingRecordResponse
    >();

    for (const record of this.records.values()) {
      if (
        record.workspaceId !== workspaceId ||
        !ids.has(record.monitoringProviderCallId)
      ) {
        continue;
      }

      const current = latest.get(record.monitoringProviderCallId);

      if (!current || current.revisionNumber < record.revisionNumber) {
        latest.set(record.monitoringProviderCallId, record);
      }
    }

    return [...latest.values()]
      .filter(
        (record) =>
          record.workspaceId === workspaceId &&
          ids.has(record.monitoringProviderCallId),
      )
      .map((record) => structuredClone(record));
  }

  async save(
    record: MonitoringProviderBillingRecordResponse,
  ): Promise<SaveMonitoringProviderBillingRecordResult> {
    const existing = [...this.records.values()].find(
      (candidate) =>
        candidate.workspaceId === record.workspaceId &&
        candidate.monitoringProviderCallId ===
          record.monitoringProviderCallId &&
        candidate.revisionNumber === 1,
    );

    if (existing) {
      return {
        created: false,
        record: structuredClone(existing),
      };
    }

    this.records.set(record.id, structuredClone(record));
    return {
      created: true,
      record: structuredClone(record),
    };
  }
}
