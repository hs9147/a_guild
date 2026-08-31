import type { WorkspaceMembershipView } from "@artist-guild/contracts";
import type { WorkspacePermission } from "@artist-guild/domain";

import type { AppContext } from "../../app-context.js";

/**
 * 채널에 뜨는 한 조각.
 *
 * `chofam` 카드 규격 §3.1 `channel-surface/v1`의 응답 원소다. society는 이것을
 * **세지 않고 순서대로** 조각으로 옮긴다 — 무엇이 몇 개 오는지 짐작하지 않는다.
 */
/**
 * 그 카드가 부르는 것 — **아는 쪽이 말한다.**
 *
 *   action  지금 사람이 해야 한다      만료 임박 · 검토 대기
 *   change  달라졌다                   새 탐지 · 상태 전이
 *   state   그냥 지금 상태             작품 n건
 *
 * **고르는 쪽이 다시 캐지 않는다.** 탐지 생산자가 이미 검토 대기 건수를
 * 아는데 고르는 쪽이 그걸 또 세면, 같은 사실을 두 곳에서 읽고 두 곳이 갈린다.
 * society의 `risk`가 조각과 함께 오는 것과 같은 축이다.
 */
export type Urgency = "action" | "change" | "state";

export const URGENCY_ORDER: Record<Urgency, number> = { action: 0, change: 1, state: 2 };

/**
 * 나가는 모양 — **규격 §3.1이 정한 두 칸뿐이다.**
 *
 * **`need`를 두지 않는다.** 규격은 `need.kind = "text"`를 요구하고 받는 곳으로
 * **같은 경로의 `PUT`**을 정하는데, 이 표면에는 `GET` 둘뿐이다(`routes.ts`).
 * 낼 수 있게 해 두면 **채우는 순간 society가 조용히 버리고**(`kind`가 없다)
 * 설령 그렸더라도 **제출할 자리가 없다.** 쓰기가 생기는 날 함께 연다.
 */
export interface SurfaceCard {
  /** 규격 §3.1의 카드 제목. society가 조각 제목으로 옮긴다. */
  title: string;
  text: string;
}

/**
 * 고르는 동안만 드는 것.
 *
 * **`urgency`는 규격 밖이다.** 길드가 자기 순서를 정하는 데 쓰고 **응답에는
 * 싣지 않는다** — 받는 쪽이 모르는 칸을 계약에 얹으면, 언젠가 그 칸을 읽는
 * 코드가 저쪽에 생기고 그때부터 규격에 없는 것이 계약이 된다.
 */
export interface PickedCard extends SurfaceCard {
  /** 없으면 `state`다 — 말하지 않은 카드는 급하지 않다. */
  urgency?: Urgency;
}

/**
 * 카드를 내는 자리.
 *
 * **「작품 목록」은 특별하지 않다**(주관자 확정: *"작품 목록은 guild가 낼 수 있는
 * 카드 중 하나. 모든 api가 가능한 카드."*). 그래서 표면 처리기에 카드를 박지
 * 않고 여기에 등록한다 — 카드를 늘리는 일이 **파일 하나**가 되고 표면은 그대로다.
 *
 * `produce`가 `undefined`를 내면 그 카드는 이번에 뜨지 않는다. 「없음」을 굳이
 * 카드로 내는 것과, **낼 것이 없어 안 내는 것**은 다르다.
 */
export interface CardProducer {
  id: string;
  /** 이 역할로 이 카드를 볼 수 있는가. 역할이 낮으면 아예 부르지 않는다. */
  requires: WorkspacePermission;
  produce(
    context: AppContext,
    membership: WorkspaceMembershipView,
  ): Promise<PickedCard | undefined>;
}

const ROLE_PERMISSIONS: Record<string, readonly WorkspacePermission[]> = {
  admin: ["read", "write", "manage_members", "manage_billing", "manage_audit"],
  editor: ["read", "write"],
  owner: ["read", "write", "manage_members", "manage_billing", "manage_audit"],
  support: ["read"],
  viewer: ["read"],
};

export function permitted(
  membership: WorkspaceMembershipView,
  permission: WorkspacePermission,
): boolean {
  return (
    ROLE_PERMISSIONS[membership.membership.role]?.includes(permission) ?? false
  );
}

const works: CardProducer = {
  id: "works",
  requires: "read",
  async produce(context, membership) {
    const items = await context.workService.list(
      membership.workspace.id,
    );
    if (items.length === 0) {
      // **아직 아무것도 안 한 파티에는 이것이 다음 할 일이다.**
      return { title: "작품", text: "아직 등록한 작품이 없습니다.", urgency: "action" };
    }

    // **초안도 그 사람의 것이다.** 활성만 세면 방금 등록한 작품이 숫자에만
    // 잡히고 목록에서는 사라진다 — 등록 직후에 카드를 보는 것이 가장 흔한
    // 순간인데 거기서 «내 것이 맞는지»를 확인할 수 없다. 시험이 그렇게 났다.
    const recent = [...items]
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))
      .slice(0, 5);
    const active = items.filter((work) => work.status === "active");
    const watched = items.filter((work) => work.monitoringEnabled);

    const titles = recent
      .map((work) => `· ${work.title}${work.status === "draft" ? " (초안)" : ""}`)
      .join("\n");
    const more = items.length > recent.length ? `\n외 ${items.length - recent.length}건` : "";

    return {
      title: "작품",
      text:
        `${items.length}건 등록 · 활성 ${active.length}건 · 감시 ${watched.length}건\n` +
        `${titles}${more}`,
    };
  },
};

