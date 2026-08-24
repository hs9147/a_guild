# Identity & Tenant Isolation 구현

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.5 |
| 기준일 | 2026-08-24 |
| 인증 | 관리형 OIDC 액세스 토큰 |
| 권한 | Workspace Membership 기반 RBAC |
| 데이터 격리 | 애플리케이션 권한 검사 + PostgreSQL RLS |

## 1. 구현 범위

이번 구현은 인증 공급자 자체를 만들지 않고 외부 OIDC 공급자가 발급한 액세스 토큰을 검증한다. API는 토큰의 `sub`를 내부 사용자 키로 사용하고, 요청한 작업공간의 Membership을 조회해 역할 권한을 결정한다.

구현된 항목:

- 원격 JWKS 기반 JWT 서명 검증
- `iss`, `aud`, 만료 시각과 `sub` 검증
- Workspace 생성과 생성자 Owner 멤버십의 원자 저장
- Membership 목록, IdP subject 직접 초대·역할 변경·삭제, 이메일 토큰 초대·HTTPS 공급자 전달/재시도 원장과 Owner 승인 Support 임시 읽기 접근
- MFA·OTP·WebAuthn `amr`와 `auth_time` 기반 5분 강화 인증 확인
- 강화 인증과 작업공간 ID 재입력을 요구하는 원자적 Owner 이전
- Owner, Admin, Editor, Viewer, Support 역할
- 모든 작품·Vault·탐지·사건 API의 읽기·쓰기 권한 검사
- PostgreSQL 업무 테이블의 RLS와 트랜잭션 로컬 작업공간 컨텍스트
- 인증·역할·RLS 자동 테스트

## 2. 요청 처리 흐름

```mermaid
sequenceDiagram
    actor Client as 클라이언트
    participant API as Fastify API
    participant OIDC as OIDC JWKS
    participant Membership as Workspace Service
    participant Repo as PostgreSQL Repository
    participant RLS as PostgreSQL RLS

    Client->>API: Bearer token + x-workspace-id
    API->>OIDC: 서명 키 선택과 토큰 검증
    OIDC-->>API: issuer, audience, subject, amr, auth_time
    API->>Membership: subject + workspace + permission
    Membership-->>API: 활성 역할 또는 403
    API->>Repo: 업무 요청
    Repo->>RLS: BEGIN + set_config(app.workspace_id)
    RLS-->>Repo: 해당 workspace 행만 허용
    Repo-->>API: 결과
    API-->>Client: 응답
```

`x-workspace-id`는 권한의 근거가 아니라 사용자가 선택한 작업공간의 식별자다. OIDC 모드에서는 서버가 반드시 해당 `sub`의 Membership과 역할을 확인한다.

## 3. OIDC 설정

API 운영 환경에는 다음 변수가 모두 필요하다.

| 변수 | 설명 |
| --- | --- |
| `OIDC_ISSUER` | 토큰 `iss`와 정확히 일치할 발급자 |
| `OIDC_AUDIENCE` | Artist Guild API audience |
| `OIDC_JWKS_URL` | 공급자의 공개 JWK Set URL |

예:

```bash
NODE_ENV=production \
DATABASE_URL=postgresql://runtime-user:password@db.example.internal/artist_guild \
OIDC_ISSUER=https://identity.example.com/ \
OIDC_AUDIENCE=artist-guild-api \
OIDC_JWKS_URL=https://identity.example.com/.well-known/jwks.json \
pnpm start:api
```

토큰 검증은 RS256과 ES256을 허용한다. 이메일은 권한 키가 아니지만, 이메일 초대 수락 시에는 초대 대상 주소와 일치하는 검증된 `email` claim이 반드시 필요하다. `NODE_ENV=production`에서 OIDC 설정이 없거나 일부만 설정되면 API는 시작하지 않는다.

Owner 이전과 멤버 삭제는 `amr`에 `mfa`, `otp`, `webauthn`, `hwk`, `swk` 중 하나가 있고 `auth_time`이 서버 시각 기준 최근 5분인 토큰만 허용한다. `GET /v1/auth/session`은 현재 인증 방법과 강화 인증 만료 시각을 반환한다. 강화 인증 claim이 없거나 오래되면 `403 step_up_authentication_required`이며 client는 OIDC 공급자의 재인증 절차를 수행해야 한다.

