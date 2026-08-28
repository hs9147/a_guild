import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkspaceResponse } from "@artist-guild/contracts";

import { createAppContext } from "../src/app-context.js";
import { TrustedIssuerRegistry } from "../src/auth/issuer-registry.js";
import { createServer } from "../src/server.js";

const CHOFAM = "https://cho-fam.com/api/issuer";
const OTHER = "https://other.example.test/";

const apps: ReturnType<typeof createServer>[] = [];
afterEach(async () => {
  while (apps.length > 0) await apps.pop()?.close();
});

async function harness() {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const keyResolver = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), alg: "RS256", kid: "k" }],
  });
  const context = createAppContext({
    agentCardConfig: {
      ansName: "guild.watch.chofam.v1",
      url: "https://aguild.cho-fam.com",
      version: "0.1.0",
    },
    a2aAuthenticator: new TrustedIssuerRegistry([
      {
        audience: "guild.watch.v1",
        issuer: CHOFAM,
        jwksUrl: "https://cho-fam.com/api/issuer/keys",
        keyResolver,
      },
    ]),
  });
  const app = createServer({ context });
  apps.push(app);

  const token = async (subject: string, issuer = CHOFAM, audience = "guild.watch.v1") =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer(issuer)
      .setAudience(audience)
      .setSubject(subject)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);

  const surface = async (bearer: string) =>
    app.inject({
      headers: { authorization: `Bearer ${bearer}` },
      method: "GET",
      url: "/a2a/channel-surface",
    });

  return { app, surface, token };
}

let partySeq = 0;

/**
 * **작업공간 하나가 파티 하나다** — 길드의 모든 주체는 파티다(주관자 확정).
 * 시험마다 다른 파티를 든다: 같은 파티로 둘을 열면 유니크 제약이 막는다.
 */
async function makeWorkspace(
  app: ReturnType<typeof createServer>,
  subject: string,
  name: string,
): Promise<WorkspaceResponse> {
  partySeq += 1;
  const response = await app.inject({
    body: { name, partyRef: `party-a2a-${partySeq}` },
    headers: { "x-development-subject": subject },
    method: "POST",
    url: "/v1/workspaces",
  });
  return response.json<WorkspaceResponse>();
}

