import type { WorkspaceMembershipView } from "@artist-guild/contracts";
import type { WorkspacePermission } from "@artist-guild/domain";

import type { AppContext } from "../../app-context.js";

/**
 * 채널에 뜨는 한 조각.
 *
 * `chofam` 카드 규격 §3.1 `channel-surface/v1`의 응답 원소다. society는 이것을
 * **세지 않고 순서대로** 조각으로 옮긴다 — 무엇이 몇 개 오는지 짐작하지 않는다.
 */
export interface SurfaceCard {
  /** 규격 §3.1의 카드 제목. society가 조각 제목으로 옮긴다. */
  title: string;
  need?: { hint?: string; name: string };
  text: string;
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
  ): Promise<SurfaceCard | undefined>;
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
      return { title: "작품", text: "아직 등록한 작품이 없습니다." };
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
      text:
        pending.length === 0
          ? `${items.length}건 탐지 · 검토 대기 없음`
          : `${items.length}건 탐지 · 검토 대기 ${pending.length}건\n${domains}`,
    };
  },
};

/**
 * **순서가 화면의 순서다.** society가 받은 차례대로 조각을 만든다.
 */
export const CARD_PRODUCERS: readonly CardProducer[] = [works, detections];