## 4. 개발 모드

OIDC 변수가 전혀 없고 운영 환경이 아니면 기존 로컬 흐름을 위한 개발 모드로 실행한다.

- 업무 API는 계속 `x-workspace-id`가 필요하다.
- Membership 검사는 생략하고 개발 주체를 Owner와 동등하게 취급한다.
- `x-development-subject`가 없으면 `development-user`를 사용한다.
- 이메일 초대 수락 테스트는 `x-development-email`로 OIDC `email` claim을 대신한다.
- 강화 인증 테스트는 `x-development-authentication-methods: pwd,mfa`와 `x-development-authenticated-at`을 사용한다.
- Workspace API로 생성한 데이터는 선택한 저장소에 보존된다.

개발 모드는 로컬 실행과 테스트 전용이다. 인터넷에 노출되는 환경에서는 사용하면 안 된다.

## 5. 역할 권한

| 역할 | 읽기 | 업무 쓰기 | 청구 대조 | 멤버 관리 | 제한 |
| --- | ---: | ---: | ---: | ---: | --- |
| Owner | 가능 | 가능 | 가능 | 가능 | 일반 역할 변경·삭제 불가, 전용 강화 인증 이전만 허용 |
| Admin | 가능 | 가능 | 가능 | 가능 | Owner 지정·변경 불가 |
| Editor | 가능 | 가능 | 불가 | 불가 | 멤버·청구 관리 불가 |
| Viewer | 가능 | 불가 | 불가 | 불가 | 조회 전용 |
| Support | 가능 | 불가 | 불가 | 불가 | 현재 제한적 조회 역할 |

현재 `manage_audit`, `manage_billing`, `manage_members`, `read`, `write` 권한으로 업무를 분리한다. Admin은 다른 Admin을 삭제할 수 없고 Owner만 가능하다. Owner는 삭제할 수 없으며 기존 비-Owner 멤버에게 소유권을 이전하면 이전 Owner는 Admin으로 원자 전환된다.

## 6. Workspace API

