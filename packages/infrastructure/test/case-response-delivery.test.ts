import {
  CaseResponseDeliveryProviderError,
  CaseResponseDeliveryService,
  CaseResponseService,
  CaseService,
  MonitoringService,
  WorkService,
  type SendCaseResponseDeliveryInput,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryCaseRepository,
  InMemoryCaseResponseDeliveryRepository,
  InMemoryCaseResponseRepository,
  InMemoryDetectionRepository,
  InMemoryWorkRepository,
} from "../src/index.js";

describe("approved case response delivery ledger", () => {
  it("sends and preserves the exact approved revision idempotently", async () => {
    const fixture = await createFixture();
    const approved = await fixture.createApprovedResponse();

    fixture.setNow("2026-08-01T00:04:00.000Z");
    const concurrent = await Promise.all([
      fixture.deliveries.send(
        fixture.workspaceId,
        approved.id,
        "send-once",
      ),
      fixture.deliveries.send(
        fixture.workspaceId,
        approved.id,
        "send-once",
      ),
    ]);
    const delivered = await fixture.deliveries.get(
      fixture.workspaceId,
      concurrent[0]!.id,
    );

    expect(delivered).toMatchObject({
      approvedRevisionNumber: 1,
      attempts: 1,
      provider: "test-mail",
      providerMessageId: "message-1",
      status: "submitted",
    });
    expect(delivered.approvedRevision).toEqual(approved.revisions[0]);
    expect(new Set(concurrent.map((item) => item.id)).size).toBe(1);
    expect(fixture.sent).toHaveLength(1);

    fixture.setNow("2026-08-01T00:05:00.000Z");
    await fixture.responses.revise(
      fixture.workspaceId,
      approved.id,
      "editor-1",
      {
        body: "승인 이후 변경된 본문",
        channel: "email",
        recipientAddress: "rights@example.org",
        subject: "변경된 제목",
      },
    );
    expect(
      await fixture.deliveries.get(fixture.workspaceId, delivered.id),
    ).toEqual(delivered);
    await expect(
      fixture.deliveries.send(
        fixture.workspaceId,
        approved.id,
        "changed-revision",
      ),
    ).rejects.toThrow(/승인/u);
  });

  it("retries a failed provider call with the same ledger identity", async () => {
    const fixture = await createFixture({ failures: 1 });
    const approved = await fixture.createApprovedResponse();

    const failed = await fixture.deliveries.send(
      fixture.workspaceId,
      approved.id,
      "retry-key",
    );
    expect(failed).toMatchObject({
      attempts: 1,
      failureCode: "temporary_failure",
      status: "failed",
    });

    fixture.setNow("2026-08-01T00:06:00.000Z");
    const retried = await fixture.deliveries.send(
      fixture.workspaceId,
      approved.id,
      "retry-key",
    );
    expect(retried).toMatchObject({
      attempts: 2,
      providerMessageId: "message-2",
      status: "submitted",
    });
    expect(retried).not.toHaveProperty("failureCode");
    expect(fixture.sent).toHaveLength(2);
  });

  it("deduplicates provider outcomes and immutable inbound responses", async () => {
    const fixture = await createFixture();
    const approved = await fixture.createApprovedResponse();
    const submitted = await fixture.deliveries.send(
      fixture.workspaceId,
      approved.id,
      "outcome-key",
    );

    const delivered = await fixture.deliveries.recordStatus(
      fixture.workspaceId,
      submitted.id,
      {
        occurredAt: "2026-08-01T00:10:00.000Z",
        providerEventId: "provider-event-1",
        status: "delivered",
      },
    );
    const repeated = await fixture.deliveries.recordStatus(
      fixture.workspaceId,
      submitted.id,
      {
        occurredAt: "2026-08-01T00:11:00.000Z",
        providerEventId: "provider-event-1",
        status: "delivered",
      },
    );
    expect(repeated).toEqual(delivered);

    const firstInbound = await fixture.deliveries.recordInbound(
      fixture.workspaceId,
      submitted.id,
      "artist-1",
      {
        body: "삭제를 완료했습니다.",
        channel: "email",
        idempotencyKey: "inbound-message-1",
        receivedAt: "2026-08-01T00:12:00.000Z",
        senderAddress: "rights@example.org",
        subject: "Re: 삭제 요청",
      },
    );
    const duplicateInbound = await fixture.deliveries.recordInbound(
      fixture.workspaceId,
      submitted.id,
      "another-recorder",
      {
        body: "중복으로 들어온 다른 본문",
        channel: "email",
        idempotencyKey: "inbound-message-1",
        senderAddress: "other@example.org",
      },
    );
    expect(duplicateInbound).toEqual(firstInbound);
    expect(
      await fixture.deliveries.listInbound(
        fixture.workspaceId,
        submitted.id,
      ),
    ).toEqual([firstInbound]);
  });
});

