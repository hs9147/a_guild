# Artist Guild 데이터베이스 스키마

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.5 |
| 기준일 | 2026-07-29 |
| 데이터베이스 | PostgreSQL 17 |
| 구현 소스 | `packages/infrastructure/src/postgres/schema.ts`, `migrations.ts` |
| 적용 범위 | Workspace, 작품, Vault, 탐지 실행, 탐지, 사건, Outbox, Inbox, RLS |

## 1. 스키마 요약

현재 스키마는 `Identity & Workspace → Work Registry → Monitoring → Case Management` 핵심 흐름을 영속화한다. `workspace_id`를 모든 업무 테이블의 논리적 파티션 키로 사용하고, 테이블 간 연결에도 작업공간 식별자를 포함해 다른 작업공간의 레코드가 연결되지 않도록 한다.

Workspace·Membership이 OIDC `sub`와 역할을 연결한다. 작품·Vault·탐지·사건·타임라인에는 애플리케이션의 작업공간 조건과 PostgreSQL RLS를 함께 적용한다.

### 1.1 테이블 목록

| 테이블 | 역할 | 주요 보존 데이터 |
| --- | --- | --- |
| `schema_migrations` | 마이그레이션 이력 | 적용된 마이그레이션과 적용 시각 |
| `workspaces` | 테넌트 원장 | 이름, 생성 주체, 생성·변경 시각 |
| `workspace_memberships` | 역할 권한 | 작업공간별 OIDC subject와 역할 |
| `works` | 작품 원장 | 제목, 설명, 작품 상태 |
| `vault_files` | 파일 버전·무결성 | source·파생본 key와 hash, 선언·판별 MIME, 처리 상태 |
| `monitoring_runs` | 탐지 실행 ledger | 공급자·트리거·멱등 키, 실행 결과와 재시도 횟수 |
| `monitoring_provider_calls` | 공급자 요청 단위 원장 | 실행별 요청 상태·논리 단위·단가 스냅샷·시작과 종료 시각 |
| `monitoring_provider_billing_records` | 공급자 청구 대조 원장 | 호출별 청구 여부·확정 단위·금액·근거·수행 주체 |
| `monitoring_allowlist_entries` | 정상 사용 허용 규칙 | 작업공간·작품 범위 도메인과 하위 도메인 정책 |
| `detections` | 탐지 결과 | 발견 URL, 공급자 정보, 판정, 반복 발견 정보 |
| `rights_cases` | 권리 사건 | 연결 작품·탐지, 사건 상태, 대상 URL |
| `case_timeline_events` | 사건 변경 이력 | 생성·상태 변경 이벤트와 메모 |
| `outbox_events` | 비동기 이벤트 전달 | 버전 payload, claim, 재시도, 발행 상태 |
| `consumer_event_receipts` | 소비자 멱등 처리 | 소비자별 처리 claim, 완료·실패 상태 |

## 2. 관계

