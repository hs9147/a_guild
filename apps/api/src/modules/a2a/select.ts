import type { WorkspaceMembershipView } from "@artist-guild/contracts";

import type { A2aPrincipal } from "../../auth/a2a-access.js";
import { CARD_PRODUCERS, permitted, type CardProducer } from "./cards.js";

/**
 * **무엇을 낼지 고르는 자리 — 에이전트의 몫이다.**
 *
 * 주관자 확정(2026-08-28) — *"파티와 카드를 채울 api를 에이전트가 선정한다"* ·
 * *"에이전트는 사용자의 선호, 유사성, 관심사에 대한 유동적인 컨텐츠 선정
 * 알고리즘 또는 llm을 갖는다."*
 *
 * **society는 어느 API도 이름으로 부르지 않는다.** 방이 «어느 파티인가»만
 * 말하고(`?party=`), 무엇을 낼지는 여기서 정해진다 — 그래서 고르는 법이 바뀌어도
 * 부르는 쪽은 고칠 것이 없다.
 *
 * ## 지금은 무엇으로 고르는가
 *
 * **선호·관심사 신호가 길드에 없다.** 실측: `notification_preferences` 하나뿐이고
 * 그것은 알림 수단이지 취향이 아니다. 유사성을 재려면 작품 사이의 거리가
 * 있어야 하는데 그것도 없다.
 *
 * **그래서 지금 고르는 규칙은 셋뿐이고, 전부 «있는 것»에서 나온다:**
 *
 *   ① 역할이 허락하는 것만          `permitted`
 *   ② 낼 것이 있는 것만             생산자가 `undefined`를 내면 뺀다
 *   ③ 최근에 움직인 파티이 먼저      `workspace.updatedAt`
 *
 * **없는 신호를 지어내지 않는다.** 취향을 흉내 낸 순서를 지금 넣으면 화면은
 * 그럴듯해지고 그 값이 어디서 왔는지는 아무도 못 짚는다 — 신호가 생기면
 * **이 함수 하나가 바뀐다.**
 *
 * ## 알고리즘이나 LLM이 들어올 자리
 *
 * 입력은 «누가 보는가(`principal`)»와 «낼 수 있는 것 전부»이고 출력은 **순서
 * 붙은 목록**이다. 그 사이를 무엇으로 채우든 부르는 쪽은 모른다 — 규칙이든
 * 점수든 모델이든 이 서명 안에서 바뀐다.
 */
export interface CardChoice {
  membership: WorkspaceMembershipView;
  producer: CardProducer;
}

export function selectCards(principal: A2aPrincipal, ask?: string): CardChoice[] {
  // ③ 최근에 움직인 파티이 먼저다. **«많이 가진 파티»가 아니다** — 그러면
  //    한 번 커진 파티가 영영 위에 남고, 방금 만든 파티는 아래로 밀린다.
  const parties = [...principal.memberships].sort((left, right) =>
    right.workspace.updatedAt.localeCompare(left.workspace.updatedAt),
  );

  const choices: CardChoice[] = [];
  for (const membership of parties) {
    for (const producer of CARD_PRODUCERS) {
      // ① 역할이 허락하지 않으면 부르지도 않는다 — 불러 놓고 버리면 그 사이에
      //    남의 자료가 이 프로세스를 지나간다.
      if (!permitted(membership, producer.requires)) continue;
      choices.push({ membership, producer });
    }
  }

  // **사람이 말한 것이 선정의 입력이다**(주관자 확정, 2026-08-28) — *"채팅은
  // 해당 채널의 카드 선택에 대한 내용"*.
  //
  // **자문이 아니므로 과금이 없다.** 그 방에서 이미 볼 수 있는 것 중에서
  // 고르는 일이다 — 새로 무엇을 만들지 않는다.
  //
  // **지금은 카드 이름으로 고른다.** 선호·유사성 신호가 길드에 없고(실측),
  // 없는 것을 흉내 내면 «왜 그렇게 골랐나»를 아무도 못 짚는다. 알고리즘이나
  // LLM이 들어오면 **이 자리 하나가 바뀐다** — 서명은 그대로다.
  //
  // **아무것도 안 걸리면 자르지 않는다.** 말이 목록을 비우면 사람은 «고장»으로
  // 읽는다 — 걸리는 것이 없으면 원래 낼 것을 그대로 낸다.
  const wanted = ask?.trim().toLowerCase()
  if (wanted !== undefined && wanted !== "") {
    const hit = choices.filter((choice) => matches(choice.producer.id, wanted));
    if (hit.length > 0) return hit;
  }

  // **급함으로 줄 세우는 것은 여기가 아니다.** 생산자가 말하는 급함은 카드를
  // 만들어 봐야 안다(«검토 대기가 있는가»는 세어 봐야 한다). 만들기 전에 아는
  // 것으로 미리 세우면 **두 번 세우게 되고 두 순서가 갈린다** — 만든 뒤에 한
  // 번만 센다(`routes.ts`).
  return choices;
}

/**
 * 그 말이 이 카드를 가리키는가.
 *
 * **`id`는 계약값이 아니라 이 저장소의 낱말이다** — 사람이 쓰는 말과 다르다.
 * 그래서 한글 이름을 함께 둔다. `V-4`가 막는 것은 «계약값을 사람의 말로 바꾸는
 * 표»인데, 이것은 반대 방향이다: 사람의 말에서 우리 낱말을 찾는다.
 */
const NAMES: Record<string, readonly string[]> = {
  works: ["작품", "work"],
  detections: ["탐지", "무단", "detection"],
  licenses: ["라이선스", "license", "만료"],
  cases: ["사건", "case"],
  monitoring: ["감시", "monitor"],
};

function matches(id: string, wanted: string): boolean {
  if (wanted.includes(id)) return true;
  return (NAMES[id] ?? []).some((name) => wanted.includes(name));
}
