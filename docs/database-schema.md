# Artist Guild 데이터베이스 스키마

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.1 |
| 기준일 | 2026-07-26 |
| 데이터베이스 | PostgreSQL 17 |
| 구현 소스 | `packages/infrastructure/src/postgres/schema.ts`, `migrations.ts` |
| 적용 범위 | 작품, 탐지 결과, 사건, 사건 타임라인 |

## 1. 스키마 요약

현재 스키마는 `Work Registry → Monitoring → Case Management` 핵심 흐름을 영속화한다. `workspace_id`를 모든 업무 테이블의 논리적 파티션 키로 사용하고, 테이블 간 연결에도 작업공간 식별자를 포함해 다른 작업공간의 레코드가 연결되지 않도록 한다.

Workspace·Membership 테이블과 데이터베이스 RLS는 아직 구현되지 않았다. 현재 API는 요청의 `x-workspace-id` 헤더를 검증하고 모든 저장소 쿼리에 `workspace_id` 조건을 적용한다.

### 1.1 테이블 목록

| 테이블 | 역할 | 주요 보존 데이터 |
| --- | --- | --- |
| `schema_migrations` | 마이그레이션 이력 | 적용된 마이그레이션과 적용 시각 |
| `works` | 작품 원장 | 제목, 설명, 작품 상태 |
| `detections` | 탐지 결과 | 발견 URL, 공급자 정보, 판정, 반복 발견 정보 |
| `rights_cases` | 권리 사건 | 연결 작품·탐지, 사건 상태, 대상 URL |
| `case_timeline_events` | 사건 변경 이력 | 생성·상태 변경 이벤트와 메모 |

## 2. 관계

```mermaid
erDiagram
    WORKS ||--o{ DETECTIONS : "workspace_id + work_id"
    WORKS ||--o{ RIGHTS_CASES : "workspace_id + work_id"
    DETECTIONS ||--o| RIGHTS_CASES : "workspace_id + detection_id"
    RIGHTS_CASES ||--o{ CASE_TIMELINE_EVENTS : "workspace_id + case_id"

    WORKS {
        text id PK
        text workspace_id
        text title
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    DETECTIONS {
        text id PK
        text workspace_id
        text work_id FK
        text dedupe_key
        text provider
        text source_url
        text match_type
        text review_status
        integer occurrence_count
    }

    RIGHTS_CASES {
        text id PK
        text workspace_id
        text work_id FK
        text detection_id FK
        text status
        timestamptz updated_at
    }

    CASE_TIMELINE_EVENTS {
        text id PK
        text workspace_id
        text case_id FK
        text event_type
        integer sequence_number
        timestamptz occurred_at
    }
```

관계 카디널리티:

- 작품 하나에는 탐지 결과가 0개 이상 존재할 수 있다.
- 탐지 결과 하나는 사건 0개 또는 1개로 전환된다.
- 사건은 반드시 작품 하나와 탐지 결과 하나를 참조한다.
- 도메인 서비스는 사건 생성 시 최초 타임라인 이벤트를 함께 저장한다. 외래 키 자체는 사건에 이벤트가 0개인 상태까지 허용한다.

## 3. 테이블 정의

### 3.1 `schema_migrations`

| 컬럼 | 형식 | Null | 기본값 | 설명 |
| --- | --- | --- | --- | --- |
| `id` | `text` | 불가 | 없음 | 마이그레이션 식별자, 기본 키 |
| `applied_at` | `timestamptz` | 불가 | `now()` | 적용 완료 시각 |

마이그레이션 실행기는 트랜잭션 advisory lock을 획득한 뒤 이 테이블을 조회해 미적용 항목만 실행한다.

### 3.2 `works`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 작품 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 논리적 작업공간 식별자 |
| `title` | `text` | 불가 | 작품 제목, 1~200자 |
| `description` | `text` | 가능 | 작품 설명 |
| `status` | `text` | 불가 | `draft`, `active`, `archived` |
| `created_at` | `timestamptz` | 불가 | 작품 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 변경 시각 |

제약과 인덱스:

- 기본 키: `id`
- 복합 유일성: `(workspace_id, id)`
- 제목 길이 검사: `char_length(title) BETWEEN 1 AND 200`
- 상태값 검사: `draft`, `active`, `archived`
- 조회 인덱스: `(workspace_id, updated_at DESC)`

`(workspace_id, id)` 유일성은 하위 테이블의 복합 외래 키가 같은 작업공간 안에서만 작품을 참조하도록 하기 위해 유지한다.