| 메서드 | 경로 | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/v1/workspaces` | 인증 사용자 | 자신의 Membership이 있는 작업공간 |
| `POST` | `/v1/workspaces` | 인증 사용자 | 작업공간 생성과 Owner 등록 |
| `GET` | `/v1/workspaces/{workspaceId}/memberships` | Owner, Admin | 멤버 목록 |
| `PUT` | `/v1/workspaces/{workspaceId}/memberships/{subject}` | Owner, Admin | 멤버 역할 추가·변경 |
| `POST` | `/v1/workspaces/{workspaceId}/membership-invitations` | Owner, Admin | 기존 IdP subject를 비-Owner 역할로 직접 초대·등록 |
| `GET` | `/v1/workspaces/{workspaceId}/email-invitations` | Owner, Admin | 이메일 토큰 초대 원장 목록; 토큰 원문은 반환하지 않음 |
| `POST` | `/v1/workspaces/{workspaceId}/email-invitations` | Owner, Admin | 비-Owner 역할 이메일 초대와 일회성 토큰 발급; Admin 초대는 Owner만 가능 |
| `GET` | `/v1/workspaces/{workspaceId}/email-invitations/{invitationId}/deliveries` | Owner, Admin | 공급자 전달 시도·실패·성공 불변 원장 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/email-invitations/{invitationId}/deliveries` | Owner, Admin + 원 토큰 | 실패 또는 미완료 시도의 멱등 재개·새 시도 |
| `POST` | `/v1/workspaces/{workspaceId}/email-invitations/{invitationId}/accept` | 인증 사용자 + 일치 이메일 | 토큰·만료·OIDC 이메일을 검증해 멤버십과 수락 원장을 원자 저장 |
| `DELETE` | `/v1/workspaces/{workspaceId}/email-invitations/{invitationId}` | Owner, Admin + 강화 인증 | 대기 초대를 취소; 만료 시 `expired` 상태로 기록 |
| `GET` | `/v1/workspaces/{workspaceId}/support-access-grants` | Owner | Support 임시 접근 승인·철회·만료 원장 목록 |
| `POST` | `/v1/workspaces/{workspaceId}/support-access-grants` | Owner + 강화 인증 | Support 주체·사유·1분~24시간 만료를 가진 읽기 전용 접근 승인 |
| `DELETE` | `/v1/workspaces/{workspaceId}/support-access-grants/{grantId}` | Owner + 강화 인증 | 활성 Support 접근을 즉시 철회 |
| `GET` | `/v1/workspaces/{workspaceId}/retention-policies` | Owner | 추가 전용 보존 정책 승인 이력 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/retention-policies` | Owner + 강화 인증 | 작업공간 ID 확인·변경 사유·사유별 보존일을 새 정책 revision으로 승인 |
| `DELETE` | `/v1/workspaces/{workspaceId}/memberships/{subject}` | Owner, Admin + 강화 인증 | 비-Owner 멤버 삭제; Admin 대상은 Owner만 가능 |
| `POST` | `/v1/workspaces/{workspaceId}/owner-transfer` | Owner + 강화 인증 | 기존 멤버에게 Owner 이전, workspace ID 확인 문자열 필요 |
| `GET` | `/v1/auth/session` | 인증 사용자 | `amr`·`auth_time`과 5분 강화 인증 유효 시각 조회 |

업무 API는 별도로 `x-workspace-id`를 받고 다음 권한을 요구한다.

- `GET /v1/works`, `GET /v1/works/{workId}/files`, `GET /v1/detections`, `GET /v1/cases`: `read`
- 작품·Vault 업로드·탐지·사건의 생성·상태·판정 변경: `write`
- 공급자 호출 청구 대조·정정, export import와 자동 fetch 설정·실행 이력: `manage_billing`

인증 실패는 `401 authentication_required`와 `WWW-Authenticate: Bearer`를 반환한다. 멤버십 부재와 역할 부족은 모두 `403 permission_denied`로 응답해 작업공간 존재 여부를 노출하지 않는다.

이메일 초대 토큰은 32바이트 URL-safe 난수이며 API 생성 응답에서 한 번만 `Cache-Control: no-store`와 함께 반환한다. DB에는 SHA-256 해시만 저장한다. 기본 유효기간은 7일(최소 1분, 정책 상한 30일)이며, 수락 시 일치 이메일·토큰·미만료 상태를 확인한다. 수락과 멤버십 생성, `workspace.invitation.accepted` Outbox 이벤트는 한 트랜잭션이다.

전달 공급자를 구성하면 생성 직후 수락 URL을 HTTPS JSON 공급자에 보낸다. token·URL은 DB와 Outbox에 저장하지 않고 공급자 요청에만 포함한다. 각 시도는 `sending → sent|failed` 불변 원장과 서로 다른 시도 번호를 가지며 공급자에는 delivery ID를 `Idempotency-Key`로 전달한다. 공급자 성공 뒤 DB 완료만 실패해 `sending`이 남은 경우 재시도는 같은 delivery ID를 재사용한다. 명시적 공급자 실패 뒤에는 새 시도를 만든다. 관리자는 원래 access token을 다시 제출해야 하므로 서버가 재시도용 평문 token을 보관하지 않는다.

운영 설정은 공급자 ID·HTTPS URL·HTTPS 수락 기준 URL과 인증 token 또는 runtime secret 참조를 요구한다. `WORKSPACE_INVITATION_EMAIL_PROVIDER_*`, `WORKSPACE_INVITATION_ACCEPTANCE_BASE_URL`, 선택적 secret cache/Secrets Manager endpoint를 사용한다.

Support 접근은 영구 멤버십을 만들지 않는다. Owner가 최근 MFA·OTP·WebAuthn 인증으로 사유와 만료를 명시한 grant를 생성하며, grant 대상 OIDC `sub`는 활성·미만료 기간에 한해 모든 작업공간 `read` 경로만 이용할 수 있다. 쓰기·청구·멤버 관리·원장 열람에는 grant를 사용할 수 없고, Owner의 철회 즉시 읽기도 차단된다. 승인과 철회는 각각 subject 해시만 담은 Outbox 이벤트로 남으며 PostgreSQL의 RLS·불변 전이 guard로 보존된다.

## 7. PostgreSQL RLS

RLS 적용 테이블:

- `works`
- `vault_files`
- `detections`
- `rights_cases`
- `case_timeline_events`
- `monitoring_runs`
- `monitoring_provider_calls`
- `monitoring_provider_billing_records`
- `monitoring_allowlist_entries`

각 저장소 작업은 하나의 트랜잭션 안에서 다음 설정을 먼저 수행한다.

```sql
SELECT set_config('app.workspace_id', $1, true);
```

세 번째 인자 `true`는 설정을 현재 트랜잭션으로 제한한다. 커넥션 풀의 다음 요청으로 작업공간 컨텍스트가 누출되지 않는다. 정책은 `USING`과 `WITH CHECK`에서 행의 `workspace_id`가 이 설정과 같은지 검사하며, 테이블 소유자에게도 적용되도록 `FORCE ROW LEVEL SECURITY`를 사용한다.

PostgreSQL superuser와 `BYPASSRLS` 역할은 RLS를 우회한다. 따라서 운영 API의 `DATABASE_URL`은 다음 조건을 만족하는 별도 런타임 역할이어야 한다.

- superuser와 `BYPASSRLS`가 아님
- 스키마 소유자 또는 배포 마이그레이션 계정과 분리
- 필요한 테이블의 DML 권한만 보유
- `app.workspace_id`를 임의 SQL로 설정할 수 있는 일반 SQL 실행 API를 외부에 제공하지 않음

운영 API는 기본적으로 시작 시 마이그레이션을 실행하지 않는다. 배포 단계에서 권한이 분리된 계정으로 `pnpm db:migrate`를 실행한다. 운영에서 자동 마이그레이션이 꼭 필요할 때만 `RUN_DATABASE_MIGRATIONS=true`를 명시한다.

로컬 Docker의 기본 계정은 초기 데이터베이스를 만든 superuser다. 통합 테스트는 비-superuser 테스트 역할로 전환한 후 한 작업공간에서 다른 작업공간의 조회와 변경이 차단되는지 검증한다.

## 8. 검증 범위

- 정상 OIDC 서명, issuer, audience와 subject
- 잘못된 audience 토큰 거부
- Bearer 누락 시 401
- Viewer 조회 허용과 쓰기 차단
- 멤버가 아닌 주체의 조회 차단
- Admin의 Owner 역할 지정·변경 차단
- MFA 없는 고위험 멤버 작업 차단과 최근 인증 허용
- Owner 이전의 기존 Owner→Admin·새 Owner→Owner 원자 전이
- Owner 직접 삭제 차단과 비-Owner 멤버 삭제
- 이메일 초대 원문 비저장, 만료·취소·한 번 수락 및 일치 OIDC 이메일 검증
- 이메일 초대 수락·멤버십·Outbox의 PostgreSQL 원자성 및 불변 전이
- Owner 승인 Support 임시 읽기 접근의 만료·즉시 철회와 쓰기 차단
- Workspace와 Membership PostgreSQL round trip
- 업무·Vault RLS를 통한 교차 작업공간 조회·수정 차단

## 9. 남은 보안 과제

1. 공급자별 scope·`azp`와 ACR assurance level 매핑
2. 권한 변경과 고위험 작업 전용 불변 감사 원장
3. 강화 인증 최대 수명·clock skew의 tenant 정책화

## 10. 참고

- [jose 프로젝트](https://github.com/panva/jose)
- [PostgreSQL Row Security Policies](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)
- [PostgreSQL CREATE POLICY](https://www.postgresql.org/docs/17/sql-createpolicy.html)
- [시스템 아키텍처](./system-architecture.md)
- [데이터베이스 스키마](./database-schema.md)
- [Vault 업로드·무결성](./vault-upload.md)
