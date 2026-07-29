# PostgreSQL 영속화 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-07-28 |
| 대상 | Workspace, Membership, 작품, Vault, 탐지, 사건, Outbox, Inbox, RLS |
| 드라이버 | node-postgres |
| 로컬 버전 | PostgreSQL 17 |

컬럼·관계·제약조건의 전체 데이터 사전은 [데이터베이스 스키마](./database-schema.md)를 참고한다.

## 구성

API는 `DATABASE_URL` 유무에 따라 저장소를 선택한다.

- 설정됨: PostgreSQL 마이그레이션 실행 후 PostgreSQL 저장소 사용
- 설정되지 않음: 개발·테스트용 인메모리 저장소 사용

도메인 서비스는 저장소 포트에만 의존하므로 두 모드에서 동일한 업무 규칙을 실행한다.

```mermaid
flowchart LR
    API["Fastify API"]
    Context["App Context"]
    Domain["Domain Services"]
    Ports["Repository Ports"]
    Memory["In-memory Adapters"]
    Postgres["PostgreSQL Adapters"]
    Outbox["Outbox Worker"]

    API --> Context
    Context --> Domain
    Domain --> Ports
    Ports --> Memory
    Ports --> Postgres
    Postgres --> Outbox
```

## 데이터 무결성

- 작품, 탐지, 사건 조회는 항상 `workspace_id`를 조건으로 사용한다.
- Workspace와 최초 Owner Membership은 하나의 트랜잭션으로 저장한다.
- Membership은 `(workspace_id, subject)`로 역할을 하나만 유지한다.
- 탐지는 `workspace_id + dedupe_key` 유일성 제약으로 중복 저장을 방지한다.
- 사건은 `workspace_id + detection_id` 유일성 제약으로 중복 전환을 방지한다.
- 작품·탐지·사건 연결은 작업공간 식별자를 포함한 복합 외래 키로 보호한다.
- 사건 타임라인은 별도 테이블에 추가하고 사건별 순번을 유일하게 유지한다.
- 업무 레코드와 Outbox 이벤트는 같은 데이터베이스 트랜잭션으로 저장한다.
- 소비자별 이벤트 receipt는 완료된 중복 메시지의 handler 재실행을 막는다.
- 작품·탐지·사건 삭제는 기본적으로 제한하고, 사건 타임라인만 사건 삭제에 종속한다.
- 업무 저장소는 트랜잭션마다 `app.workspace_id`를 설정하고 PostgreSQL RLS를 통과해야 한다.
- Vault 파일 상태와 격리·악성 검사 결과 이벤트는 한 트랜잭션으로 저장한다.
- Vault source 승격·파생본 메타데이터와 `available` 이벤트를 원자 저장하고, 기록 뒤 trigger로 무결성 필드 변경을 차단한다.

## 마이그레이션

마이그레이션 실행기는 다음 안전장치를 사용한다.

- `schema_migrations` 테이블로 적용 이력 관리
- PostgreSQL advisory transaction lock으로 동시 실행 직렬화
- 미적용 마이그레이션 실행 배치의 단일 트랜잭션
- 이미 적용된 마이그레이션 건너뛰기

현재 마이그레이션:

1. `001_core_rights_workflow`: 작품·탐지·사건·타임라인 스키마
2. `002_case_timeline_sequence`: 사건 타임라인의 결정적 순서 보장
3. `003_transactional_outbox`: 이벤트 저장, claim, 발행·재시도 상태
4. `004_event_inbox`: 소비자 멱등 receipt와 처리 claim 상태
5. `005_identity_workspace`: Workspace·Membership과 역할 제약
6. `006_workspace_rls`: 업무 테이블 작업공간 RLS
7. `007_vault_files`: 파일 버전·무결성과 Outbox aggregate 확장
8. `008_vault_files_rls`: Vault 파일 작업공간 RLS
9. `009_vault_file_signatures`: 판별 MIME과 시그니처 실패 코드
10. `010_vault_malware_scan`: 악성 검사 메타데이터, `verified` 상태와 제약
11. `011_vault_format_validation`: 형식 검사 메타데이터, `validated` 상태와 구조 실패 제약
12. `012_vault_format_backfill`: verified Outbox 이력 backfill용 부분 인덱스
13. `013_vault_publication`: source·파생본 기록, `available`, 불변성 trigger와 validated backfill 인덱스

## 로컬 실행

```bash
docker compose up -d postgres
```

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm db:migrate
```

개발 환경에서는 API 시작 시에도 같은 마이그레이션이 자동 적용된다. 운영 환경은 권한이 분리된 배포 단계에서 마이그레이션을 실행하고 API 런타임 계정에는 DML 권한만 부여한다. 운영 자동 마이그레이션이 필요하면 `RUN_DATABASE_MIGRATIONS=true`를 명시한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm start:api
```

## 통합 테스트

일반 테스트는 외부 데이터베이스 없이 실행되며 PostgreSQL 테스트는 건너뛴다. 실제 데이터베이스 검증은 명시적인 테스트 URL이 있을 때만 실행한다.

```bash
TEST_DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm test:postgres
```

통합 테스트는 핵심 권리 흐름, Outbox·Inbox, Workspace·Membership에 더해 Vault 파일 버전·SHA-256·판별 MIME·악성 검사·source 승격·파생본 결과·이벤트의 round trip, publication 불변성 trigger와 업무·Vault RLS 교차 테넌트 차단을 검증한다.

## RLS 런타임 요구사항

`works`, `vault_files`, `detections`, `rights_cases`, `case_timeline_events`에 RLS가 활성화되어 있다. 각 저장소는 `BEGIN` 직후 다음 값을 트랜잭션 로컬로 설정한다.

```sql
SELECT set_config('app.workspace_id', $1, true);
```

운영 API 연결 역할은 superuser 또는 `BYPASSRLS`이면 안 된다. 스키마 소유·마이그레이션 계정과 런타임 계정을 분리해야 한다. 로컬 Docker 기본 계정은 superuser이므로 통합 테스트가 별도 비-superuser 역할로 전환해 정책 자체를 검증한다.

## 남은 운영 과제

1. 탐지 중복 기록의 경쟁 상황을 원자적 upsert로 처리
2. 데이터베이스 런타임 역할 자동 프로비저닝
3. backfill 완료를 보장하는 Outbox 완료 행의 보존·정리 정책
4. Inbox receipt 보존·정리 정책
5. 연결 실패·마이그레이션 실패에 대한 배포 상태 검사
6. 백업·복구와 마이그레이션 롤백 운영 절차

## 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [데이터베이스 스키마](./database-schema.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./vault-upload.md)
- [Vault 악성 파일 검사](./vault-malware-scanning.md)
- [Vault 불변 원본·공개 파생본](./vault-publication.md)
