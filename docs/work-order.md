# 업무지시서 — a_guild

> **발행:** chofam(총괄) · **기준일:** 2026-08-11
> **근거:** [총괄 업무지시 §6](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md) · [주관자 회신 답변서 §12·§17·§26](https://github.com/hs9147/chofam/blob/main/docs/blocking-decisions-answer.md) · [생태계 위치](ecosystem-position.md)

**첫 업무지시서다.** 종전에는 [생태계 위치](ecosystem-position.md)가 *"요구되는 작업 없음"*으로 그 역할을 했다. **이 라운드에서 a_guild가 처음으로 결정에 걸렸다.**

---

## 0. 이 라운드가 a_guild에 대해 정한 것

| # | 확정 | 성격 |
|---|---|---|
| **길드 = 회원 저장소 그 자체** | **a_guild가 곧 Artist Guild다.** society는 `Participant.orgRef`로 **참조만** 한다 | **새 실체를 만들지 않는다** |
| **파티는 society의 것** | *"party는 guild에서 형성"*은 **자리(진입점)**로 읽는다 — 창립 기획서 §83·§95가 근거다. **길드는 커뮤니티이지 파티가 아니다** | **a_guild에 파티가 없는 것이 올바른 분업이다** |
| **society만 사용자를 관리** | 발급은 독립 발급자, **관리는 society Directory**, **본문은 a_guild** | a_guild는 **OIDC 소비자 그대로**다 |
| **실화폐이되 금액만 기록** | *"결제 자체 처리는 포함하지 않는다"*(`licensing.md`) · *"확정 금액도 운영자 입력값"*(`monitoring-provider.md`) | **이미 참인 것의 확정.** 코드를 바꾸지 않는다 |

**→ 여기까지는 확인이고, 아래 둘이 실제 요구다.**

---

## 1. 착수 — `D-23` **심사자에게 낼 사실의 표면**

**ANS 심사자(ethos)가 신청자가 실제로 그 주체인지 확인할 수단이 없었다**(`D-23`). **a_guild가 그 답을 갖고 있다.**

### 낼 수 있는 것 — **서버가 보증하는 사실만**

| 근거 | 무엇을 증명하는가 |
|---|---|
| **`createdBySubject`** — *"인증된 OIDC subject, **변경 불가**"* | **같은 발급자 `sub`로 신원이 이어진다.** 발급자 독립 위에서 **새 신원 체계 없이** 성립한다 |
| **`createdAt`** — *"**서버 시계**로 기록한 **변경 불가** 등록 시각"* | 활동 시점의 진정성 |
| **`revisions`** — 추가 전용 이력 + `changedBySubject`(`031_work_provenance_revision_guard`) | 이력이 사후 조작되지 않았다 |
| 라이선스 수락 · **외부 전자서명 완료 증명**(`042`) | **거래 상대가 실재했다** |

### 내지 않는 것 — **사용자 주장**

**`authoredAt` · `firstPublishedAt` · `publicationUrls`.** a_guild가 **이 구분을 필드 수준에서 이미 하고 있다는 것이 값지다.**

**그리고 이 배제는 이미 확정된 규칙과 자동으로 맞는다** — [mentor `Q10`](https://github.com/hs9147/mentor/blob/main/docs/work-order-answer-3.md): **`ans-certification` 경로는 교차검증을 거치지 않은 수치를 거부한다.**

### 경계

**a_guild가 스스로 적은 문장이 그 선이다:** *"이 기록은 증거 패키지의 출처 자료이지만 **저작권 등록이나 권리 귀속의 법적 보증은 아니다**."*

> **a_guild는 사실을 내고 판단은 ethos가 한다** — 공통 규칙 `R7`(산출과 결정의 분리) 그대로다.

**완료 기준:** **심사자가 신청자의 활동 사실을 조회하고, 사용자 주장 필드가 그 응답에 포함되지 않는다.**

### 구현 회신 — 2026-08-24

**기술 구현 완료.** 신청자가 명시적으로 동의해 지정한 심사자만 OIDC `(issuer, subject)`와 별도 access token으로 동결된 서버 활동 사실을 조회한다. 응답은 신청자의 변경 불가 생성 주체·서버 등록 시각·신청자 추가 전용 리비전, 라이선스 수락과 외부 전자서명 완료 사실만 포함한다. `authoredAt`·`firstPublishedAt`·`publicationUrls`는 도메인 presenter에서 배제하고 PostgreSQL CHECK로도 저장을 거부한다. 작품·작업공간·증명 원본 ID와 다른 구성원 subject도 노출하지 않는다.

공개·철회 원장은 migration `072_subject_activity_disclosures`로 추가됐고 UPDATE·DELETE 및 다른 신청자의 철회를 데이터베이스에서 차단한다. API·도메인·새 PostgreSQL 통합 테스트가 완료 기준을 검증한다. 상세 계약은 [신청자 활동 사실 공개](subject-activity-disclosures.md)를 따른다.

---

## 2. 착수 — `G-2` **Directory ↔ 프로필 경계**

**미해결로 남아 있던 항목이고**([신원 창구 §4](https://github.com/hs9147/chofam/blob/main/docs/identity-front-door.md)) **이 라운드가 방향을 줬다.**

> **관리는 society, 본문은 a_guild, 심사자는 참조로만 본다**(`I-2`).

**정할 것: *"어디까지가 색인이고 어디부터가 본문인가."*** society `Participant`가 가진 것은 **이름 + `orgRef` + `profileRef` 두 참조뿐**이다 — **본문을 하나도 갖지 않는다.** 그 구조를 **길드 층에도 그대로** 적용한다.

**`G-6`은 소멸했다** — *"a_guild에 길드 회원 조회 표면이 없다"*를 총괄이 올렸다가 거뒀다. **society가 사용자를 관리하므로 *"이 길드의 회원"*은 society가 `orgRef`로 거르면 나온다.** **a_guild에 새 표면을 만들지 않는다.**

**`D-23`·`C5`(동의)·`G-2`가 한 라운드다** — 셋이 ***"a_guild의 사실을 누가 어떤 동의로 어디까지 보는가"*** 라는 같은 질문의 세 얼굴이다.

### 구현 회신 — 2026-08-24

**경계 구현 완료.** `GET /v1/system/capabilities`가 Directory 색인을 `name`·`orgRef`·`profileRef`, 프로필 본문 소유자를 `artist-guild`, 참조 방식을 `opaque-reference`로 선언한다. 새 society 회원 조회 표면이나 신원 발급 기능을 만들지 않았고 a_guild는 OIDC 소비자로 유지한다. 활동 사실은 신청자의 각 활성 작업공간에서 별도 RLS 트랜잭션으로 수집한 뒤 최소 동결 스냅샷으로만 심사자에게 제공하므로 심사자용 RLS 횡단 업무 조회가 생기지 않는다.

---

## 3. 결정 대기

| # | 항목 | 주체 |
|---|---|---|
| **`C5`** | **회원 데이터를 심사에 쓰기 위한 동의** — 신청 시점 동의 문안. **chofam 신청 절차 개정을 수반한다** | 주관자 + chofam + ethos |
| **`G-3`** | **환경 A 분리 재판정** — 사용자·파티가 guild 화면에 걸리면 *"a_guild는 환경 B의 대상이 아니다"*가 흔들린다. **다만 질문의 성격이 바뀌었다:** *"환경 A를 유지할 것인가"*가 아니라 ***"30일 40커밋 속도의 저장소를 환경 B로 끌어들이는 대가를 감당할 것인가"*** | 총괄 + a_guild. **`B-1` 뒤** |
| `G-4` | 여섯 메뉴 셸의 소관 — [신원 창구 §5③](https://github.com/hs9147/chofam/blob/main/docs/identity-front-door.md)의 *"지금 확정하지 않는다"*가 **유효하다** | slime `ADR-1`과 같은 자리 |

`C5`의 기술 수용점은 `consentAcknowledged: true`, 목적과 버전이 고정된 불변 공개 원장으로 구현했다. **그러나 실제 신청 화면의 법률 동의 문안 승인과 chofam 신청 절차 반영은 여전히 위 주체의 결정 대기다.** 승인 문안이 정해지면 consent version을 올려 배포한다.

---

## 4. 하지 않는 것 — 명시한다

| # | |
|---|---|
| **파티 도메인 도입** | **하지 않는다.** 길드는 커뮤니티이지 파티가 아니다 |
| **IdP 승격** | **하지 않는다.** *"a_guild를 IdP로 승격하는 논의는 사라졌다"*가 그대로다 — `identity-and-tenant-isolation.md` v1.1(2026-08-11)이 당일 자로 재확인했다 |
| **생태계에 인증 자격증명 제공** | **불가.** a_guild도 OIDC 소비자이고 발급자가 미설정이다. `B5`(Dex)는 주관자 항목이다 |
| **RLS를 가로지르는 업무 데이터 조회** | 만들지 않는다. 필요한 것은 **`subject` 차원의 사실**이지 워크스페이스 업무 데이터가 아니다 |

---

## 5. 그 밖 — 변경 없음

**1차 구현 계획에 a_guild 기능 작업은 여전히 없다.** A2A 대상이 아니고(자문하지 않는다), 신원은 OIDC 소비자 설계 그대로이며, terra 집계 제공(`D-5`)은 종전 대기 그대로다.

---

## 6. IR-6 업무지시 — 2026-08-18

### 6.1 **이 라운드 착수 없음** — 그것이 지시다

**`INFRA-3`에 남은 두 항목은 ethos `G-1`**(필드 키 복구 확인)**과 terra `G-2`**(`CS-5` 백업 절차)**이고, 둘 다 a_guild 몫이 아니다.**

**다른 저장소를 기다리게 하지 않으려고 명시한다** — 이 라운드에 a_guild에 걸리는 것은 없다.

> ⚠️ **총괄 지시서의 `G-2`는 terra 항목이다.** a_guild의 `G-2`(§2 Directory ↔ 프로필 경계)와 **번호만 같고 다른 물건이다.** 총괄도 접두를 붙여 적기로 했다 — **`terra G-2`**. **a_guild가 자기 `G-2`를 이 라운드 항목으로 오해하지 않도록 명시한다.**

### 6.2 이월 — 종전 그대로

| # | 무엇 | 상태 |
|---|---|---|
| **`D-23`** | 심사자에게 낼 사실의 표면 | **2026-08-24 기술 구현 완료** |
| **`G-2`**(a_guild) | Directory ↔ 프로필 경계 | **2026-08-24 기술 구현 완료** |

### 6.3 하지 않는 것 — 그대로 유지된다

§4의 넷은 이 라운드에도 그대로다. **`B5`(Dex 발급자 표면)에 관해 한 줄만 갱신한다.**

| | |
|---|---|
| **종전** | *"a_guild도 OIDC 소비자이고 발급자가 미설정이다. `B5`는 주관자 항목이다"* |
| **갱신** | **서명 백엔드는 이미 Cloud KMS로 섰다**(ethos가 첫 production 기동). **발급자 표면만 남았고, 세 저장소가 지금 KMS 토큰으로 왕복하고 있으므로 급하지 않다.** |

**결론은 바뀌지 않는다** — a_guild는 여전히 소비자이고, 생태계에 인증 자격증명을 제공하지 않는다.

### 6.4 게이트가 닫히면 a_guild에 무엇이 바뀌는가 — **아무것도 없다**

`INFRA-3`이 닫히면 해제되는 것은 원칙 ③(*"실사용자 데이터는 `INFRA-3` 뒤에"*)이다. **a_guild의 1차 구현 계획에는 기능 작업이 여전히 없으므로, 그 해제가 a_guild의 착수 조건을 바꾸지 않는다.** `D-5`(terra 집계 제공)도 종전 대기 그대로다.

---

## IR-10 업무지시 — guild가 사용자 경로에 들어왔다 (2026-08-20)

> **주관자 확정:** *"society 앱은 society, **guild**, mentor, afo, ethos, terra를 메뉴로 갖는다. 각 메뉴는 사용자 개인으로 접근하고, 파티는 society를 통해 mentor, afo, ethos, terra와 협업한다."*
> **정본:** [업무지시서 §44](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md)

### 상태가 바뀐다 — 한 줄이 더 이상 참이 아니다

[`ecosystem-position.md`](ecosystem-position.md)가 이렇게 적어 두었다.

> *"a_guild는 환경 A — 단독 개발·테스트. **결론부터: a_guild에 지금 요구되는 작업은 없다.**"*

**메뉴 하나가 되면서 그 문장이 참이 아니게 됐다.** 사용자가 보는 여섯 중 하나다.

### 다만 착수 시점은 그대로다

**`INFRA-12`(a_guild)는 사슬 끝이고, 막는 것은 이 결정이 아니라 하드웨어다.**

> [Mac mini 검토 §2](https://github.com/hs9147/chofam/blob/main/docs/mac-mini-operation-review.md) — *"a_guild는 들어가지 않는다. ClamAV 시그니처만 ~2GB이고 샌드박스 5종 + 앱 4종이 더 붙는다. **a_guild 프로덕션 착수가 곧 하드웨어 교체다.**"*

**그래서 이번 지시는 구현이 아니다.**

### 할 것 — 한 줄을 고치는 것뿐이다

| # | | 완료 기준 |
|---|---|---|
| **①** | **`ecosystem-position.md`의 *"요구되는 작업이 없다"*를 고친다** | **메뉴가 됐다는 사실**과 **착수는 `INFRA-12`(하드웨어)**라는 것이 함께 적혀 있다 |

**둘을 함께 적는 것이 요점이다.** *"없다"*만 지우면 다음에 읽는 사람이 지금 착수해야 하는 줄 알고, *"하드웨어 대기"*만 적으면 메뉴가 됐다는 사실이 사라진다.

### 함께 알아 둘 것 — guild는 개인 전용이다

**주관자가 협업 상대를 넷(mentor·afo·ethos·terra)으로 적었고 거기에 guild가 없다.**

| | |
|---|---|
| **개인 경로** | ✅ 메뉴로 접근한다. `apps/web`이 이미 있다 |
| **파티 경로** | ❌ **society가 guild를 부르지 않는다** |

**그 구분을 그대로 둔다.** 파티 협업이 필요해지면 그때 `gateway.ts`의 신원 표에 줄이 하나 는다 — **지금은 그 줄이 없는 것이 맞다.**

> **`AGENT_ENDPOINTS`·`ROUTES`에 guild가 없는 것은 결함이 아니다.** 부르지 않기로 한 것이다.

---

## IR-11 업무지시 — 발급자가 정해졌다. guild는 검증자다 (2026-08-20)

> **주관자 확정:** *"최적안 진행"* — `B5` = **Identity Platform** · `ADR-1` 축 가 = **안 A**
> **정본:** [업무지시서 §47](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md)

### 총괄이 먼저 정정한다 — 이 표에서 guild를 빠뜨렸었다

§47.2가 검증자를 세면서 **a_guild를 세지 않았다.** [§44.6](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md)에서 *"guild가 메뉴가 되면서 사용자 경로에 들어왔다"*고 적어 놓고, **검증자 목록을 만들 때 열지 않았다.** 고쳤다.

### 실측 — **guild는 된다.** 넷 중 둘만 깨진다

```
apps/api/src/auth/oidc-authenticator.ts:42   createRemoteJWKSet(new URL(options.jwksUrl))
                                       :89   const jwksUrl = environment.OIDC_JWKS_URL
```

| 저장소 | 어떻게 찾나 | |
|---|---|---|
| ethos | 디스커버리 → `jwks_uri` | ✅ |
| **a_guild** | **`OIDC_JWKS_URL` 설정 + `jose` `createRemoteJWKSet`** | 🟡 **된다** |
| society | `${issuer}/keys` — 경로를 지어냄 | ⛔ |
| afo | 정적 JWKS | ⛔ |

**`jose`의 `createRemoteJWKSet`이 키 회전·캐시·재조회를 처리한다.** afo가 걸린 *"정적 키가 조용히 낡는다"*가 guild에는 없다.

### 그래서 할 것 — **코드가 아니라 값 하나다**

| # | | 완료 기준 |
|---|---|---|
| **①** | **`OIDC_ISSUER`·`OIDC_AUDIENCE`·`OIDC_JWKS_URL` 셋을 Identity Platform 값으로 맞춘다** | 세 값이 배포 문서에 있고, **`OIDC_JWKS_URL`이 발급자 주소에서 유도되지 않는다는 사실**이 적혀 있다 |

> **③번째 값이 요점이다.** Identity Platform은 **발급자와 JWKS가 다른 호스트에 있다** — `${issuer}/keys` 같은 규칙으로 짐작하면 틀린다. **society가 정확히 그 가정으로 깨졌다.**
>
> **guild는 그 값을 설정으로 받으므로 코드를 고칠 것이 없다.** 다만 **값이 틀리면 조용히 전부 거절**되므로, **그 값이 어디서 오는지를 문서가 말해야 한다.**

### 착수 시점은 그대로다

**`INFRA-12`(a_guild)는 사슬 끝이고 막는 것은 하드웨어다** — [Mac mini 검토 §2](https://github.com/hs9147/chofam/blob/main/docs/mac-mini-operation-review.md)의 *"a_guild 프로덕션 착수가 곧 하드웨어 교체다."*

**①은 값을 적는 일이라 지금 할 수 있고, 기동은 `INFRA-12`다.** IR-10의 `ecosystem-position.md` 정정과 함께 처리하면 된다.

### IR-10·IR-11 갱신 — **둘 다 아직이다. 그리고 둘 다 문서 작업이다** (2026-08-20)

> **총괄이 열어서 확인했다.**

```
docs/ecosystem-position.md:3
  "결론부터: a_guild에 지금 요구되는 작업은 없다."   ← 아직 그대로다
```

**그 문장이 참이 아니게 된 지 하루 됐다**([§44](https://github.com/hs9147/chofam/blob/main/docs/work-orders.md) — guild가 메뉴 다섯 중 하나).

| # | | 상태 |
|---|---|---|
| **IR-10 ①** | `ecosystem-position.md`의 *"요구되는 작업이 없다"*를 고친다 | ⬜ |
| **IR-11 ①** | `OIDC_ISSUER`·`OIDC_AUDIENCE`·`OIDC_JWKS_URL` 셋을 Identity Platform 값으로 | ✅ **2026-08-25** — `.env.example`(없었다)과 `README.md`(발급자 주소에서 유도한 예시였다) 둘 다. **값은 디스커버리 실측이다** |

**둘 다 코드가 아니다.** 기동은 여전히 `INFRA-12`(하드웨어)이고, **이 둘은 그 앞에 적어 두는 일**이다.

### 왜 지금 적어야 하는가 — 다른 저장소가 이미 그 자리에서 깨졌다

**총괄이 검증자 넷을 실측한 결과가 나왔다.** guild는 **되는 쪽**이지만, **되는 이유가 문서에 없으면 다음 사람이 society와 같은 실수를 한다.**

| 저장소 | 무슨 일이 있었나 |
|---|---|
| **society** | **`${issuer}/keys`로 경로를 지어냈다.** 목업 발급자를 그 모양으로 세워 `INFRA-7`에서 통과했고, **진짜 발급자가 정해지자 깨졌다** — 고쳤다 |
| **afo** | **정적 JWKS.** 처음엔 통과하고 **키가 돌아간 뒤 조용히 전부 거절**될 자리였다 — 고쳤다 |
| **a_guild** | **`OIDC_JWKS_URL` 설정 + `jose`** — 회전을 `jose`가 처리한다. **깨지지 않는다** |

> **IR-11 ①의 요점이 그것이다.** *"값 셋을 적는다"*가 아니라 **"`OIDC_JWKS_URL`이 발급자 주소에서 유도되지 않는다는 사실을 적는다."** Identity Platform은 **발급자와 JWKS가 다른 호스트에 있다.**

### IR-10 ①은 두 문장이 함께 있어야 한다

**하나만 적으면 다음 사람이 틀리게 읽는다.**

| 적을 것 | 빠지면 |
|---|---|
| **guild가 메뉴 다섯 중 하나가 됐다** | *"여전히 요구되는 작업이 없다"*로 읽는다 |
| **착수는 `INFRA-12`(하드웨어)다** | **지금 착수해야 하는 줄 안다** |

**그리고 guild는 개인 전용이다** — 파티 협업 상대 넷(mentor·afo·ethos·terra)에 없다. `AGENT_ENDPOINTS`·`ROUTES`에 guild가 없는 것은 **결함이 아니라 부르지 않기로 한 것**이다.
