import type { FastifyInstance } from "fastify";

import type { AppContext } from "../../app-context.js";
import { CARD_PRODUCERS, permitted, type SurfaceCard } from "./cards.js";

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

    if (principal.memberships.length === 0) {
      return [
        {
          title: "길드",
          text:
            "이 계정으로 연결된 길드 작업공간이 없습니다.\n" +
            "작업공간 소유자에게 초대를 요청하면 여기에 작품과 탐지가 나타납니다.",
        },
      ] satisfies SurfaceCard[];
    }

    const many = principal.memberships.length > 1;
    const cards: SurfaceCard[] = [];

    for (const membership of principal.memberships) {
      for (const producer of CARD_PRODUCERS) {
        if (!permitted(membership, producer.requires)) continue;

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

        // 작업공간이 하나뿐이면 이름을 붙이지 않는다 — 없는 구분이 있는 것처럼
        // 보인다. society가 조각 제목에 같은 판단을 한다.
        cards.push(
          many
            ? { ...card, title: `${membership.workspace.name} · ${card.title}` }
            : card,
        );
      }
    }

    return cards;
  });
}