### 3.3 `detections`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 탐지 결과 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 대상 작품 식별자 |
| `dedupe_key` | `text` | 불가 | 공급자·작품·정규화 URL 기반 중복 키 |
| `provider` | `text` | 불가 | 탐지 공급자 식별자 |
| `provider_result_id` | `text` | 가능 | 공급자의 원본 결과 식별자 |
| `provider_score` | `double precision` | 가능 | 공급자 고유 점수 |
| `source_url` | `text` | 불가 | 정규화된 발견 페이지 URL |
| `image_url` | `text` | 가능 | 발견 이미지 URL |
| `domain` | `text` | 불가 | 발견 페이지 호스트명 |
| `fingerprint` | `text` | 가능 | 이미지 또는 결과 지문 |
| `match_type` | `text` | 불가 | `exact`, `partial`, `similar` |
| `review_status` | `text` | 불가 | 사용자 검토 상태 |
| `review_note` | `text` | 가능 | 사용자 검토 메모 |
| `reviewed_at` | `timestamptz` | 가능 | 마지막 검토 시각 |
| `detected_at` | `timestamptz` | 불가 | 공급자 기준 탐지 시각 |
| `first_seen_at` | `timestamptz` | 불가 | 시스템 최초 수집 시각 |
| `last_seen_at` | `timestamptz` | 불가 | 시스템 마지막 수집 시각 |
| `occurrence_count` | `integer` | 불가 | 동일 결과 발견 횟수, 1 이상 |
| `created_at` | `timestamptz` | 불가 | 레코드 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 변경 시각 |

`review_status` 허용값:

| 값 | 의미 |
| --- | --- |
| `pending` | 아직 사용자가 검토하지 않음 |
| `authorized` | 허용된 정상 사용 |
| `needs_review` | 추가 확인 필요 |
| `suspected_infringement` | 무단 사용 의심 |
| `excluded` | 이후 검토 대상에서 제외 |

제약과 인덱스:

- 기본 키: `id`
- 복합 유일성: `(workspace_id, id)`
- 중복 방지: `(workspace_id, dedupe_key)`
- 작품 외래 키: `(workspace_id, work_id) → works(workspace_id, id)`
- 작품 삭제 정책: `ON DELETE RESTRICT`
- 일치 유형 및 검토 상태 CHECK
- 발견 횟수 검사: `occurrence_count > 0`
- 작업공간 최근 결과: `(workspace_id, last_seen_at DESC)`
- 작품별 최근 결과: `(workspace_id, work_id, last_seen_at DESC)`
- 검토 큐: `(workspace_id, review_status, last_seen_at DESC)`

공급자 점수는 공급자마다 의미가 다르므로 데이터베이스에 원본 값만 보존한다. 서로 다른 공급자 점수를 평균하거나 침해 확률로 변환하지 않는다.

### 3.4 `rights_cases`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 사건 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 연결 작품 식별자 |
| `detection_id` | `text` | 불가 | 사건으로 전환한 탐지 결과 |
| `title` | `text` | 불가 | 사건 제목 |
| `subject_url` | `text` | 불가 | 검토·대응 대상 URL |
| `status` | `text` | 불가 | 사건 진행 상태 |
| `created_at` | `timestamptz` | 불가 | 사건 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 상태 변경 시각 |

사건 상태:

| 값 | 의미 |
| --- | --- |
| `new` | 신규 사건 |
| `reviewing` | 원본·허용 내역 검토 중 |
| `contact_prepared` | 외부 연락 문안 준비 완료 |
| `sent` | 승인된 연락 발송 완료 |
| `waiting` | 상대방 또는 플랫폼 응답 대기 |
| `resolved` | 해결 완료 |
| `closed_no_action` | 조치 없이 종료 |

제약과 인덱스:

- 기본 키: `id`
- 복합 유일성: `(workspace_id, id)`
- 탐지당 사건 하나: `(workspace_id, detection_id)`
- 작품 외래 키: `(workspace_id, work_id) → works(workspace_id, id)`
- 탐지 외래 키: `(workspace_id, detection_id) → detections(workspace_id, id)`
- 두 외래 키 모두 `ON DELETE RESTRICT`
- 사건 상태 CHECK
- 최근 사건 조회: `(workspace_id, updated_at DESC)`

도메인 서비스는 `suspected_infringement` 판정이 있는 탐지만 사건으로 전환하며, 데이터베이스 유일성 제약은 같은 탐지가 중복 사건으로 저장되는 것을 추가로 방지한다.

### 3.5 `case_timeline_events`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 이벤트 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `case_id` | `text` | 불가 | 대상 사건 식별자 |
| `event_type` | `text` | 불가 | `created`, `status_changed` |
| `from_status` | `text` | 가능 | 상태 변경 전 값 |
| `to_status` | `text` | 불가 | 생성 또는 변경 후 상태 |
| `note` | `text` | 가능 | 사용자 또는 시스템 메모 |
| `occurred_at` | `timestamptz` | 불가 | 이벤트 발생 시각 |
| `sequence_number` | `integer` | 불가 | 사건 안에서의 1부터 시작하는 순번 |

