import { describe, expect, it } from "vitest";
import type { WorkspaceMembershipView } from "@artist-guild/contracts";

import type { A2aPrincipal } from "../src/auth/a2a-access.js";
import { CARD_PRODUCERS } from "../src/modules/a2a/cards.js";
import { selectCards } from "../src/modules/a2a/select.js";

const membership = (name: string, updatedAt: string, role = "owner"): WorkspaceMembershipView =>
  ({
    membership: { createdAt: updatedAt, role, subject: "s", updatedAt, workspaceId: name },
    workspace: {
      createdAt: updatedAt,
      createdBySubject: "s",
      id: name,
      name,
      partyRef: `party-${name}`,
      status: "active",
      updatedAt,
    },
  }) as WorkspaceMembershipView;

const principal = (memberships: WorkspaceMembershipView[]): A2aPrincipal =>
  ({ subject: "s", memberships }) as A2aPrincipal;

describe("에이전트가 카드를 고른다", () => {
  /**
   * **«많이 가진 파티»가 아니라 «최근에 움직인 파티»다** — 크기로 줄을 세우면
   * 한 번 커진 파티가 영영 위에 남고 방금 만든 파티는 아래로 밀린다.
   */
  it("최근에 움직인 파티가 먼저 온다", () => {
    const chosen = selectCards(
      principal([
        membership("먼저", "2026-01-01T00:00:00.000Z"),
        membership("나중", "2026-08-01T00:00:00.000Z"),
      ]),
    );
    expect(chosen[0]?.membership.workspace.name).toBe("나중");
  });

  /**
   * **역할이 허락하지 않으면 부르지도 않는다** — 불러 놓고 버리면 그 사이에
   * 남의 자료가 이 프로세스를 지나간다.
   */
  it("읽을 수 없는 역할에는 카드를 고르지 않는다", () => {
    const none = selectCards(principal([membership("남의 방", "2026-01-01T00:00:00.000Z", "없는역할")]));
    expect(none).toEqual([]);
  });

  /** 파티가 없으면 고를 것도 없다 — 그때 화면에 서는 것은 「길드」 하나다. */
  it("파티가 없으면 빈 목록이다", () => {
    expect(selectCards(principal([]))).toEqual([]);
  });
});

/**
 * **행동을 부르는 것만 카드가 된다** — 방은 대시보드가 아니다.
 *
 * 규칙을 단위로 잰다. 라이선스 하나를 세우려면 서식이나 조건 한 벌이 필요한데,
 * **여기서 재는 것은 그 절차가 아니라 «임박한 것만 카드가 되는가»**다.
 */
describe("만료 임박만 카드가 된다", () => {
  const producer = CARD_PRODUCERS.find((entry) => entry.id === "licenses");
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
  const license = (validUntil: string, effectivityStatus = "active") =>
    ({ buyerName: "산 사람", effectivityStatus, validUntil }) as never;

  const contextWith = (items: unknown[]) =>
    ({ licenseService: { list: async () => items } }) as never;

  it("한참 남은 것은 카드가 아니다 — 「라이선스 3건」은 상태일 뿐이다", async () => {
    const card = await producer?.produce(contextWith([license(at(400))]), membership("방", at(0)));
    expect(card).toBeUndefined();
  });

  it("임박하면 갱신을 부른다", async () => {
    const card = await producer?.produce(
      contextWith([license(at(400)), license(at(5))]),
      membership("방", at(0)),
    );
    expect(card?.urgency).toBe("action");
    expect(card?.text).toContain("1건이 30일 안에 만료됩니다");
  });

  /** 끝난 것은 갱신할 대상이 아니다 — 살아 있는 것만 센다. */
  it("만료된 것은 세지 않는다", async () => {
    const card = await producer?.produce(
      contextWith([license(at(-1), "expired")]),
      membership("방", at(0)),
    );
    expect(card).toBeUndefined();
  });
});

/**
 * **채팅이 카드 선정의 입력이다**(주관자 확정, 2026-08-28) — *"채팅은 해당
 * 채널의 카드 선택에 대한 내용"*.
 *
 * **자문이 아니므로 과금이 없다** — 그 방에서 이미 볼 수 있는 것 중에서 고른다.
 */
describe("말한 것이 카드를 고른다", () => {
  const one = principal([membership("방", "2026-08-01T00:00:00.000Z")]);
  const idsOf = (ask?: string) => selectCards(one, ask).map((choice) => choice.producer.id);

  it("말이 없으면 낼 수 있는 것을 다 낸다", () => {
    expect(idsOf().length).toBeGreaterThan(1);
  });

  it("한글로 말해도 걸린다 — 사람이 쓰는 말에서 우리 낱말을 찾는다", () => {
    expect(idsOf("라이선스 만료된 거 보여줘")).toEqual(["licenses"]);
    expect(idsOf("탐지 어떻게 됐어")).toEqual(["detections"]);
  });

  /**
   * **아무것도 안 걸리면 자르지 않는다.** 말이 목록을 비우면 사람은 «고장»으로
   * 읽는다 — 걸리는 것이 없으면 원래 낼 것을 그대로 낸다.
   */
  it("걸리는 것이 없으면 그대로 낸다", () => {
    expect(idsOf("오늘 날씨 어때")).toEqual(idsOf());
  });
});
