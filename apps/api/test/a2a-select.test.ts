import { describe, expect, it } from "vitest";
import type { WorkspaceMembershipView } from "@artist-guild/contracts";

import type { A2aPrincipal } from "../src/auth/a2a-access.js";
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
