export interface AgentCardConfig {
  ansName: string;
  url: string;
  version: string;
}

const ANS_EXTENSION = "https://cho-fam.com/ans/v1";
const SURFACE_EXTENSION = "https://cho-fam.com/channel-surface/v1";

/**
 * **개인의 것이다.** 길드가 들고 있는 것은 그 사람의 작품·탐지·증거이지 방의
 * 공유물이 아니다(`chofam:scope/individual`). 그래서 방이 하나여도 화면은
 * 사람마다 다르고, society가 참여자마다 따로 계획을 세운다.
 */
const SCOPE_TAG = "chofam:scope/individual";

/**
 * **프레임을 선언하지 않는다.**
 *
 * 다른 셋은 사다리 1칸(직접 참조)·2칸(그림)을 쓴다. 길드 웹은 자체 세션으로
 * 잠겨 있어 들이면 로그인 화면이 뜨고, 그것과 무관하게 주관자가 *"길드는 a2a에
 * 의해 api 결과 표시"* 로 정했다 — **길드가 3칸(자체 카드)의 선례다.**
 * 그래서 `embed`가 없고 society가 카드를 그린다.
 */
const SKILLS = [
  {
    id: "guild-works",
    name: "작품 현황",
    description:
      "등록한 작품과 감시 설정을 읽는다. 작품을 만들거나 고치지 않는다.",
    tags: ["chofam:kind/query", SCOPE_TAG],
  },
  {
    id: "guild-detections",
    name: "탐지 현황",
    description:
      "무단 사용 탐지와 검토 대기 건수를 읽는다. 검토 판정을 내리지 않는다.",
    tags: ["chofam:kind/query", SCOPE_TAG],
  },
] as const;

export function buildAgentCard(
  config: AgentCardConfig,
): Record<string, unknown> {
  return {
    protocolVersion: "1.0.1",
    name: "Guild",
    // 강제력은 없지만 카드를 읽는 쪽이 범위를 안다 — `guild.watch.v1`의 `watch`와
    // 같은 말을 카드에서도 한 번 더 한다
    description:
      "창작자의 작품과 무단 사용 탐지를 읽는다. 작품·증거·라이선스를 바꾸지 않는다.",
    url: config.url,
    // **JSON-RPC 바인딩을 광고하지 않는다.** 길드가 실제로 내는 것은 채널 표면
    // 확장 하나이고 `/a2a` 아래에 JSON-RPC 처리기가 없다 — 규격 §전송에서
    // 이 칸은 관측 항목이라 등재를 막지 않는다(`agentCard.js`). **없는 것을
    // 적으면 그것을 믿고 부른 쪽이 404를 받고, 원인이 카드에 없다.**
    supportedInterfaces: [],
    version: config.version,
    provider: { organization: "CHOFAM", url: "https://cho-fam.com" },
    capabilities: {
      extensions: [
        {
          uri: ANS_EXTENSION,
          required: false,
          params: { name: config.ansName },
        },
        {
          uri: SURFACE_EXTENSION,
          required: false,
          params: {
            // **경로이지 URL이 아니다** — 카드를 읽은 오리진에 붙는다. 절대
            // URL은 society가 거부하고, 그래서 대리 토큰이 길드 밖으로 나갈
            // 길이 없다.
            path: "/a2a/channel-surface",
            auth: "delegated",
            // **말로 고른다**(규격 §3.1 `params.ask`). 선언한 표면에만 society가
            // `?ask=`를 붙이고, 그 방에서만 「전했습니다」를 적는다 — 안 적으면
            // society는 아무것도 안 보내고 아무 말도 안 한다.
            //
            // 길드는 읽는다: `selectCards`가 그 말로 카드를 좁히고, 좁힌 것이
            // 비면 **비었다고 말한다**(`routes.ts`).
            ask: true,
          },
        },
      ],
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["text/plain"],
    securitySchemes: {
      userBearer: {
        type: "http",
        scheme: "bearer",
        bearerFormat: "JWT",
        description: "CHOFAM 발급자의 사용자 토큰. aud는 guild.watch.v1",
      },
    },
    security: [{ userBearer: [] }],
    skills: SKILLS.map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      tags: [...skill.tags],
    })),
  };
}
