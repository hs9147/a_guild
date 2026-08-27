import type { WorkspaceMembershipView } from "@artist-guild/contracts";
import type { WorkspaceService } from "@artist-guild/domain";
import type { FastifyRequest } from "fastify";

import { HttpRequestError } from "../http-errors.js";
import {
  AuthenticationError,
  type AuthenticatedPrincipal,
  type RequestAuthenticator,
} from "./oidc-authenticator.js";

/**
 * A2A로 들어온 상대. **작업공간이 이미 풀려 있다.**
 *
 * 표면 처리기에서 풀면 다음 A2A 경로가 같은 해소를 다시 쓰게 된다. 문이 한 번
 * 푸는 편이 낫다 — 그리고 그때 «이 사람이 어디에 속하는가»가 **경로가 아니라
 * 자격의 성질**이라는 것도 함께 드러난다.
 *
 * `x-workspace-id`를 받지 않는다. 부르는 쪽(society)은 길드의 작업공간을
 * 모르고, 알 이유도 없다 — **누구인지만 말하고 어디를 볼지는 길드가 안다.**
 */
export interface A2aPrincipal extends AuthenticatedPrincipal {
  memberships: WorkspaceMembershipView[];
}

export class A2aAccess {
  constructor(
    private readonly workspaceService: WorkspaceService,
    private readonly authenticator: RequestAuthenticator,
  ) {}

  async principal(request: FastifyRequest): Promise<A2aPrincipal> {
    let authenticated: AuthenticatedPrincipal;
    try {
      authenticated = await this.authenticator.authenticate(
        request.headers.authorization,
      );
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw new HttpRequestError(401, "unauthorized", error.message);
      }
      throw error;
    }

    // **삭제 예약·삭제 완료된 작업공간은 빼고 본다.** 일반 경로에서는
    // `requireAccessible`이 409로 막는 자리인데, 여기서는 막을 것이 아니라
    // **애초에 낼 카드가 없는 것**이다 — 채널에 오류를 띄울 일이 아니다.
    const memberships = (
      await this.workspaceService.listForSubject(authenticated.subject)
    ).filter((entry) => entry.workspace.status === "active");

    return { ...authenticated, memberships };
  }
}
