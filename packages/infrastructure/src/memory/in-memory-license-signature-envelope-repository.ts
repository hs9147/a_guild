import {
  DomainConflictError,
  type ApplyLicenseSignatureEnvelopeEventInput,
  type ApplyLicenseSignatureEnvelopeEventResult,
  type CreateLicenseSignatureEnvelopeResult,
  type LicenseSignatureEnvelope,
  type LicenseSignatureEnvelopeEventRecord,
  type LicenseSignatureEnvelopeRepository,
  type LicenseSignatureEnvelopeSnapshot,
  type OutboxEvent,
  type StoredLicenseSignatureArtifact,
} from "@artist-guild/domain";

import { InMemoryLicenseRepository } from "./in-memory-license-repository.js";

export class InMemoryLicenseSignatureEnvelopeRepository
  implements LicenseSignatureEnvelopeRepository
{
  private readonly envelopes = new Map<
    string,
    LicenseSignatureEnvelopeSnapshot
  >();
  private readonly providerEvents = new Map<
    string,
    LicenseSignatureEnvelopeEventRecord
  >();
  readonly recordedEvents: OutboxEvent[] = [];

  constructor(private readonly licenses: InMemoryLicenseRepository) {}

  async create(
    envelope: LicenseSignatureEnvelope,
    _sourceArtifact: StoredLicenseSignatureArtifact,
    _events: readonly OutboxEvent[] = [],
  ): Promise<CreateLicenseSignatureEnvelopeResult> {
    const snapshot = envelope.snapshot();
    const existing = [...this.envelopes.values()].find(
      (candidate) =>
        candidate.id === snapshot.id ||
        (candidate.workspaceId === snapshot.workspaceId &&
          candidate.licenseId === snapshot.licenseId &&
          candidate.licenseRevisionNumber === snapshot.licenseRevisionNumber) ||
        (candidate.provider === snapshot.provider &&
          candidate.providerEnvelopeId === snapshot.providerEnvelopeId),
    );
    if (existing) {
      if (existing.id === snapshot.id) {
        return { created: false, record: structuredClone(existing) };
      }
      throw new DomainConflictError(
        "라이선스 리비전 또는 공급자 봉투가 이미 전자서명 원장에 있습니다.",
      );
    }
    this.envelopes.set(snapshot.id, structuredClone(snapshot));
    return { created: true, record: structuredClone(snapshot) };
  }

  async findAllByLicense(workspaceId: string, licenseId: string) {
    return [...this.envelopes.values()]
      .filter(
        (envelope) =>
          envelope.workspaceId === workspaceId &&
          envelope.licenseId === licenseId,
      )
      .sort(
        (left, right) =>
          right.licenseRevisionNumber - left.licenseRevisionNumber ||
          right.createdAt.localeCompare(left.createdAt) ||
          right.id.localeCompare(left.id),
      )
      .map((envelope) => structuredClone(envelope));
  }

  async findById(workspaceId: string, envelopeId: string) {
    const envelope = this.envelopes.get(envelopeId);
    return envelope?.workspaceId === workspaceId
      ? structuredClone(envelope)
      : null;
  }

  async findByLicenseRevision(
    workspaceId: string,
    licenseId: string,
    revisionNumber: number,
  ) {
    const envelope = [...this.envelopes.values()].find(
      (candidate) =>
        candidate.workspaceId === workspaceId &&
        candidate.licenseId === licenseId &&
        candidate.licenseRevisionNumber === revisionNumber,
    );
    return envelope ? structuredClone(envelope) : null;
  }

  async applyEvent(
    input: ApplyLicenseSignatureEnvelopeEventInput,
  ): Promise<ApplyLicenseSignatureEnvelopeEventResult> {
    const snapshot = input.envelope.snapshot();
    const current = this.envelopes.get(snapshot.id);
    if (!current || current.workspaceId !== snapshot.workspaceId) {
      throw new Error("전자서명 봉투를 찾을 수 없습니다.");
    }
    const eventKey = providerEventKey(
      input.event.provider,
      input.event.providerEventId,
    );
    if (this.providerEvents.has(eventKey)) {
      return { outcome: "duplicate", record: structuredClone(current) };
    }
    if (current.updatedAt !== input.expectedUpdatedAt) {
      return { outcome: "concurrent", record: structuredClone(current) };
    }
    if (input.license) await this.licenses.save(input.license);
    this.providerEvents.set(eventKey, structuredClone(input.event));
    if (input.event.applied) {
      this.envelopes.set(snapshot.id, structuredClone(snapshot));
      return { outcome: "applied", record: structuredClone(snapshot) };
    }
    return { outcome: "applied", record: structuredClone(current) };
  }

  async recordEvents(
    workspaceId: string,
    events: readonly OutboxEvent[],
  ): Promise<void> {
    if (events.some((event) => event.workspaceId !== workspaceId)) {
      throw new DomainConflictError(
        "전자서명 감사 이벤트 작업공간이 일치하지 않습니다.",
      );
    }
    this.recordedEvents.push(...structuredClone(events));
  }

  findEvents(envelopeId: string): LicenseSignatureEnvelopeEventRecord[] {
    return [...this.providerEvents.values()]
      .filter((event) => event.envelopeId === envelopeId)
      .sort(
        (left, right) =>
          left.receivedAt.localeCompare(right.receivedAt) ||
          left.id.localeCompare(right.id),
      )
      .map((event) => structuredClone(event));
  }
}

function providerEventKey(provider: string, providerEventId: string): string {
  return `${provider}\u0000${providerEventId}`;
}
