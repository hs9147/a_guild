import type { FastifyInstance } from "fastify";

import type { AppContext } from "../../app-context.js";
import type { SurfaceCard } from "./cards.js";
import { selectCards } from "./select.js";

/**
 * A2A 표면 — **읽는 문이다.**
 *
 * 이 아래에는 쓰기가 없고, 그것을 주석이 아니라 **경로의 생김새**로 지킨다:
 * `GET` 둘뿐이고 라우터에 다른 메서드를 등록하지 않는다. 길드는 증거·라이선스·
 * 금고를 들고 있는 저장소다 — 새로 여는 문은 **어디까지인지 문 자체에 적혀
 * 있어야** 나중에 조용히 넓어지지 않는다.
 *
 * 발급자가 설정되지 않으면 **이 라우터가 통째로 서지 않는다**(`server.ts`).
 * 반쯤 열린 문을 만들지 않는다.
 */
export function registerA2aRoutes(
  app: FastifyInstance,
  context: AppContext,
): void {
  const a2aAccess = context.a2aAccess;
  if (!a2aAccess) return;

  app.get("/.well-known/agent-card.json", async (request, reply) => {
    reply.header("cache-control", "public, max-age=300");
    return context.agentCard;
  });

  /**
   * 채널 표면 — 카드 **목록**을 낸다.
   *
   * 작업공간이 여럿인 사람에게는 **작업공간마다 카드 묶음**을 낸다. 「어디를
   * 볼지 고르라」고 묻고 그 선택을 어딘가에 저장하는 길도 있었지만, 그러면
   * 읽는 문에 쓰기가 하나 생기고 길드 스키마가 늘어난다 — **카드가 원래
   * 목록이므로 그냥 다 내면 된다.** 고르는 일은 화면에서 지나가는 것으로 족하다.
   */
  app.get("/a2a/channel-surface", async (request, reply) => {
    const principal = await a2aAccess.principal(request);
    reply.header("cache-control", "no-store");

    // **방이 파티의 것이면 그 파티만 낸다**(주관자 확정 — *"길드와 파티는
    // 별도로 채널에 추가"*).
    //
    // 길드 방과 파티 방은 다른 자리다. 파티의 작품을 길드 방에 내면 «모집단이
    // 함께 보는 자리»에 남의 파티 자료가 섞이고, 파티 방은 정작 자기 것을
    // 못 본다. 부르는 쪽이 «어느 파티의 방인가»를 말한다.
    //
    // **모르는 파티를 물으면 빈 목록이다.** 남의 파티를 물어도 그 사람의
    // 소속에서 걸러지므로, 이 인자가 권한을 넓히지 않는다.
    const asked = (request.query as { party?: unknown } | undefined)?.party;
    const party = typeof asked === "string" && asked.trim() !== "" ? asked.trim() : undefined;
    const memberships =
      party === undefined
        ? principal.memberships
        : principal.memberships.filter((entry) => entry.workspace.partyRef === party);

    // **파티가 없을 때는 길드로 표시한다**(주관자 확정, 2026-08-28).
    //
    // 카드 제목은 그 카드가 **누구의 것인가**를 말한다. 파티가 있으면 그 파티의
    // 이름이고, 없으면 말할 주체가 없다 — 그때 남는 이름이 «길드»다. 길드는
    // 파티가 서는 자리이지 그 자체로 활동하는 주체가 아니므로, 이 이름은
    // «여기가 어디인가»만 말하고 «누구의 것인가»는 말하지 않는다.
    //
    // **«초대를 요청하라»고 말하지 않는다.** 공리 이전에는 작업공간에 초대받는
    // 것이 길이었는데, 이제 없는 것은 작업공간이 아니라 **파티**다 — 작업공간은
    // 파티가 생기면 따라온다. 틀린 길을 안내하면 그대로 따라가서 막힌다.
    if (memberships.length === 0) {
      return [
        {
          title: "길드",
          text:
            "아직 파티가 없습니다.\n" +
            "society에서 파티를 만들거나 모집 중인 파티에 들어가면 그 파티의 작품이 여기에 섭니다.",
        },
      ] satisfies SurfaceCard[];
    }

    const cards: SurfaceCard[] = [];

    // **고르는 것은 에이전트다**(`select.ts`). 여기서는 고른 것을 낼 뿐이다.
    for (const { membership, producer } of selectCards({ ...principal, memberships })) {
      {
        // **한 카드가 실패해도 나머지는 낸다.** 표면 하나가 통째로 비면 채널이
        // 「길드가 죽었다」로 보이는데, 실제로는 카드 하나가 못 뜬 것이다.
        let card: SurfaceCard | undefined;
        try {
          card = await producer.produce(context, membership);
        } catch (error) {
          request.log.warn(
            { cardId: producer.id, err: error },
            "a2a 카드 생성 실패",
          );
          continue;
        }
        if (!card) continue;

        // **파티가 있으면 파티 이름이다**(주관자 확정, 2026-08-28).
        //
        // 카드 제목이 답하는 것은 «이 안이 무엇인가»가 아니라 **«누구의
        // 것인가»**다 — 프레임 카드에서 사이트 주소를 제목으로 삼은 것과 같은
        // 규칙이다. 무엇인가는 뒤에 붙고, **「작품 목록」은 그중 하나일 뿐이다.**
        //
        // **하나뿐일 때도 붙인다.** 종전에는 «없는 구분이 있는 것처럼 보인다»며
        // 뺐는데, 그것은 이 이름을 **구분자**로 본 것이다. 이름은 구분자가
        // 아니라 **주체**이고, 주체는 하나뿐이어도 이름이 있다.
        //
        // 이 이름이 곧 파티 이름이다 — 길드에서 작업공간은 파티가 갖는
        // 손잡이이고(`workspaces.party_ref`), 길드가 따로 짓는 이름이 아니다.
        cards.push({ ...card, title: `${membership.workspace.name} · ${card.title}` });
      }
    }

    return cards;
  });
}
