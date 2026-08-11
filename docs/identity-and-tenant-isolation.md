# Identity & Tenant Isolation 구현

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.1 |
| 기준일 | 2026-08-11 |
| 인증 | 관리형 OIDC 액세스 토큰 |
| 권한 | Workspace Membership 기반 RBAC |
| 데이터 격리 | 애플리케이션 권한 검사 + PostgreSQL RLS |

## 1. 구현 범위

이번 구현은 인증 공급자 자체를 만들지 않고 외부 OIDC 공급자가 발급한 액세스 토큰을 검증한다. API는 토큰의 `sub`를 내부 사용자 키로 사용하고, 요청한 작업공간의 Membership을 조회해 역할 권한을 결정한다.

구현된 항목:

- 원격 JWKS 기반 JWT 서명 검증
- `iss`, `aud`, 만료 시각과 `sub` 검증
- Workspace 생성과 생성자 Owner 멤버십의 원자 저장
- Membership 목록과 역할 추가·변경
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
    OIDC-->>API: issuer, audience, subject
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

토큰 검증은 RS256과 ES256을 허용한다. 이메일은 응답 주체의 부가 정보로만 취급하며 권한 키로 사용하지 않는다. `NODE_ENV=production`에서 OIDC 설정이 없거나 일부만 설정되면 API는 시작하지 않는다.

## 4. 개발 모드

OIDC 변수가 전혀 없고 운영 환경이 아니면 기존 로컬 흐름을 위한 개발 모드로 실행한다.

- 업무 API는 계속 `x-workspace-id`가 필요하다.
- Membership 검사는 생략하고 개발 주체를 Owner와 동등하게 취급한다.
- `x-development-subject`가 없으면 `development-user`를 사용한다.
- Workspace API로 생성한 데이터는 선택한 저장소에 보존된다.

개발 모드는 로컬 실행과 테스트 전용이다. 인터넷에 노출되는 환경에서는 사용하면 안 된다.

## 5. 역할 권한

| 역할 | 읽기 | 업무 쓰기 | 청구 대조 | 멤버 관리 | 제한 |
| --- | ---: | ---: | ---: | ---: | --- |
| Owner | 가능 | 가능 | 가능 | 가능 | Owner 역할 제거는 현재 차단 |
| Admin | 가능 | 가능 | 가능 | 가능 | Owner 지정·변경 불가 |
| Editor | 가능 | 가능 | 불가 | 불가 | 멤버·청구 관리 불가 |
| Viewer | 가능 | 불가 | 불가 | 불가 | 조회 전용 |
| Support | 가능 | 불가 | 불가 | 불가 | 현재 제한적 조회 역할 |

현재 `manage_billing`, `manage_members`, `read`, `write` 네 권한으로 업무를 분리한다. Owner 이전, 멤버 삭제, 초대 만료와 지원 접근 승인은 후속 구현 범위다.

## 6. Workspace API

| 메서드 | 경로 | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/v1/workspaces` | 인증 사용자 | 자신의 Membership이 있는 작업공간 |
| `POST` | `/v1/workspaces` | 인증 사용자 | 작업공간 생성과 Owner 등록 |
| `GET` | `/v1/workspaces/{workspaceId}/memberships` | Owner, Admin | 멤버 목록 |
| `PUT` | `/v1/workspaces/{workspaceId}/memberships/{subject}` | Owner, Admin | 멤버 역할 추가·변경 |

업무 API는 별도로 `x-workspace-id`를 받고 다음 권한을 요구한다.

- `GET /v1/works`, `GET /v1/works/{workId}/files`, `GET /v1/detections`, `GET /v1/cases`: `read`
- 작품·Vault 업로드·탐지·사건의 생성·상태·판정 변경: `write`
- 공급자 호출 청구 대조·정정, export import와 자동 fetch 설정·실행 이력: `manage_billing`

인증 실패는 `401 authentication_required`와 `WWW-Authenticate: Bearer`를 반환한다. 멤버십 부재와 역할 부족은 모두 `403 permission_denied`로 응답해 작업공간 존재 여부를 노출하지 않는다.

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
- Workspace와 Membership PostgreSQL round trip
- 업무·Vault RLS를 통한 교차 작업공간 조회·수정 차단

## 9. 남은 보안 과제

1. 공급자별 scope·`azp`·강화 인증 claim 정책
2. 초대 토큰, 만료, 수락과 멤버 삭제
3. 안전한 Owner 이전과 마지막 Owner 보장
4. Support 접근 승인·만료·감사
5. 권한 변경과 고위험 작업 감사 로그
6. 데이터베이스 런타임 역할 자동 프로비저닝
7. 백업·복구 후 RLS와 권한 회귀 테스트

## 10. 참고

- [jose 프로젝트](https://github.com/panva/jose)
- [PostgreSQL Row Security Policies](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)
- [PostgreSQL CREATE POLICY](https://www.postgresql.org/docs/17/sql-createpolicy.html)
- [시스템 아키텍처](./system-architecture.md)
- [데이터베이스 스키마](./database-schema.md)
- [Vault 업로드·무결성](./vault-upload.md)