```mermaid
erDiagram
    WORKSPACES ||--o{ WORKSPACE_MEMBERSHIPS : "workspace_id"
    WORKSPACES ||--o{ WORKS : "logical tenant scope"
    WORKSPACES ||--o{ MONITORING_ALLOWLIST_ENTRIES : "workspace_id"
    WORKS ||--o{ VAULT_FILES : "workspace_id + work_id"
    WORKS ||--o{ MONITORING_RUNS : "workspace_id + work_id"
    MONITORING_RUNS ||--o{ MONITORING_PROVIDER_CALLS : "workspace_id + monitoring_run_id"
    MONITORING_PROVIDER_CALLS ||--o| MONITORING_PROVIDER_BILLING_RECORDS : "workspace_id + call_id"
    WORKS ||--o{ DETECTIONS : "workspace_id + work_id"
    WORKS ||--o{ RIGHTS_CASES : "workspace_id + work_id"
    DETECTIONS ||--o| RIGHTS_CASES : "workspace_id + detection_id"
    RIGHTS_CASES ||--o{ CASE_TIMELINE_EVENTS : "workspace_id + case_id"

    WORKSPACES {
        text id PK
        text name
        text created_by_subject
        timestamptz created_at
        timestamptz updated_at
    }

    WORKSPACE_MEMBERSHIPS {
        text workspace_id PK, FK
        text subject PK
        text role
        timestamptz created_at
        timestamptz updated_at
    }

    WORKS {
        text id PK
        text workspace_id
        text title
        text status
        timestamptz created_at
        timestamptz updated_at
    }

    VAULT_FILES {
        text id PK
        text workspace_id
        text work_id FK
        integer version_number
        text file_kind
        text object_key
        bigint expected_size_bytes
        bigint actual_size_bytes
        text sha256
        timestamptz source_stored_at
        text derivative_object_key
        text derivative_sha256
        text status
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

    MONITORING_RUNS {
        text id PK
        text workspace_id
        text work_id FK
        text provider
        text trigger
        text idempotency_key
        text status
        integer attempt_count
        timestamptz started_at
        timestamptz finished_at
    }

    MONITORING_PROVIDER_CALLS {
        text id PK
        text workspace_id
        text work_id FK
        text monitoring_run_id FK
        text provider
        text unit_type
        integer requested_units
        text status
        timestamptz started_at
        timestamptz finished_at
    }

    MONITORING_ALLOWLIST_ENTRIES {
        text id PK
        text workspace_id
        text work_id FK
        text domain
        boolean include_subdomains
        text note
        timestamptz created_at
        timestamptz updated_at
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

    OUTBOX_EVENTS {
        text id PK
        text workspace_id
        text aggregate_type
        text aggregate_id
        text event_type
        jsonb payload
        integer attempts
        timestamptz available_at
        timestamptz published_at
    }

    CONSUMER_EVENT_RECEIPTS {
        text consumer_name PK
        text event_id PK
        text workspace_id
        text event_type
        text status
        integer attempts
        timestamptz claimed_until
        timestamptz processed_at
    }
```

`workspaces → works` 선은 논리적 테넌트 범위를 나타내며 현재 물리적 외래 키는 아니다. 기존 데이터의 임의 작업공간 식별자를 유지하면서 OIDC 모드를 도입하기 위해 업무 테이블에는 RLS를 우선 적용했다.

관계 카디널리티:

- 작품 하나에는 탐지 결과가 0개 이상 존재할 수 있다.
- 작품 하나에는 순서가 보존되는 Vault 파일 버전이 0개 이상 존재할 수 있다.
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

### 3.2 `workspaces`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 작업공간 식별자, 기본 키 |
| `name` | `text` | 불가 | 작업공간 이름, 1~200자 |
| `created_by_subject` | `text` | 불가 | 생성한 OIDC subject |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 변경 시각 |

작업공간 생성과 최초 Owner Membership은 하나의 데이터베이스 트랜잭션으로 저장한다.

### 3.3 `workspace_memberships`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `workspace_id` | `text` | 불가 | 작업공간 외래 키, 복합 기본 키 |
| `subject` | `text` | 불가 | OIDC `sub`, 복합 기본 키 |
| `role` | `text` | 불가 | `owner`, `admin`, `editor`, `viewer`, `support` |
| `created_at` | `timestamptz` | 불가 | 멤버십 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 역할 마지막 변경 시각 |

제약과 인덱스:

- 기본 키: `(workspace_id, subject)`
- 작업공간 삭제 시 멤버십 삭제: `ON DELETE CASCADE`
- 역할값 CHECK
- 사용자별 작업공간 조회: `(subject, updated_at DESC)`

### 3.4 `works`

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

### 3.5 `detections`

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

### 3.6 `monitoring_runs`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 실행 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 대상 작품 |
| `provider` | `text` | 불가 | 탐지 공급자 식별자 |
| `trigger` | `text` | 불가 | `manual`, `scheduled`, `vault_file_available`, `work_activated` |
| `idempotency_key` | `text` | 불가 | 이벤트 또는 주기 구간의 멱등 키 |
| `status` | `text` | 불가 | `running`, `completed`, `skipped`, `failed` |
| `attempt_count` | `integer` | 불가 | 실패·만료 claim 회수 횟수 |
| `derivative_file_id` | `text` | 가능 | 완료 실행에 사용한 파생본 파일 |
| `matches_received` | `integer` | 가능 | 공급자 수신 결과 수 |
| `recorded` | `integer` | 가능 | 정규화·중복 제거 뒤 저장 결과 수 |
| `skip_reason` | `text` | 가능 | 정책상 실행 제외 이유 |
| `error_code` | `text` | 가능 | 메시지를 제외한 제한 오류 코드 |
| `started_at` | `timestamptz` | 불가 | 최신 시도 시작 시각 |
| `finished_at` | `timestamptz` | 가능 | 완료·제외·실패 시각 |
| `updated_at` | `timestamptz` | 불가 | claim lease와 상태 갱신 기준 |

