import {
  CaseResponseService,
  CaseService,
  MonitoringService,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryCaseRepository,
  InMemoryCaseResponseRepository,
  InMemoryDetectionRepository,
  InMemoryWorkRepository,
} from "../src/index.js";

describe("case response drafts", () => {
  it("preserves revisions and pins explicit approval to an exact revision", async () => {
    const fixture = await createFixture();
    const created = await fixture.service.create(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        body: "저작물 사용 중단을 요청합니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        recipientName: "Rights Team",
        responseType: "takedown_request",
        subject: "저작물 사용 중단 요청",
      },
    );
    fixture.setNow("2026-08-01T00:01:00.000Z");
    const revised = await fixture.service.revise(
      fixture.workspaceId,
      created.id,
      "editor-1",
      {
        body: "저작물 사용 중단과 삭제 확인을 요청합니다.",
        channel: "email",
        recipientAddress: "rights@example.org",
        recipientName: "Rights Team",
        subject: "저작물 사용 중단 및 삭제 요청",
      },
    );
    fixture.setNow("2026-08-01T00:02:00.000Z");
    const approved = await fixture.service.approve(
      fixture.workspaceId,
      created.id,
      "owner-1",
    );
    const repeated = await fixture.service.approve(
      fixture.workspaceId,
      created.id,
      "owner-1",
    );

    expect(revised).toMatchObject({
      currentRevisionNumber: 2,
      status: "draft",
    });
    expect(revised.revisions).toHaveLength(2);
    expect(approved).toMatchObject({
      approvedAt: "2026-08-01T00:02:00.000Z",
      approvedBySubject: "owner-1",
      approvedRevisionNumber: 2,
      status: "approved",
    });
    expect(repeated).toEqual(approved);
  });

  it("invalidates approval when approved content is revised", async () => {
    const fixture = await createFixture();
    const created = await fixture.service.create(
      fixture.workspaceId,
      fixture.caseId,
      "artist-1",
      {
        body: "출처 표시를 요청합니다.",
        channel: "platform_form",
        recipientAddress: "https://platform.example/report",
        responseType: "attribution_request",
        subject: "출처 표시 요청",
      },
    );
    await fixture.service.approve(
      fixture.workspaceId,
      created.id,
      "owner-1",
    );
    fixture.setNow("2026-08-01T00:03:00.000Z");
    const revised = await fixture.service.revise(
      fixture.workspaceId,
      created.id,
      "artist-1",
      {
        body: "작가명과 원문 링크를 포함한 출처 표시를 요청합니다.",
        channel: "platform_form",
        recipientAddress: "https://platform.example/report",
        subject: "상세 출처 표시 요청",
      },
    );
    const listed = await fixture.service.list(
      fixture.workspaceId,
      fixture.caseId,
    );

    expect(revised).toMatchObject({
      currentRevisionNumber: 2,
      status: "draft",
    });
    expect(revised).not.toHaveProperty("approvedAt");
    expect(revised).not.toHaveProperty("approvedBySubject");
    expect(revised).not.toHaveProperty("approvedRevisionNumber");
    expect(listed).toEqual([revised]);
    await expect(
      fixture.service.get("another-workspace", created.id),
    ).rejects.toThrow("대응 문서를 찾을 수 없습니다.");
  });
});

async function createFixture() {
  let now = new Date("2026-08-01T00:00:00.000Z");
  let sequence = 0;
  const workspaceId = "workspace-response";
  const dependencies = {
    clock: { now: () => now },
    ids: { next: () => `response-test-${++sequence}` },
  };
  const works = new InMemoryWorkRepository();
  const detections = new InMemoryDetectionRepository();
  const cases = new InMemoryCaseRepository();
  const workService = new WorkService(works, dependencies);
  const work = await workService.create({
    title: "대응 문서 검증 작품",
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
    provider: "response-test-provider",
    sourceUrl: "https://public.example.org/copied",
    workId: work.id,
    workspaceId,
  });
  await monitoring.review(
    workspaceId,
    detection.id,
    "suspected_infringement",
  );
  const caseId = (
    await new CaseService(
      works,
      detections,
      cases,
      dependencies,
    ).createFromDetection(workspaceId, detection.id)
  ).id;
  return {
    caseId,
    service: new CaseResponseService(
      cases,
      new InMemoryCaseResponseRepository(),
      dependencies,
    ),
    setNow: (value: string) => {
      now = new Date(value);
    },
    workspaceId,
  };
}
