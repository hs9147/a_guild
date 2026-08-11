# 라이선스 구매자 제한 수락 세션

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-08 |
| 구현 상태 | 발급본 고정·제한 토큰·클릭랩 증적·원자 상태 전이 완료 |

## 1. 범위와 법적 경계

구매자는 작업공간 회원 계정 없이 발급자가 전달한 제한 URL과 bearer 토큰으로 정확한 `issued` 라이선스를 열람하고 수락할 수 있다. 이 흐름은 수락 상태와 기술적 동의 증적을 남기는 버전 고정 클릭랩이다.

현재 클릭랩 구현은 신원 확인, 인증서 기반 서명, 서명 이미지, 공인전자서명 또는 관할 법률상 특정 등급의 전자서명을 제공하지 않는다. 법적 요건이 더 높은 계약을 위한 외부 공급자 봉투·서명자·완료 증명 불변 원장은 별도 구현되어 있으며, 실제 효력과 공급자 인증 수준은 계약·관할별 검토가 필요하다.

## 2. 보안 모델

- 세션은 `issued` 상태이며 구매자 이메일이 있는 정확한 라이선스 리비전에만 생성한다.
- 기본 유효 시간은 72시간이고 발급자는 5분~7일 범위에서 지정할 수 있다.
- 같은 라이선스 리비전에는 유효한 `pending` 세션을 하나만 둔다.
- 토큰은 세션 상태와 무관하게 `expiresAt`까지만 유효하고 발급자가 취소하면 즉시 폐기된다. 만료·취소 링크는 계약 스냅샷을 반환하지 않는다.
- 접근 토큰은 CSPRNG 32바이트를 base64url로 발급한다. 원문은 생성 응답에서 한 번만 반환하며 데이터베이스에는 SHA-256만 저장한다.
- 공개 API는 Workspace OIDC 세션 대신 `Authorization: Bearer {accessToken}`을 검증한다. 경로의 작업공간·세션 ID만으로는 열람할 수 없다.
- 토큰 없음, 잘못된 토큰과 다른 작업공간 조합은 동일한 `403` 경계로 처리한다.
- 세션 응답에는 원문 토큰과 저장 토큰 해시를 포함하지 않으며 모든 관련 HTTP 응답은 `Cache-Control: private, no-store`를 사용한다. 구매자 공개 응답은 내부 OIDC 주체와 수락 IP·User-Agent도 제거한다.

토큰은 URL query나 path에 포함하지 않는다. 발급자가 `publicPath`와 `accessToken`을 HTTPS 비밀 채널로 함께 전달해야 하며 애플리케이션·프록시 로그에도 Authorization 헤더를 남기지 않아야 한다.

## 3. 고정 스냅샷과 증적

세션 생성 시 조회한 라이선스에서 내부 OIDC 수행 주체를 제거한 구매자용 발급본 전체를 `license_snapshot`에 복제하고 키의 이진 사전순 canonical JSON SHA-256을 함께 저장한다. 스냅샷의 라이선스 ID, 작업공간, 리비전, 구매자 이메일과 `issued` 상태는 데이터베이스 CHECK로도 검증한다.

구매자는 다음 값에 명시적으로 동의한다.

> 본인은 표시된 라이선스 조건과 이용 기간을 확인했으며 해당 조건에 동의하고 라이선스를 수락합니다.

동의 버전은 `artist-guild-license-clickwrap-v1`이다. 버전과 정확한 문구 원문을 세션에 함께 불변 저장해 이후 배포에서도 과거 화면을 재현한다. 수락 증적 SHA-256은 다음 canonical 값에 결합된다.

- 작업공간·세션·라이선스 ID와 라이선스 리비전
- 라이선스 스냅샷 SHA-256
- 동의 버전, 저장 문구의 SHA-256과 `clickwrap` 방식
- 정규화된 구매자 이메일과 수락자 이름
- 정확한 수락 시각, 요청 IP, User-Agent

요청 이메일은 발급본 구매자 이메일과 일치해야 한다. 성공 시 세션 `pending → accepted`와 라이선스 `issued → accepted`, 두 Outbox 이벤트를 한 PostgreSQL 트랜잭션으로 저장한다. 동시·재시도 요청은 먼저 완료된 동일 결과를 반환하고 증적을 덮어쓰지 않는다.