작품·공급자·멱등 키 조합은 하나만 저장한다. 완료·제외 실행은 중복 요청을 즉시 흡수하고, 실패 실행이나 lease가 만료된 `running` 실행만 회수한다. 작품·공급자당 `running` 행은 부분 유일 인덱스로 하나만 허용하고 claim 트랜잭션은 같은 범위의 advisory lock을 획득한다. 같은 멱등 키의 재시도는 기존 ID와 `attempt_count`를 이어가며, 다른 키가 만료 실행을 대체하면 기존 실행을 `lease_expired` 실패로 닫는다. 상태별 결과 필드 조합은 CHECK 제약으로 강제한다.

실행 이력 API는 `started_at`의 포함 범위로 조회하고 최신 시작 시각 순으로 반환한다. `017_monitoring_run_history` 마이그레이션은 `(workspace_id, started_at DESC, id DESC)` 인덱스를 추가해 작업공간 최근 이력과 결정적 정렬을 지원한다. 요약은 같은 작업공간·기간·선택적 작품·공급자 조건에서 상태별 수, `matches_received`, `recorded` 합계와 종료된 행의 평균 실행시간을 집계한다.

### 3.6.1 `monitoring_provider_calls`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 공급자 요청 시도 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 대상 작품 |
| `monitoring_run_id` | `text` | 불가 | 연결 실행 |
| `provider` | `text` | 불가 | 탐지 공급자 식별자 |
| `unit_type` | `text` | 불가 | 내부 논리 요청 단위 유형 |
| `requested_units` | `integer` | 불가 | 요청한 단위 수, 양의 정수 |
| `pricing_version` | `text` | 가능 | 호출 시점 단가 버전 |
| `currency` | `text` | 가능 | 단가 통화, ISO 4217 형식의 대문자 세 글자 |
| `unit_price_micros` | `bigint` | 가능 | 논리 단위당 마이크로 통화 단가 |
| `status` | `text` | 불가 | `started`, `succeeded`, `failed` |
| `error_code` | `text` | 가능 | 실패 시 제한 오류 코드 |
| `started_at` | `timestamptz` | 불가 | 요청 시도 시작 시각 |
| `finished_at` | `timestamptz` | 가능 | 성공·실패 종료 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 상태 변경 시각 |

요청 원장을 먼저 저장하지 못하면 공급자 adapter를 호출하지 않는다. 응답 전에 Worker가 중단된 `started` 행은 결과와 과금 여부가 불확실한 시도로 보존한다. 단가 세 필드는 모두 있거나 모두 없어야 하며, 호출 시점 설정을 스냅샷으로 보존한다. `requested_units × unit_price_micros`는 추정치이고 공급자 청구 확정값으로 해석하지 않는다. 작품·실행 외래 키, 상태·단가 조합 CHECK, 작업공간 RLS와 최근 요청·실행별 인덱스를 적용한다.

### 3.6.2 `monitoring_provider_billing_records`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 청구 대조 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `monitoring_provider_call_id` | `text` | 불가 | 대조 대상 공급자 호출 |
| `status` | `text` | 불가 | `billed`, `not_billed` |
| `provider_reference` | `text` | 가능 | 청구서 행·공급자 요청 등 외부 근거 |
| `billable_units` | `integer` | 불가 | 운영자가 확인한 과금 단위 |
| `amount_micros` | `numeric(30,0)` | 가능 | `billed`일 때 확정 마이크로 금액 |
| `currency` | `text` | 가능 | `billed`일 때 통화 |
| `note` | `text` | 가능 | 대조 근거 메모 |
| `reconciled_at` | `timestamptz` | 불가 | 대조 시각 |
| `created_by_subject` | `text` | 불가 | 대조를 기록한 OIDC subject |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |

`(workspace_id, monitoring_provider_call_id)` 유일 제약으로 호출당 하나의 결과만 허용한다. `billed`는 통화·금액이 필요하고 `not_billed`는 단위 0이며 통화·금액이 없어야 한다. 기존 값과 다른 재대조는 애플리케이션에서 충돌로 거부하며 수정·삭제 API는 제공하지 않는다. 공급자 호출 복합 외래 키와 작업공간 RLS를 적용한다.