async function createFixture(options: { failures?: number } = {}) {
  let now = new Date("2026-08-01T00:00:00.000Z");
  let sequence = 0;
  let remainingFailures = options.failures ?? 0;
  const workspaceId = "workspace-delivery";
  const sent: SendCaseResponseDeliveryInput[] = [];
  const dependencies = {
    clock: { now: () => now },
    ids: { next: () => `delivery-test-${++sequence}` },
  };
  const works = new InMemoryWorkRepository();
  const detections = new InMemoryDetectionRepository();
  const cases = new InMemoryCaseRepository();
  const responseRepository = new InMemoryCaseResponseRepository();
  const deliveryRepository =
    new InMemoryCaseResponseDeliveryRepository();
  const workService = new WorkService(works, dependencies);
  const work = await workService.create({
    title: "발송 원장 검증 작품",
    workspaceId,
  });
  await workService.changeStatus(workspaceId, work.id, "active");
  const monitoring = new MonitoringService(
    works,
    detections,
    dependencies,
  );
  const detection = await monitoring.record({
    matchType: "exact",
    provider: "delivery-test-provider",
    sourceUrl: "https://public.example.org/copied-delivery",
    workId: work.id,
    workspaceId,
  });
  await monitoring.review(
    workspaceId,
    detection.id,
    "suspected_infringement",
  );
  const caseService = new CaseService(
    works,
    detections,
    cases,
    dependencies,
  );
  const rightsCase = await caseService.createFromDetection(
    workspaceId,
    detection.id,
  );
  await caseService.changeStatus(workspaceId, rightsCase.id, "reviewing");
  await caseService.changeStatus(
    workspaceId,
    rightsCase.id,
    "contact_prepared",
  );
  const responses = new CaseResponseService(
    cases,
    responseRepository,
    dependencies,
  );
  const deliveries = new CaseResponseDeliveryService(
    cases,
    responseRepository,
    deliveryRepository,
    {
      providerId: "test-mail",
      send: async (input) => {
        sent.push(structuredClone(input));
        if (remainingFailures > 0) {
          remainingFailures -= 1;
          throw new CaseResponseDeliveryProviderError(
            "temporary_failure",
            "temporary provider failure",
          );
        }
        return {
          providerMessageId: `message-${sent.length}`,
          submittedAt: now.toISOString(),
        };
      },
    },
    dependencies,
  );

  return {
    createApprovedResponse: async () => {
      const response = await responses.create(
        workspaceId,
        rightsCase.id,
        "artist-1",
        {
          body: "저작물 사용 중단을 요청합니다.",
          channel: "email",
          recipientAddress: "rights@example.org",
          responseType: "takedown_request",
          subject: "저작물 사용 중단 요청",
        },
      );
      return responses.approve(workspaceId, response.id, "owner-1");
    },
    deliveries,
    responses,
    sent,
    setNow: (value: string) => {
      now = new Date(value);
    },
    workspaceId,
  };
}
