# PostgreSQL 영속화 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-07-26 |
| 대상 | 작품, 탐지 결과, 사건, 사건 타임라인 |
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

    API --> Context
    Context --> Domain
    Domain --> Ports
    Ports --> Memory
    Ports --> Postgres
```

## 데이터 무결성

- 작품, 탐지, 사건 조회는 항상 `workspace_id`를 조건으로 사용한다.
- 탐지는 `workspace_id + dedupe_key` 유일성 제약으로 중복 저장을 방지한다.
- 사건은 `workspace_id + detection_id` 유일성 제약으로 중복 전환을 방지한다.
- 작품·탐지·사건 연결은 작업공간 식별자를 포함한 복합 외래 키로 보호한다.
- 사건 타임라인은 별도 테이블에 추가하고 사건별 순번을 유일하게 유지한다.
- 작품·탐지·사건 삭제는 기본적으로 제한하고, 사건 타임라인만 사건 삭제에 종속한다.

## 마이그레이션

마이그레이션 실행기는 다음 안전장치를 사용한다.

- `schema_migrations` 테이블로 적용 이력 관리
- PostgreSQL advisory transaction lock으로 동시 실행 직렬화
- 미적용 마이그레이션 실행 배치의 단일 트랜잭션
- 이미 적용된 마이그레이션 건너뛰기

현재 마이그레이션:

1. `001_core_rights_workflow`: 작품·탐지·사건·타임라인 스키마
2. `002_case_timeline_sequence`: 사건 타임라인의 결정적 순서 보장

## 로컬 실행

```bash
docker compose up -d postgres
```

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm db:migrate
```

API 시작 시에도 같은 마이그레이션이 자동 적용된다.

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

통합 테스트는 작품 생성·활성화, 반복 탐지 병합, 사용자 판정, 사건 생성, 상태 변경과 타임라인 재조회를 검증한다.

## 남은 운영 과제

1. 탐지 중복 기록의 경쟁 상황을 원자적 upsert로 처리
2. 업무 데이터와 이벤트를 함께 저장하는 트랜잭션 Outbox
3. 데이터베이스 역할과 작업공간 RLS
4. 연결 실패·마이그레이션 실패에 대한 배포 상태 검사
5. 백업·복구와 마이그레이션 롤백 운영 절차

## 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [데이터베이스 스키마](./database-schema.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