describe("A2A 채널 표면", () => {
  it("작업공간이 없으면 안내 카드 하나만 낸다", async () => {
    const { surface, token } = await harness();
    const response = await surface(await token("연결되지-않은-사람"));

    expect(response.statusCode).toBe(200);
    const cards = response.json<{ text: string; title: string }[]>();
    expect(cards).toHaveLength(1);
    // **파티가 없을 때는 길드로 표시한다** — 말할 주체가 없을 때 남는 이름이다.
    expect(cards[0]?.title).toBe("길드");
    expect(cards[0]?.text).toContain("아직 파티가 없습니다");
    // 없는 것은 작업공간이 아니라 파티다 — 틀린 길을 안내하면 따라가서 막힌다.
    expect(cards[0]?.text).not.toContain("초대");
  });

  it("작품이 없어도 카드를 내고, 탐지 카드는 내지 않는다", async () => {
    const { app, surface, token } = await harness();
    await makeWorkspace(app, "빈-작업공간-주인", "빈 작업공간");

    const cards = (await surface(await token("빈-작업공간-주인"))).json<
      { text: string; title: string }[]
    >();
    // **파티가 있으면 파티 이름이 앞에 선다** — 하나뿐이어도 그렇다.
    // 이름은 구분자가 아니라 주체다.
    expect(cards.map((card) => card.title)).toEqual(["빈 작업공간 · 작품"]);
    expect(cards[0]?.text).toContain("아직 등록한 작품이 없습니다");
  });

  it("작품을 등록하면 제목이 카드에 실린다", async () => {
    const { app, surface, token } = await harness();
    const workspace = await makeWorkspace(app, "작가", "작가의 방");
    await app.inject({
      body: { title: "새벽의 강" },
      headers: {
        "x-development-subject": "작가",
        "x-workspace-id": workspace.id,
      },
      method: "POST",
      url: "/v1/works",
    });

    const cards = (await surface(await token("작가"))).json<
      { text: string; title: string }[]
    >();
    expect(cards[0]?.text).toContain("새벽의 강");
    expect(cards[0]?.title).toBe("작가의 방 · 작품");
  });

  it("작업공간이 여럿이면 카드마다 작업공간 이름을 붙인다", async () => {
    const { app, surface, token } = await harness();
    await makeWorkspace(app, "두-곳-작가", "첫째 방");
    await makeWorkspace(app, "두-곳-작가", "둘째 방");

    const cards = (await surface(await token("두-곳-작가"))).json<
      { title: string }[]
    >();
    expect(cards.map((card) => card.title).sort()).toEqual([
      "둘째 방 · 작품",
      "첫째 방 · 작품",
    ]);
  });

  it("신뢰하지 않는 발급자와 다른 aud를 거절한다", async () => {
    const { surface, token } = await harness();

    expect((await surface(await token("사람", OTHER))).statusCode).toBe(401);
    expect(
      (await surface(await token("사람", CHOFAM, "society"))).statusCode,
    ).toBe(401);
    expect((await surface("아무말")).statusCode).toBe(401);
  });

  it("에이전트 카드가 규격대로 선다", async () => {
    const { app } = await harness();
    const response = await app.inject({
      method: "GET",
      url: "/.well-known/agent-card.json",
    });

    expect(response.statusCode).toBe(200);
    const card = response.json<Record<string, any>>();
    expect(card["name"]).toBe("Guild");
    expect(card["skills"].length).toBeGreaterThan(0);
    // 없는 전송을 광고하지 않는다 — `/a2a` 아래에 JSON-RPC 처리기가 없다
    expect(card["supportedInterfaces"]).toEqual([]);
    for (const skill of card["skills"]) {
      expect(skill.tags).toContain("chofam:scope/individual");
      expect(skill.tags.some((tag: string) => tag.startsWith("chofam:kind/"))).toBe(true);
    }
    const extensions = card["capabilities"].extensions as {
      params?: Record<string, unknown>;
      uri: string;
    }[];
    const surface = extensions.find(
      (extension) => extension.uri === "https://cho-fam.com/channel-surface/v1",
    );
    expect(surface?.params?.["path"]).toBe("/a2a/channel-surface");
    expect(surface?.params?.["auth"]).toBe("delegated");
    // 길드는 사다리 3칸이다 — 프레임을 선언하지 않는다
    expect(surface?.params?.["embed"]).toBeUndefined();
  });

  it("A2A 표면 아래에는 쓰기 경로가 없다", async () => {
    const { app } = await harness();
    const routes = app.printRoutes({ commonPrefix: false });
    const writes = routes
      .split("\n")
      .filter((line) => line.includes("/a2a"))
      .filter((line) => /POST|PUT|PATCH|DELETE/.test(line));
    expect(writes).toEqual([]);
  });

  /**
   * **자르는 쪽은 길드다** — 무엇이 급한지 아는 쪽이 자른다. society는 받은
   * 것을 전부 조각으로 만들어서(`planner.ts`에 상한이 없다) 여기서 안 자르면
   * 파티 수 × 생산자 수가 그대로 화면에 쏟아진다.
   *
   * **자른 것을 말한다** — 조용히 자르면 화면이 «이게 전부»로 읽힌다.
   */
  it("카드를 자르고, 자른 것을 말한다", async () => {
    const { app, surface, token } = await harness();
    // 빈 파티도 작품 카드를 낸다("아직 등록한 작품이 없습니다") — 탐지는
    // 0건이면 카드를 안 내므로, 파티 일곱이면 작품 일곱 장이고 상한 여섯을 넘는다.
    for (let at = 0; at < 7; at += 1) {
      await makeWorkspace(app, "많이-든-사람", `파티 ${at}`);
    }

    const cards = (await surface(await token("많이-든-사람"))).json<{ text: string; title: string }[]>();
    expect(cards.length).toBeLessThanOrEqual(7);
    const last = cards[cards.length - 1];
    expect(last?.title).toBe("그 밖에");
    expect(last?.text).toContain("줄였습니다");
  });

  /**
   * **고른 것이 낼 것이 없으면 그 사실을 말한다.**
   *
   * 말로 고르면 목록이 좁아지고, 좁힌 것이 비어 있을 수 있다. 그때 아무것도
   * 안 내면 사람은 **«고장인가»와 «없는 건가»를 가리지 못한다.**
   */
  it("말로 골랐는데 낼 것이 없으면 그렇게 말한다", async () => {
    const { app, surface, token } = await harness();
    await makeWorkspace(app, "물어보는-사람", "물어보는 방");

    const asked = await app.inject({
      headers: { authorization: `Bearer ${await token("물어보는-사람")}` },
      method: "GET",
      url: "/a2a/channel-surface?ask=" + encodeURIComponent("라이선스 만료된 거"),
    });
    const cards = asked.json<{ text: string; title: string }[]>();
    expect(cards).toHaveLength(1);
    expect(cards[0]?.title).toBe("길드");
    expect(cards[0]?.text).toContain("낼 카드가 없습니다");

    // 말이 없으면 원래대로 — 좁히지 않는다.
    expect((await surface(await token("물어보는-사람"))).json<unknown[]>().length).toBeGreaterThan(0);
  });
});
