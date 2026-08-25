# CHOFAM 생태계에서 a_guild의 위치

> a_guild 바깥에서 확정된 결정 중 a_guild에 해당하는 것을 정리한다. **결론부터: a_guild에 지금 요구되는 작업은 없다.** 그 이유와, 그럼에도 알아 둘 것을 적는다.
> **기준일:** 2026-08-05

---

## 1. a_guild는 환경 A — 단독 개발·테스트

CHOFAM 실행 환경이 셋으로 갈렸다.

| 환경 | 범위 | a_guild |
|---|---|---|
| **A** | a_guild 단독 | **여기** |
| B | society 계열 연동 (mentor·ethos·slime·society·terra) | 아님 |
| C | paas — 별건 | 아님 |

**1차 구현 목표는 B를 자체 서버에서 운영하는 것**이고, a_guild는 그 대상이 아니다. 따라서 [1차 구현 계획](https://github.com/hs9147/chofam/blob/main/docs/implementation-plan-build.md)의 어느 Phase에도 a_guild 작업이 없다.

### 1.1 이 분리가 사양 결정을 바꿨다

앞선 검토들은 a_guild를 같은 호스트에 두는 전제였고, 그래서 "자체 서버는 32GB 이상"이라는 결론이 나왔다. a_guild가 환경 A로 분리되면서 그 전제가 사라졌다.

a_guild 단독 환경의 용량은 **~6GB**다.

| 항목 | 개수 | 메모리 | 근거 |
|---|---|---|---|
| ClamAV | 1 | ~2GB (`mem_limit` 미설정) | 시그니처 DB 상주 |
| 샌드박스 (pdf·image) | 2 | 512m × 2 | `compose.yaml` |
| 샌드박스 게이트웨이 | 2 | 128m × 2 | `compose.yaml` |
| PostgreSQL 17 | 1 | ~0.5GB | |
| 앱 (api·web·worker·scheduler) | 4 프로세스 | ~2~2.5GB | `package.json` |

**용량이 큰 이유는 a_guild가 신뢰할 수 없는 사용자 업로드를 처리하는 유일한 저장소이기 때문이다.** ClamAV 상주 비용은 업로드가 0건이어도 들고, 샌드박스 4개는 `read_only`·`cap_drop: [ALL]`·`internal: true` 네트워크로 선언한 보안 경계의 대가다. **줄이면 경계가 무너진다** — 이 구성은 그대로 둔다.

---

## 2. society와의 관계 — 참조 제공자이지 에이전트가 아니다

society가 ethos·afo·mentor·terra와의 소통을 **A2A**로 확정했다. **a_guild는 그 넷에 포함되지 않는다.**

| 저장소 | society와의 연결 | 프로토콜 |
|---|---|---|
| ethos · afo · mentor | C3 **자문 에이전트** | A2A |
| terra | 이벤트 소비·환류 | A2A |
| **a_guild** | **프로필·성과물 참조** | **기존 REST** |
| slime | UI 계약 | CloudEvents / WebSocket |

a_guild는 자문하지 않는다. **길드 네트워크 채널(C4)에서 프로필을 참조하고, 파티 성과물을 `/v1/works`로 가리키는** 역할이다. society는 **이 데이터를 복제하지 않고 참조만 한다**(society I-2).

society가 확인한 a_guild 표면: `/v1/works`, `/v1/workspaces`, `/v1/cases`, `/v1/detections`, `/v1/licenses`, `/v1/monitoring/*`, `/v1/system/capabilities`.

> **2026-08-24 경계 확정·구현:** society Directory는 `name`·`orgRef`·`profileRef` 색인만 소유하고 프로필 본문은 a_guild에 남는다. society는 `profileRef`를 불투명 참조로 취급한다. a_guild는 새 회원 검색이나 신원 발급 표면을 만들지 않으며 OIDC 소비자로 유지한다. 이 계약은 `/v1/system/capabilities`의 `directoryProfileBoundary`로 공개한다.

---

## 3. 진입점 후보에서 빠졌다

앞선 검토는 a_guild를 society 계열의 **대표 앱(진입점)** 후보로 놓고 society와 비교했다. 근거는 a_guild가 조건을 갖춘 유일한 제품이라는 것이었다 — OIDC 검증 구현, Workspace 5역할 + RLS, Next.js 대시보드, 확정된 가격.

**환경 A로 분리되면서 이 비교가 성립하지 않는다.** 연동에 참여하지 않는 앱은 대표 앱이 될 수 없다. 그리고 그 조건들은 a_guild가 **단독으로** 갖춘 것이지 연합에 제공하는 것이 아니었다.

결과적으로 **"발급자를 앱 밖에 독립시키고 각 제품은 `(issuer, sub)` → `user_id` 매핑만 갖는다"**가 선택지가 아니라 유일한 길이 됐다.

### 3.1 a_guild에 좋은 소식이다

a_guild는 **OIDC 소비자**로 설계·구현됐다 — "인증 공급자 자체를 만들지 않고 외부 OIDC 공급자가 발급한 액세스 토큰을 검증". 발급자 독립 방침은 **이 설계를 그대로 쓴다.** a_guild를 IdP로 승격하는 논의는 사라졌고, 이는 앱이 IdP가 되면 장애가 결합되고 성격이 혼입된다는 이유로 기각된 것과 같은 논리다.

→ **지금 할 일은 없다.** 나중에 발급자가 서면 `iss`·`aud` 설정만 바뀐다.

> **2026-08-24 정정 (총괄 §54).** ~~Dex~~ → **`B5` = Identity Platform**으로 2026-08-20에 확정됐다.
> 발급자는 `https://securetoken.google.com/<project>`이고 **JWKS는 다른 호스트에 있다.**
>
> **a_guild는 그대로 통한다** — `apps/api/src/auth/oidc-authenticator.ts:42`가
> `createRemoteJWKSet(new URL(options.jwksUrl))`로 **JWKS URL을 따로 받으므로**
> 발급자와 호스트가 갈려도 문제가 없다. **`OIDC_ISSUER`·`OIDC_AUDIENCE`·`OIDC_JWKS_URL`
> 값 셋을 넣으면 끝난다** — 없으면 `:110-111`이 **이름을 대며 거절한다.**
>
> **이 저장소가 검증자 넷 중 배선이 가장 쉬운 쪽이다.** 디스커버리를 하지 않고
> JWKS URL을 직접 받기 때문에, 발급자의 디스커버리 문서 모양에 걸리지 않는다
> (ethos `oidc.provider.ts`가 `token_endpoint`를 요구해 걸릴 수 있는 것과 대조된다).

---

## 4. terra 집계 제공 — ~~T-M4, 미확정~~ **요구가 와 있다. 회신이 남았다** (2026-08-25 전달 확인)

terra가 `/v1/monitoring/runs/summary`·`/v1/monitoring/runs`를 집계 후보로 식별했다. 대상 지표는 **권리 자본** — 작품 등록 수, 무단 사용 사건 발생·해결 추이.

~~**합의된 적이 없다.**~~ ⚠️ **요구는 2026-08-05에 특정됐다** — [terra `open-questions.md`](https://github.com/hs9147/terra/blob/main/docs/open-questions.md) §2(커밋 `4258199`). 이 문서가 *"미확정"*으로 서 있는 동안 상대는 이미 답을 기다리고 있었다.

| 집계 키 | 내용 | 축 |
|---|---|---|
| `work.registered` | 그 달에 등록된 작품 건수 | 저장소 전체 |
| `infringement.detected` | 그 달에 탐지된 무단 사용 사건 건수 | 저장소 전체 |
| `infringement.resolved` | 그 달에 해결된 사건 건수 | 저장소 전체 |

주기는 **월 1회 · 월 단위 버킷**, 최소 집계는 **버킷 5 미만 비공개**, 전제는 **제출 ID·페이로드 해시를 제공 측이 생성**한다(*"협상 대상이 아니라 전제"*).

**terra가 남긴 질문이 하나 있다** — *"`runs/summary`가 이 세 값을 낼 수 있는가. 탐지 파이프라인의 **운영 지표**와 **사건 건수**가 같은 표면에 있는지 확인이 필요하다."*

> **총괄 실측으로는 «못 낸다»** — `/v1/monitoring/runs/summary`는 **workspace·work 단위 모니터링 실행 지표**이고 terra가 요구하는 **저장소 전체·월별 사건 건수**가 아니다. §1.2의 전제(제출 ID·페이로드 해시)도 없다. **새 표면이 필요하다.**
>
> **그러나 가부는 a_guild가 정한다.** 심사 기준(terra `P-1`·`P-3`)은 그대로 유효하고, **`P-3`에 따른 거절은 사유만으로 종결된다** — terra가 재요청하지 않는다. 회신 양식은 **가부·사유·시점** 셋뿐이고 **거절도 완료다.**

**결정 시점이 «T-M4 착수 전»인 것은 그대로다.** 바뀐 것은 *"합의된 적이 없다"*가 아니라 *"요구가 와 있고 회신이 안 갔다"*라는 사실이다.

---

## 5. 정리

| 항목 | 상태 |
|---|---|
| 1차 구현 계획의 작업 | **없음** |
| A2A | **해당 없음** — 자문 에이전트가 아니다 |
| 신원 | **변경 없음** — OIDC 소비자 설계가 그대로 맞다 |
| 환경 | A(단독). B의 사양에 영향을 주지 않는다 |
| 향후 입력이 필요한 것 | terra 집계 제공(§4) |

**a_guild는 자기 로드맵대로 진행하면 된다.** 생태계 결정이 a_guild의 진행을 막거나 바꾸지 않는다.