제약과 인덱스:

- 기본 키: `id`
- 복합 유일성: `(workspace_id, id)`
- 사건 외래 키: `(workspace_id, case_id) → rights_cases(workspace_id, id)`
- 사건 삭제 시 타임라인 삭제: `ON DELETE CASCADE`
- 이벤트 유형 CHECK: `created`, `status_changed`
- 사건 내 순번 유일성: `(workspace_id, case_id, sequence_number)`
- 시간 조회 인덱스: `(workspace_id, case_id, occurred_at ASC)`

`from_status`와 `to_status`의 허용 상태값 및 상태 전이 규칙은 현재 도메인 계층에서 검증한다. 데이터베이스에는 두 컬럼의 상태값 CHECK가 아직 없다.

## 4. 상태 전이

### 4.1 작품

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> active
    draft --> archived
    active --> archived
    archived --> active
```

- 현재 상태와 같은 상태로의 요청은 멱등 처리한다.
- 활성 또는 보관 작품을 `draft`로 되돌릴 수 없다.
- 탐지 결과는 `active` 작품에만 기록할 수 있다.

### 4.2 사건

```mermaid
stateDiagram-v2
    [*] --> new
    new --> reviewing
    new --> closed_no_action
    reviewing --> contact_prepared
    reviewing --> resolved
    reviewing --> closed_no_action
    contact_prepared --> reviewing
    contact_prepared --> sent
    contact_prepared --> closed_no_action
    sent --> waiting
    sent --> resolved
    waiting --> contact_prepared
    waiting --> resolved
    resolved --> [*]
    closed_no_action --> [*]
```

상태 변경마다 `case_timeline_events`에 새 이벤트가 추가된다. 기존 이벤트는 수정하지 않는다.

## 5. 애플리케이션 매핑

| 데이터베이스 | API·도메인 |
| --- | --- |
| `workspace_id` | `workspaceId` |
| `work_id` | `workId` |
| `detection_id` | `detectionId` |
| `source_url` | `sourceUrl` |
| `match_type` | `matchType` |
| `review_status` | `reviewStatus` |
| `occurrence_count` | `occurrenceCount` |
| `sequence_number` | 저장소가 타임라인 배열 순서로 관리 |
| `created_at` | `createdAt` ISO 8601 문자열 |
| `updated_at` | `updatedAt` ISO 8601 문자열 |

PostgreSQL 어댑터는 `snake_case` 행을 API 계약의 `camelCase` 스냅샷으로 변환한다. 도메인 모델은 SQL이나 PostgreSQL 형식에 직접 의존하지 않는다.

## 6. 마이그레이션

| 순서 | 식별자 | 내용 |
| --- | --- | --- |
| 1 | `001_core_rights_workflow` | 핵심 업무 테이블, 외래 키, 상태 CHECK와 조회 인덱스 |
| 2 | `002_case_timeline_sequence` | 기존 이벤트 순번 채움, NOT NULL과 사건별 순번 유일성 |

실행 방식:

1. 트랜잭션 시작
2. `pg_advisory_xact_lock` 획득
3. `schema_migrations` 확인
4. 미적용 SQL 실행
5. 적용 이력 기록
6. 트랜잭션 커밋

## 7. 현재 보장과 남은 과제

### 데이터베이스가 보장하는 항목

- 다른 작업공간의 작품·탐지·사건이 외래 키로 잘못 연결되지 않음
- 동일 정규화 탐지 키와 동일 탐지 기반 사건의 중복 저장 방지
- 잘못된 주요 상태값과 0 이하 발견 횟수 거부
- 사건 타임라인의 결정적 순서
- 참조 중인 작품·탐지·사건의 우발적 삭제 제한

### 애플리케이션이 보장하는 항목

- 작품 및 사건 상태 전이
- 활성 작품에만 탐지 결과 기록
- URL 정규화와 추적 파라미터 제거
- 일치 유형 강화 순서
- 의심 판정 이후에만 사건 생성
- 모든 업무 조회의 작업공간 조건

### 아직 구현되지 않은 항목

- Workspace·Membership 테이블과 인증 주체 연결
- PostgreSQL RLS와 역할별 데이터베이스 권한
- 탐지 중복 기록 경쟁 상황의 원자적 upsert
- 트랜잭션 Outbox
- 소프트 삭제·보존 기한·파기 작업
- Vault 파일·버전·무결성 테이블
- 감사 로그와 관리자 접근 기록
- 백업·복구 및 롤백 자동화

## 8. 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [시스템 아키텍처](./system-architecture.md)