### 3.7 `monitoring_allowlist_entries`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 허용 규칙 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 범위 |
| `work_id` | `text` | 가능 | 없으면 작업공간 전체, 있으면 특정 작품 |
| `domain` | `text` | 불가 | 소문자·punycode 정규화 hostname |
| `include_subdomains` | `boolean` | 불가 | 명시적 하위 도메인 포함 여부 |
| `note` | `text` | 가능 | 규칙 근거 메모, 최대 2,000자 |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 변경 시각 |

`(workspace_id, coalesce(work_id, ''), domain, include_subdomains)` 표현식 인덱스가 같은 범위의 중복 규칙을 차단한다. 작품 범위는 복합 외래 키로 같은 작업공간 작품만 참조하며 작품 삭제 시 함께 제거된다.

규칙 수정도 같은 중복 제약과 작업공간 RLS를 통과한다. 소급 판정은 별도 요청에서 일치하는 `pending` 탐지만 `authorized`로 조건부 갱신하고, 성공한 행에 대해서만 `detection.reviewed` Outbox 이벤트를 같은 트랜잭션에 기록한다. 규칙 축소·삭제는 이미 승인된 탐지 판정을 자동으로 되돌리지 않는다.

### 3.8 `rights_cases`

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

### 3.9 `case_timeline_events`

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

### 3.10 `outbox_events`

| 컬럼 | 형식 | Null | 기본값 | 설명 |
| --- | --- | --- | --- | --- |
| `id` | `text` | 불가 | 없음 | 이벤트 식별자, 기본 키와 멱등 키 |
| `workspace_id` | `text` | 불가 | 없음 | 이벤트 소유 작업공간 |
| `aggregate_type` | `text` | 불가 | 없음 | `work`, `detection`, `case`, `vault_file` |
| `aggregate_id` | `text` | 불가 | 없음 | 이벤트를 발생시킨 aggregate |
| `event_type` | `text` | 불가 | 없음 | 버전과 함께 해석할 이벤트 이름 |
| `version` | `integer` | 불가 | 없음 | 이벤트 계약 버전, 1 이상 |
| `payload` | `jsonb` | 불가 | 없음 | 객체 형태의 최소 이벤트 데이터 |
| `occurred_at` | `timestamptz` | 불가 | 없음 | 업무 이벤트 발생 시각 |
| `created_at` | `timestamptz` | 불가 | `now()` | Outbox 행 저장 시각 |
| `published_at` | `timestamptz` | 가능 | 없음 | 발행 완료 시각 |
| `attempts` | `integer` | 불가 | `0` | claim 시 증가하는 시도 횟수 |
| `available_at` | `timestamptz` | 불가 | `now()` | 다음 claim 가능 시각 |
| `claimed_by` | `text` | 가능 | 없음 | 현재 작업자 식별자 |
| `claimed_until` | `timestamptz` | 가능 | 없음 | claim 임대 만료 시각 |
| `last_error` | `text` | 가능 | 없음 | 마지막 발행 실패 원인 |

제약과 인덱스:

- payload는 JSON 객체만 허용
- aggregate 유형과 1 이상의 이벤트 버전 검사
- 0 이상의 시도 횟수 검사
- 미발행 poll 인덱스: `(available_at, occurred_at, id) WHERE published_at IS NULL`
- aggregate 추적 인덱스: `(workspace_id, aggregate_type, aggregate_id, occurred_at)`
- Vault 형식 backfill 인덱스: `(occurred_at, id) WHERE event_type = 'vault.file.verified' AND aggregate_type = 'vault_file'`

`aggregate_id`는 여러 업무 테이블을 가리키는 다형 참조이므로 외래 키를 두지 않는다. 도메인 서비스와 동일 트랜잭션의 저장소 어댑터가 연결 일관성을 보장한다.

### 3.11 `consumer_event_receipts`

