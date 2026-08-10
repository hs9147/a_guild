# 협업 프로토콜 — a_guild

> **정본은 chofam [`docs/coordination-protocol.md`](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md)다.** 이 문서는 **복사본이 아니다** — 규칙을 여기 옮겨 적으면 두 곳이 어긋나고, 이 생태계가 반복해서 확인한 것이 바로 그것이다.
> **여기 적는 것은 a_guild에 걸리는 것과 지금 상태다.**
> **기준일:** 2026-08-11 · **소관:** chofam(총괄)

---

## 1. 규칙은 정본에 있다

| 절 | 무엇 |
|---|---|
| [§1](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md) | 문서 종류와 **이름 규칙** — 파일명에 자기 저장소 이름을 접두로 붙이지 않는다 |
| [§2](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md) | 질의서 — **수신처·막는 것·기본 가정**을 적고 **회신을 기다리며 멈추지 않는다** |
| [§3](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md) | 회신 — 즉답과 이관을 가른다. **소관이 정본이다.** 자기 오류는 자기가 적는다 |
| [§4](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md) | 작업지시 — 완료 기준은 **검증 가능한 관측**. "할 일 없음"도 지시다 |
| [§5](https://github.com/hs9147/chofam/blob/main/docs/coordination-protocol.md) | 번호와 이력 — **질의서·답변서는 반영 뒤에도 지우지 않는다** |

**위 표는 목차이지 정본이 아니다.** 조항이 필요하면 링크를 따라간다.

---

## 2. a_guild 문서 이름 대조

| 종류 | 규칙 이름 | 이 저장소 | |
|---|---|---|---|
| 업무지시서 | `work-order.md` | **없음** | — |
| 구현 지시서 | `implementation-order.md` | **없음** | — |
| 진행 가능 목록 | `feasible-scope.md` | **없음** | **확인 필요** |
| 생태계 내 위치 | `ecosystem-position.md` | 있음 | ✓ |

**주제 문서(설계·검토·제안)는 규칙 밖이다** — 역사적 접두를 소급 개명하지 않는다. **개명 비용(끊어지는 링크)이 이름 통일의 이득을 넘는 곳에서 멈춘다**(정본 §1).

---

## 3. 지금 어긋나거나 비어 있는 것

**`feasible-scope.md`가 없다.** 같은 처지인 paas는 갖고 있다.

**위반은 아니다** — 정본 §1의 표는 문서 종류와 이름을 정하지 지금 무엇을 갖춰야 하는지를 정하지 않는다. 다만 **paas와 갈린 상태**이므로 적어 둔다.

**기본 가정 — 만들지 않는다.** `ecosystem-position.md`가 이미 *"a_guild에 지금 요구되는 작업은 없다"*를 말하므로 착수 가능/불가를 가를 것이 없다. **되돌리기가 싼 쪽이다.**

그 밖에 어긋난 것은 없다 — 나머지는 전부 주제 문서다.