IP와 User-Agent는 부정 방지와 계약 증적을 위한 개인정보다. 작업공간 발급자 권한으로만 조회하고 구매자 공개 응답에서는 제외한다. 라이선스가 보존되면 세션도 함께 보존되고 정책상 라이선스가 삭제되면 복합 외래 키 cascade로 함께 삭제된다.

## 4. 상태

| 상태 | 의미 |
| --- | --- |
| `pending` | 토큰이 유효하고 아직 수락·취소되지 않음 |
| `accepted` | 구매자 클릭랩 증적과 라이선스 수락을 원자 저장함 |
| `cancelled` | 발급자가 대기 세션을 취소함 |
| `expired` | 만료 시각에 도달했거나 만료 뒤 발급자가 정리함. 발급자 이력에서만 확인 가능 |

터미널 상태는 변경할 수 없다. PostgreSQL trigger가 세션 식별자·토큰 해시·발급 스냅샷·동의 버전·만료 시각 변경과 터미널 행 UPDATE를 차단한다.

## 5. API

발급자 API는 작업공간 `read` 또는 `write` 권한을 사용한다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/v1/licenses/{licenseId}/acceptance-sessions` | 세션 이력 조회, 토큰 비노출 |
| `POST` | `/v1/licenses/{licenseId}/acceptance-sessions` | 제한 세션과 1회 표시 토큰 생성 |
| `POST` | `/v1/license-acceptance-sessions/{sessionId}/cancel` | 대기 세션 취소 또는 만료 확정 |

구매자 API는 Workspace 회원 인증 대신 제한 토큰을 사용한다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}` | 고정 발급본·동의 문구 조회 |
| `POST` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}/accept` | `consent: true`, 구매자 이메일·이름으로 수락 |

발급 응답의 `publicPath`에는 토큰이 없다. 수락 뒤 반환되는 `licenseSnapshot`도 최초 `issued` 스냅샷을 유지하므로 나중의 상태 변경과 구분된다.

## 6. 영속화와 이벤트

`license_acceptance_sessions`는 토큰 해시, 발급본 JSONB·해시, 동의 버전·정확한 문구, 만료·상태, 수락 증적·시각·서명자·IP·User-Agent를 보존한다. 라이선스와 `(workspace_id, license_id)` 복합 외래 키로 연결하고 `ENABLE/FORCE ROW LEVEL SECURITY`를 적용한다.

| 이벤트 | 의미 |
| --- | --- |
| `license.acceptance.session.created` | 발급본에 대한 제한 세션 생성 |
| `license.acceptance.session.cancelled` | 유효한 대기 세션 취소 |
| `license.acceptance.session.expired` | 만료된 대기 세션 상태 확정 |
| `license.acceptance.completed` | 클릭랩 증적과 라이선스 수락 완료 |

이벤트에는 접근 토큰, 구매자 이메일·이름, IP, User-Agent를 넣지 않는다. 완료 이벤트는 세션 ID, 리비전, 방식과 증적 해시만 전달한다.

## 7. 검증 범위

- 발급본·구매자·만료·해시 도메인 불변조건
- CSPRNG 토큰의 상호 비검증과 timing-safe 해시 비교
- 무토큰·오토큰 거부, 이메일 불일치, 명시적 동의 검증
- 생성 응답 외 토큰·토큰 해시 비노출과 no-store 헤더
- 동시 수락의 단일 상태·단일 이벤트 기록과 멱등 응답
- 신규·누적 PostgreSQL 마이그레이션, RLS 교차 작업공간 차단
- 터미널 증적 직접 SQL 변경 차단

## 8. 다음 확장

1. 이메일 또는 메시지 전달 공급자와 초대 전달·재발급 감사
2. 공급자 인증서·감사 PDF WORM 보존과 HMAC 키 회전
3. 계약·증적 보존 기간 만료와 개인정보 파기 실행 증명

외부 공급자 흐름: [외부 전자서명 봉투와 완료 증명](./license-signatures.md)