| 컬럼 | 형식 | Null | 기본값 | 설명 |
| --- | --- | --- | --- | --- |
| `consumer_name` | `text` | 불가 | 없음 | 논리적 소비자 이름, 복합 기본 키 |
| `event_id` | `text` | 불가 | 없음 | 이벤트 멱등 키, 복합 기본 키 |
| `workspace_id` | `text` | 불가 | 없음 | 이벤트 작업공간 |
| `event_type` | `text` | 불가 | 없음 | 처리한 이벤트 유형 |
| `status` | `text` | 불가 | 없음 | `processing`, `completed`, `failed` |
| `attempts` | `integer` | 불가 | `0` | 처리 claim 횟수 |
| `claimed_by` | `text` | 가능 | 없음 | 현재 처리 작업자 |
| `claimed_until` | `timestamptz` | 가능 | 없음 | 처리 claim 임대 만료 |
| `processed_at` | `timestamptz` | 가능 | 없음 | 처리 완료 시각 |
| `last_error` | `text` | 가능 | 없음 | 마지막 handler 오류 |
| `created_at` | `timestamptz` | 불가 | `now()` | 최초 수신 시각 |
| `updated_at` | `timestamptz` | 불가 | `now()` | 마지막 상태 변경 시각 |

제약과 인덱스:

- 소비자별 이벤트 유일성: `(consumer_name, event_id)`
- 처리 상태와 0 이상의 시도 횟수 검사
- claim 복구 조회: `(consumer_name, status, claimed_until)`

완료된 이벤트가 다시 전달되면 handler를 실행하지 않고 SQS 메시지만 삭제한다. 처리 중 claim이 유효하면 다른 작업자는 메시지를 삭제하지 않으며, 실패 또는 임대 만료 후에는 다시 claim할 수 있다.

### 3.12 `vault_files`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 파일 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 대상 작품 |
| `version_number` | `integer` | 불가 | 작품 내 1부터 시작하는 파일 버전 |
| `file_kind` | `text` | 불가 | 현재 API 생성값 `source`; `public`은 legacy 호환 값 |
| `file_name` | `text` | 불가 | 경로가 제거된 원래 파일명 |
| `content_type` | `text` | 불가 | 업로드 세션에 고정한 MIME 선언 |
| `detected_content_type` | `text` | 가능 | magic bytes로 판별한 실제 MIME |
| `format_validation_completed_at` | `timestamptz` | 가능 | 형식 제한 검사 완료 시각 |
| `format_validator` | `text` | 가능 | 형식 검사기와 규칙 버전 |
| `malware_scan_completed_at` | `timestamptz` | 가능 | 악성 파일 검사 완료 시각 |
| `malware_scanner` | `text` | 가능 | 검사 엔진 식별자 |
| `malware_threat_name` | `text` | 가능 | 감염 판정 시 ClamAV 탐지명 |
| `object_key` | `text` | 불가 | 격리 key, 승격 후 불변 source key |
| `expected_size_bytes` | `bigint` | 불가 | 세션 생성 시 선언 크기 |
| `actual_size_bytes` | `bigint` | 가능 | 저장소에서 읽은 실제 바이트 수 |
| `client_sha256` | `text` | 가능 | 전송 checksum으로 서명한 SHA-256 |
| `sha256` | `text` | 가능 | 저장소 실제 바이트의 서버 계산 SHA-256 |
| `source_stored_at` | `timestamptz` | 가능 | 불변 source 위치 승격 기록 시각 |
| `derivative_object_key` | `text` | 가능 | 별도 bucket의 내부 WebP 파생본 key |
| `derivative_content_type` | `text` | 가능 | 현재 `image/webp` |
| `derivative_created_at` | `timestamptz` | 가능 | 파생본 생성 기록 시각 |
| `derivative_height` | `integer` | 가능 | 파생본 높이 |
| `derivative_processor` | `text` | 가능 | 처리기와 정책 버전 |
| `derivative_sha256` | `text` | 가능 | 실제 파생본 바이트 SHA-256 |
| `derivative_size_bytes` | `bigint` | 가능 | 파생본 바이트 크기 |
| `derivative_width` | `integer` | 가능 | 파생본 너비 |
| `status` | `text` | 불가 | `pending_upload`, `quarantined`, `verified`, `validated`, `available`, `rejected` |
| `failure_code` | `text` | 가능 | 만료·무결성·시그니처·악성·구조 실패 코드 |
| `expires_at` | `timestamptz` | 불가 | 업로드 세션 만료 시각 |
| `received_at` | `timestamptz` | 가능 | 실제 객체 검증 시각 |
| `created_at` | `timestamptz` | 불가 | 세션 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 상태 변경 시각 |

제약과 인덱스:

- 작품 내 버전 유일성: `(workspace_id, work_id, version_number)`
- 작품 복합 외래 키: `(workspace_id, work_id) → works(workspace_id, id)`
- 내부 `object_key` 전역 유일성
- 파일 종류·상태·실패 코드와 SHA-256 형식 CHECK
- `verified`·`validated`는 악성 검사 시각·검사기 필수
- `validated`·`available`은 형식 검사 시각·검사기 필수
- `available`은 source 승격과 파생본 key·MIME·hash·크기·치수·처리기·시각 필수
- 파생본 object key의 부분 유일 인덱스
- source 승격 뒤 key·hash·시각과 파생본 생성 뒤 모든 파생본 필드는 trigger로 불변
- `malware_detected`는 탐지명, 구조 실패는 형식 검사 메타데이터 필수
- 작품 버전 조회: `(workspace_id, work_id, version_number ASC)`
- 미처리 파일 조회: `status IN ('pending_upload', 'quarantined', 'verified')`

무결성 검증 파일은 악성 파일 검사 전까지 `quarantined`, clean 판정 후 `verified`로 유지한다. 허용된 PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF 제한 검사까지 통과하면 `validated`다. 원본을 불변 key로 승격하고 지원 raster, PDF 첫 페이지 또는 8-bit RGB·Gray·Indexed PSD composite의 WebP 파생본까지 저장하면 `available`이 된다. PSD renderer 정책 밖의 정상 파일은 승격 뒤에도 `validated`를 유지한다. 기존 배포에서 남은 `verified` 상태는 같은 트랜잭션에 저장된 `vault.file.verified` Outbox 이력을 이용해 backfill한다. source·파생본 object key는 API 응답에 포함하지 않는다.

### 3.13 작업공간 RLS 정책

`works`, `vault_files`, `monitoring_runs`, `monitoring_provider_calls`, `monitoring_provider_billing_records`, `monitoring_allowlist_entries`, `detections`, `rights_cases`, `case_timeline_events`에는 테이블별 작업공간 격리 정책이 있다.

- `ENABLE ROW LEVEL SECURITY`와 `FORCE ROW LEVEL SECURITY` 적용
- `USING`: 다른 작업공간 행을 조회·수정·삭제 대상에서 제외
- `WITH CHECK`: 다른 작업공간 값의 삽입·변경 거부
- 기준값: 트랜잭션 로컬 `app.workspace_id`

저장소는 모든 업무 읽기와 쓰기를 트랜잭션으로 실행하고 `set_config('app.workspace_id', workspaceId, true)`를 먼저 호출한다. 운영 런타임 역할은 superuser 또는 `BYPASSRLS` 속성을 가지면 안 된다.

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

### 4.3 Vault 파일

```mermaid
stateDiagram-v2
    [*] --> pending_upload
    pending_upload --> quarantined: 무결성·시그니처 통과
    pending_upload --> rejected: 만료·검증 실패
    quarantined --> verified: ClamAV clean
    quarantined --> rejected: ClamAV infected
    verified --> validated: 형식 제한 검사 통과
    verified --> rejected: 구조 위반·polyglot 의심
    validated --> available: source 승격·파생본 생성
    validated --> [*]: 파생본 미지원 형식
    available --> [*]
    rejected --> [*]
```

스토리지·ClamAV 장애는 상태를 바꾸지 않고 `quarantined`, 형식 검사 스트림 장애는 `verified`에서 Inbox·SQS 재시도를 기다린다. source copy·파생본 처리 장애는 `validated`에 머물며, source 승격까지 성공했다면 불변 key 기록을 보존한 채 재시도한다.

## 5. 애플리케이션 매핑