const detections: CardProducer = {
  id: "detections",
  requires: "read",
  async produce(context, membership) {
    const items = await context.monitoringService.list(
      membership.workspace.id,
    );

    // 탐지가 하나도 없는 것은 **좋은 소식이지 빈 화면이 아니다.** 다만 작품
    // 카드가 이미 «감시 n건»을 말하므로 여기서 또 «0건»을 내면 같은 말이 둘이다.
    if (items.length === 0) return undefined;

    const pending = items.filter(
      (item) => item.reviewStatus === "pending",
    );
    const domains = [...new Set(pending.map((item) => item.domain))]
      .slice(0, 5)
      .map((domain) => `· ${domain}`)
      .join("\n");

    return {
      title: "탐지",
      // **검토 대기가 있으면 사람이 판정해야 한다.** 없으면 그냥 상태다 —
      // 「탐지 3건」은 이미 지나간 일이고 부르는 행동이 없다.
      urgency: pending.length > 0 ? "action" : "state",
      text:
        pending.length === 0
          ? `${items.length}건 탐지 · 검토 대기 없음`
          : `${items.length}건 탐지 · 검토 대기 ${pending.length}건\n${domains}`,
    };
  },
};

/**
 * 만료가 임박한 것 — **갱신해야 한다.**
 *
 * `validUntil`이 오늘부터 이 안에 드는 것만 센다. 넓히면 «아직 한참 남은 것»이
 * 급한 자리에 서고, 좁히면 사람이 손쓸 시간이 없을 때 처음 알게 된다.
 */
const EXPIRY_WINDOW_DAYS = 30;

const licenses: CardProducer = {
  id: "licenses",
  requires: "read",
  async produce(context, membership) {
    const items = await context.licenseService.list(membership.workspace.id);

    // **끝난 것과 취소된 것은 급하지 않다.** 갱신할 대상은 아직 살아 있는 것이다.
    const live = items.filter((license) => license.effectivityStatus === "active");
    if (live.length === 0) return undefined;

    const deadline = new Date(Date.now() + EXPIRY_WINDOW_DAYS * 86_400_000).toISOString();
    const soon = live
      .filter((license) => license.validUntil <= deadline)
      .sort((left, right) => left.validUntil.localeCompare(right.validUntil));

    // 임박한 것이 없으면 **부르는 행동이 없다** — 「라이선스 3건」은 상태일 뿐이다.
    if (soon.length === 0) return undefined;

    const lines = soon
      .slice(0, 3)
      .map((license) => `· ${license.buyerName} — ${license.validUntil.slice(0, 10)}까지`)
      .join("\n");

    return {
      title: "라이선스",
      urgency: "action",
      text: `${soon.length}건이 ${EXPIRY_WINDOW_DAYS}일 안에 만료됩니다\n${lines}`,
    };
  },
};

/**
 * 아직 끝나지 않은 사건 — **응답해야 한다.**
 *
 * 끝난 것(`resolved`·`closed_no_action`)은 빼고, 남은 것 중 **기다리는 쪽이
 * 우리인 단계**를 앞세운다 — `waiting`은 상대의 답을 기다리는 중이라 지금
 * 할 일이 없다.
 */
const OURS: readonly string[] = ["new", "reviewing", "contact_prepared"];

const cases: CardProducer = {
  id: "cases",
  requires: "read",
  async produce(context, membership) {
    const items = await context.caseService.list(membership.workspace.id);
    const open = items.filter(
      (entry) => entry.status !== "resolved" && entry.status !== "closed_no_action",
    );
    if (open.length === 0) return undefined;

    const ours = open.filter((entry) => OURS.includes(entry.status));
    return {
      title: "사건",
      // 우리 차례가 아니면 상태다 — 기다리는 것은 부르는 행동이 아니다.
      urgency: ours.length > 0 ? "action" : "state",
      text:
        ours.length > 0
          ? `${open.length}건 진행 중 · 우리 차례 ${ours.length}건`
          : `${open.length}건 진행 중 · 상대의 답을 기다리는 중`,
    };
  },
};

/**
 * 감시가 실패한 것 — **고쳐야 한다.**
 *
 * **최근 것만 본다.** 오래된 실패는 이미 지나갔거나 이미 고쳤고, 그것까지
 * 세면 한 번 실패한 파티가 영영 빨갛게 남는다.
 */
const FAILURE_WINDOW_DAYS = 7;

const monitoring: CardProducer = {
  id: "monitoring",
  requires: "read",
  async produce(context, membership) {
    const from = new Date(Date.now() - FAILURE_WINDOW_DAYS * 86_400_000).toISOString();
    const failed = await context.monitoringRunQueryService.list({
      from,
      limit: 20,
      status: "failed",
      workspaceId: membership.workspace.id,
    });
    if (failed.length === 0) return undefined;

    // **사유를 함께 낸다.** 「3건 실패」만으로는 고칠 것이 무엇인지 알 수 없고,
    // 사람이 결국 다른 화면을 열어 봐야 한다.
    const reasons = [...new Set(failed.map((run) => run.errorCode).filter(Boolean))]
      .slice(0, 3)
      .map((code) => `· ${code}`)
      .join("\n");

    return {
      title: "감시",
      urgency: "action",
      text:
        `최근 ${FAILURE_WINDOW_DAYS}일 실패 ${failed.length}건` +
        (reasons === "" ? "" : `\n${reasons}`),
    };
  },
};

/**
 * **순서가 화면의 순서다.** society가 받은 차례대로 조각을 만든다.
 *
 * **행동을 부르는 것만 카드가 된다** — 방은 대시보드가 아니다. 그래서 여기
 * 없는 것이 설계다: 감사 이력·증적 목록·구독 상태는 읽기 표면으로 있지만
 * 부르는 행동이 없어 카드가 아니다.
 */
export const CARD_PRODUCERS: readonly CardProducer[] = [
  licenses,
  cases,
  monitoring,
  detections,
  works,
];
