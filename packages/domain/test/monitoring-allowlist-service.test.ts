import type {
  DetectionResponse,
  MonitoringAllowlistEntryResponse,
  WorkResponse,
} from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  Detection,
  detectionDedupeKey,
  DomainConflictError,
  DomainNotFoundError,
  DomainValidationError,
  MonitoringAllowlistReclassificationService,
  MonitoringAllowlistService,
  MonitoringService,
  mergeDetectionOccurrence,
  normalizeMonitoringDomain,
  type DetectionRepository,
  type MonitoringAllowlistRepository,
  type OutboxEvent,
  type SaveMonitoringAllowlistEntryResult,
  type WorkRepository,
} from "../src/index.js";

describe("MonitoringAllowlistService", () => {
  it("normalizes scopes and matches only exact or explicit subdomains", async () => {
    const repository = new MemoryAllowlistRepository();
    const service = new MonitoringAllowlistService(
      repository,
      workRepository(),
      dependencies(),
    );
    const global = await service.create({
      domain: "Example.COM.",
      includeSubdomains: true,
      workspaceId: "workspace-1",
    });
    const scoped = await service.create({
      domain: "shop.example.com",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    const duplicate = await service.create({
      domain: "example.com",
      includeSubdomains: true,
      workspaceId: "workspace-1",
    });

    expect(global).toMatchObject({
      created: true,
      entry: {
        domain: "example.com",
        includeSubdomains: true,
      },
    });
    expect(scoped.entry).toMatchObject({
      domain: "shop.example.com",
      workId: "work-1",
    });
    expect(duplicate).toMatchObject({
      created: false,
      entry: {
        id: global.entry.id,
      },
    });
    await expect(
      service.match(
        "workspace-1",
        "work-1",
        "cdn.example.com",
      ),
    ).resolves.toMatchObject({
      id: global.entry.id,
    });
    await expect(
      service.match(
        "workspace-1",
        "work-1",
        "shop.example.com",
      ),
    ).resolves.toMatchObject({
      id: scoped.entry.id,
    });
    await expect(
      service.match(
        "workspace-1",
        "work-1",
        "example.com.evil.test",
      ),
    ).resolves.toBeNull();
    await expect(
      service.list("workspace-1", "work-1"),
    ).resolves.toHaveLength(2);

    await service.remove("workspace-1", scoped.entry.id);
    await expect(
      service.remove("workspace-1", scoped.entry.id),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
  });

  it("rejects wildcards, URLs, and unknown work scopes", async () => {
    const service = new MonitoringAllowlistService(
      new MemoryAllowlistRepository(),
      workRepository(),
      dependencies(),
    );

    expect(() => normalizeMonitoringDomain("*.example.com")).toThrow(
      DomainValidationError,
    );
    expect(() =>
      normalizeMonitoringDomain("https://example.com/path"),
    ).toThrow(DomainValidationError);
    expect(() => normalizeMonitoringDomain(".example.com")).toThrow(
      DomainValidationError,
    );
    await expect(
      service.create({
        domain: "example.com",
        workId: "missing",
        workspaceId: "workspace-1",
      }),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
  });

  it("updates normalized scopes, clears optional fields, and rejects duplicates", async () => {
    const repository = new MemoryAllowlistRepository();
    const service = new MonitoringAllowlistService(
      repository,
      workRepository(),
      dependencies(),
    );
    const first = await service.create({
      domain: "old.example",
      note: "기존 메모",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    const duplicate = await service.create({
      domain: "duplicate.example",
      includeSubdomains: true,
      workspaceId: "workspace-1",
    });

    await expect(
      service.update("workspace-1", first.entry.id, {
        domain: "New.Example.",
        includeSubdomains: true,
        note: null,
        workId: null,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        domain: "new.example",
        includeSubdomains: true,
      }),
    );
    const updated = await repository.findById(
      "workspace-1",
      first.entry.id,
    );

    expect(updated).not.toHaveProperty("note");
    expect(updated).not.toHaveProperty("workId");
    await expect(
      service.update("workspace-1", first.entry.id, {
        workId: "missing",
      }),
    ).rejects.toBeInstanceOf(DomainNotFoundError);
    await expect(
      service.update("workspace-1", first.entry.id, {
        domain: duplicate.entry.domain,
        includeSubdomains: duplicate.entry.includeSubdomains,
      }),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      service.update("workspace-1", first.entry.id, {}),
    ).rejects.toBeInstanceOf(DomainValidationError);
  });

  it("automatically authorizes pending detections without overriding human review", async () => {
    const allowlistRepository = new MemoryAllowlistRepository();
    const allowlist = new MonitoringAllowlistService(
      allowlistRepository,
      workRepository(),
      dependencies(),
    );
    const detections = new MemoryDetectionRepository();
    const monitoring = new MonitoringService(
      workRepository(),
      detections,
      dependencies(),
      allowlist,
    );

    await allowlist.create({
      domain: "licensed.example",
      includeSubdomains: true,
      workspaceId: "workspace-1",
    });
    const authorized = await monitoring.record({
      matchType: "exact",
      provider: "provider-1",
      sourceUrl: "https://cdn.licensed.example/copy",
      workId: "work-1",
      workspaceId: "workspace-1",
    });

    expect(authorized).toMatchObject({
      reviewNote:
        "허용 도메인 자동 판정: licensed.example",
      reviewStatus: "authorized",
    });

    await monitoring.review(
      "workspace-1",
      authorized.id,
      "suspected_infringement",
      "계약 범위 확인 필요",
    );
    const repeated = await monitoring.record({
      matchType: "exact",
      provider: "provider-1",
      sourceUrl: "https://cdn.licensed.example/copy",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    const unmatched = await monitoring.record({
      matchType: "similar",
      provider: "provider-1",
      sourceUrl: "https://unlicensed.example/copy",
      workId: "work-1",
      workspaceId: "workspace-1",
    });

    expect(repeated).toMatchObject({
      occurrenceCount: 2,
      reviewNote: "계약 범위 확인 필요",
      reviewStatus: "suspected_infringement",
    });
    expect(unmatched.reviewStatus).toBe("pending");
  });

  it("retroactively authorizes only matching pending detections", async () => {
    const sharedDependencies = dependencies();
    const allowlistRepository = new MemoryAllowlistRepository();
    const detectionRepository = new MemoryDetectionRepository();
    const allowlist = new MonitoringAllowlistService(
      allowlistRepository,
      workRepository(),
      sharedDependencies,
    );
    const monitoring = new MonitoringService(
      workRepository(),
      detectionRepository,
      sharedDependencies,
      allowlist,
    );
    const reclassification =
      new MonitoringAllowlistReclassificationService(
        allowlistRepository,
        detectionRepository,
        sharedDependencies,
      );
    const pending = await monitoring.record({
      matchType: "exact",
      provider: "provider-1",
      sourceUrl: "https://cdn.partner.example/copy",
      workId: "work-1",
      workspaceId: "workspace-1",
    });
    const humanReviewed = await monitoring.record({
      matchType: "similar",
      provider: "provider-1",
      sourceUrl: "https://cdn.partner.example/other-copy",
      workId: "work-1",
      workspaceId: "workspace-1",
    });

    await monitoring.review(
      "workspace-1",
      humanReviewed.id,
      "excluded",
      "사람이 제외함",
    );
    const created = await allowlist.create({
      domain: "partner.example",
      includeSubdomains: true,
      workspaceId: "workspace-1",
    });

    await expect(
      reclassification.reclassify(
        "workspace-1",
        created.entry.id,
      ),
    ).resolves.toEqual({
      authorized: 1,
      scanned: 1,
    });
    await expect(
      detectionRepository.findById("workspace-1", pending.id),
    ).resolves.toMatchObject({
      reviewNote: `허용 도메인 소급 판정: partner.example (${created.entry.id})`,
      reviewStatus: "authorized",
    });
    await expect(
      detectionRepository.findById(
        "workspace-1",
        humanReviewed.id,
      ),
    ).resolves.toMatchObject({
      reviewNote: "사람이 제외함",
      reviewStatus: "excluded",
    });
    await expect(
      reclassification.reclassify(
        "workspace-1",
        created.entry.id,
      ),
    ).resolves.toEqual({
      authorized: 0,
      scanned: 0,
    });
  });
});

class MemoryAllowlistRepository
  implements MonitoringAllowlistRepository
{
  private readonly entries: MonitoringAllowlistEntryResponse[] = [];

  async delete(
    workspaceId: string,
    entryId: string,
  ): Promise<boolean> {
    const index = this.entries.findIndex(
      (entry) =>
        entry.workspaceId === workspaceId &&
        entry.id === entryId,
    );

    if (index < 0) {
      return false;
    }

    this.entries.splice(index, 1);
    return true;
  }

  async findAll(
    workspaceId: string,
    workId?: string,
  ): Promise<MonitoringAllowlistEntryResponse[]> {
    return this.entries
      .filter(
        (entry) =>
          entry.workspaceId === workspaceId &&
          (workId === undefined ||
            entry.workId === undefined ||
            entry.workId === workId),
      )
      .map((entry) => structuredClone(entry));
  }

  async findById(
    workspaceId: string,
    entryId: string,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    return (
      this.entries.find(
        (entry) =>
          entry.workspaceId === workspaceId &&
          entry.id === entryId,
      ) ?? null
    );
  }

  async save(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<SaveMonitoringAllowlistEntryResult> {
    const existing = this.entries.find(
      (candidate) =>
        candidate.workspaceId === entry.workspaceId &&
        candidate.workId === entry.workId &&
        candidate.domain === entry.domain &&
        candidate.includeSubdomains === entry.includeSubdomains,
    );

    if (existing) {
      return {
        created: false,
        entry: structuredClone(existing),
      };
    }

    this.entries.push(structuredClone(entry));
    return {
      created: true,
      entry: structuredClone(entry),
    };
  }

  async update(
    entry: MonitoringAllowlistEntryResponse,
  ): Promise<MonitoringAllowlistEntryResponse | null> {
    const index = this.entries.findIndex(
      (candidate) =>
        candidate.workspaceId === entry.workspaceId &&
        candidate.id === entry.id,
    );

    if (index < 0) {
      return null;
    }

    const duplicate = this.entries.find(
      (candidate) =>
        candidate.id !== entry.id &&
        candidate.workspaceId === entry.workspaceId &&
        candidate.workId === entry.workId &&
        candidate.domain === entry.domain &&
        candidate.includeSubdomains === entry.includeSubdomains,
    );

    if (duplicate) {
      throw new DomainConflictError(
        "같은 범위의 허용 규칙이 이미 있습니다.",
      );
    }

    this.entries[index] = structuredClone(entry);
    return structuredClone(entry);
  }
}

class MemoryDetectionRepository implements DetectionRepository {
  private readonly detections = new Map<string, DetectionResponse>();

  async authorizeIfPending(
    workspaceId: string,
    detectionId: string,
    note: string,
    reviewedAt: string,
    _event: OutboxEvent,
  ): Promise<DetectionResponse | null> {
    const snapshot = this.detections.get(detectionId);

    if (!snapshot || snapshot.workspaceId !== workspaceId) {
      return null;
    }

    const detection = Detection.restore(snapshot);
    const authorized = detection.authorizeIfPending(note, {
      now: () => new Date(reviewedAt),
    });

    if (!authorized) {
      return null;
    }

    const updated = detection.snapshot();
    this.detections.set(detectionId, updated);
    return structuredClone(updated);
  }

  async findAllByWorkspace(
    workspaceId: string,
    workId?: string,
  ): Promise<DetectionResponse[]> {
    return [...this.detections.values()].filter(
      (detection) =>
        detection.workspaceId === workspaceId &&
        (!workId || detection.workId === workId),
    );
  }

  async findByDedupeKey(
    workspaceId: string,
    dedupeKey: string,
  ): Promise<DetectionResponse | null> {
    return (
      [...this.detections.values()].find(
        (detection) =>
          detection.workspaceId === workspaceId &&
          detectionDedupeKey(
            detection.provider,
            detection.workId,
            detection.sourceUrl,
          ) === dedupeKey,
      ) ?? null
    );
  }

  async findById(
    workspaceId: string,
    detectionId: string,
  ): Promise<DetectionResponse | null> {
    const detection = this.detections.get(detectionId);
    return detection?.workspaceId === workspaceId
      ? structuredClone(detection)
      : null;
  }

  async recordAtomic(
    detection: Detection,
    eventFactory: (
      stored: DetectionResponse,
      created: boolean,
    ) => OutboxEvent,
  ): Promise<{ created: boolean; detection: DetectionResponse }> {
    const candidate = detection.snapshot();
    const dedupeKey = detectionDedupeKey(
      candidate.provider,
      candidate.workId,
      candidate.sourceUrl,
    );
    const existing = [...this.detections.values()].find(
      (stored) =>
        stored.workspaceId === candidate.workspaceId &&
        detectionDedupeKey(
          stored.provider,
          stored.workId,
          stored.sourceUrl,
        ) === dedupeKey,
    );
    const created = existing === undefined;
    const stored = existing
      ? mergeDetectionOccurrence(existing, candidate)
      : candidate;
    eventFactory(stored, created);
    this.detections.set(stored.id, stored);
    return { created, detection: structuredClone(stored) };
  }

  async save(detection: Detection): Promise<void> {
    const snapshot = detection.snapshot();
    this.detections.set(snapshot.id, snapshot);
  }
}

function workRepository(): WorkRepository {
  const work: WorkResponse = {
    createdAt: "2026-07-29T00:00:00.000Z",
    id: "work-1",
    status: "active",
    title: "작품",
    updatedAt: "2026-07-29T00:00:00.000Z",
    workspaceId: "workspace-1",
  };

  return {
    findAllByWorkspace: async () => [work],
    findById: async (workspaceId, workId) =>
      workspaceId === work.workspaceId && workId === work.id
        ? work
        : null,
    save: async () => undefined,
  };
}

function dependencies() {
  let sequence = 0;

  return {
    clock: {
      now: () => new Date("2026-07-29T00:00:00.000Z"),
    },
    ids: {
      next: () => `id-${++sequence}`,
    },
  };
}