| 데이터베이스 | API·도메인 |
| --- | --- |
| `workspace_id` | `workspaceId` |
| `work_id` | `workId` |
| `detection_id` | `detectionId` |
| `idempotency_key` | `idempotencyKey` |
| `attempt_count` | `attemptCount` |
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
| 3 | `003_transactional_outbox` | Outbox 이벤트, 발행 claim·재시도 상태와 인덱스 |
| 4 | `004_event_inbox` | 소비자별 이벤트 receipt, 처리 claim·완료·실패 상태 |
| 5 | `005_identity_workspace` | Workspace·Membership과 역할 제약·조회 인덱스 |
| 6 | `006_workspace_rls` | 업무 테이블 RLS 활성화·강제와 작업공간 정책 |
| 7 | `007_vault_files` | 파일 버전·무결성 테이블과 Vault Outbox aggregate |
| 8 | `008_vault_files_rls` | Vault 파일 작업공간 RLS |
| 9 | `009_vault_file_signatures` | 판별 MIME 컬럼과 시그니처 거부 코드 |
| 10 | `010_vault_malware_scan` | 악성 검사 메타데이터, `verified` 상태와 결과 제약 |
| 11 | `011_vault_format_validation` | 형식 검사 메타데이터, `validated` 상태·구조 실패 코드와 처리 인덱스 |
| 12 | `012_vault_format_backfill` | verified Outbox 이력 backfill용 부분 인덱스 |
| 13 | `013_vault_publication` | `available`, source·파생본 메타데이터·불변성 trigger와 validated backfill 인덱스 |
| 14 | `014_monitoring_runs` | 탐지 실행 ledger, 상태 결과 제약, 작품·공급자 멱등성과 RLS |
| 15 | `015_monitoring_run_concurrency` | 작품·공급자당 단일 running 실행 부분 유일 인덱스 |
| 16 | `016_monitoring_allowlist` | 작업공간·작품 허용 도메인, 범위 중복 방지와 RLS |
| 17 | `017_monitoring_run_history` | 작업공간 실행 이력의 시작 시각·ID 정렬 인덱스 |
| 18 | `018_monitoring_provider_calls` | 실행별 공급자 요청 단위·상태 원장과 RLS |
| 19 | `019_monitoring_provider_pricing` | 호출 시점 단가 버전·통화·마이크로 단가 스냅샷 |
| 20 | `020_monitoring_provider_billing` | 호출별 불변 청구 대조·수행 주체·확정 금액과 RLS |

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
- Workspace별 OIDC subject와 역할의 유일한 Membership
- 트랜잭션 작업공간과 다른 업무 행의 조회·변경을 RLS로 차단
- 같은 작품의 Vault 버전·내부 object key 중복 저장 차단
- Vault 선언 MIME과 판별 MIME 및 거부 사유 보존
- 이벤트·주기별 탐지 실행의 중복 claim과 상태별 결과 무결성 보장
- 같은 작업공간·작품 범위 허용 도메인 규칙의 중복 저장 차단
- Vault 격리·악성 검사 상태와 후속 이벤트의 원자적 커밋
- `verified`와 악성 `rejected` 상태에 필요한 검사 메타데이터 강제
- `available`에 완전한 파생본 메타데이터와 source 승격 기록 강제
- 승격된 source와 생성된 파생본의 무결성 기록 변경 차단
- 동일 정규화 탐지 키와 동일 탐지 기반 사건의 중복 저장 방지
- 잘못된 주요 상태값과 0 이하 발견 횟수 거부
- 사건 타임라인의 결정적 순서
- 업무 변경과 Outbox 이벤트의 원자적 커밋
- 소비자 이름과 이벤트 ID 기준 완료 중복 차단
- 참조 중인 작품·탐지·사건의 우발적 삭제 제한

### 애플리케이션이 보장하는 항목

- 작품 및 사건 상태 전이
- 활성 작품에만 탐지 결과 기록
- URL 정규화와 추적 파라미터 제거
- 일치 유형 강화 순서
- exact·명시적 하위 도메인 허용 규칙과 pending 탐지 자동 승인
- 의심 판정 이후에만 사건 생성
- 모든 업무 조회의 작업공간 조건
- OIDC subject의 Membership과 역할 권한 검사
- 모든 PostgreSQL 업무 트랜잭션의 로컬 `app.workspace_id` 설정
- 실제 저장 객체의 크기·Content-Type·SHA-256 검증
- Outbox claim 임대, 발행 완료와 지수 백오프 재시도
- SQS 메시지 검증, 소비 claim과 완료 중복 건너뛰기

### 아직 구현되지 않은 항목

- 배포 환경의 비-superuser 런타임 데이터베이스 역할 자동 구성
- 탐지 중복 기록 경쟁 상황의 원자적 upsert
- handler 부수 효과와 Inbox 완료 기록의 동일 트랜잭션 처리
- DLQ redrive 운영 자동화
- 소프트 삭제·보존 기한·파기 작업
- Vault 파일 실제 형식·악성 여부와 공개 파생본 상태
- 감사 로그와 관리자 접근 기록
- 백업·복구 및 롤백 자동화

## 8. 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [시스템 아키텍처](./system-architecture.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./vault-upload.md)
