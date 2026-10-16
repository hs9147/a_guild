# Artist Guild 데이터베이스 스키마

2026-10-03 추가: `080_work_media_credits`는 `works`·`work_metadata_revisions`에 `medium text`와 `contributors jsonb`를 추가한다. 매체 허용값과 크레딧 구조/길이를 CHECK로 검증하고, 기존 provenance trigger에 두 필드의 리비전 일치 검증을 포함한다. 기존 작품/과거 리비전은 `unspecified`·`[]`로 유지하며 기존 RLS/불변 기록은 변경하지 않는다. SQL 정본은 `packages/infrastructure/src/postgres/work-media-schema.ts`이며 아래 표는 이전 스냅샷이다.

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.42 |
| 기준일 | 2026-08-24 |
| 데이터베이스 | PostgreSQL 18 |
| 구현 소스 | `packages/infrastructure/src/postgres/schema.ts`, `migrations.ts` |
| 적용 범위 | Workspace·삭제 원장, 작품, Vault, 탐지 실행, 탐지, 사건, URL 캡처, 사용자 증거 첨부, 대응 문서·리비전·발송·수신, 라이선스 갱신·발급 문서·구매자 수락 증적·만료/신규 탐지 알림, 신청자 활동 사실 공개·철회, 증거 패키지, Outbox, Inbox, RLS |

## 1. 스키마 요약

현재 스키마는 `Identity & Workspace → Work Registry → Monitoring → Case Management → Licensing & Evidence` 핵심 흐름을 영속화한다. `workspace_id`를 모든 업무 테이블의 논리적 파티션 키로 사용하고, 테이블 간 연결에도 작업공간 식별자를 포함해 다른 작업공간의 레코드가 연결되지 않도록 한다.

Workspace·Membership이 OIDC `sub`와 역할을 연결한다. 모든 업무 테이블에는 애플리케이션의 작업공간 조건과 PostgreSQL RLS를 함께 적용한다.

### 1.1 테이블 목록

| 테이블 | 역할 | 주요 보존 데이터 |
| --- | --- | --- |
| `schema_migrations` | 마이그레이션 이력 | 적용된 마이그레이션과 적용 시각 |
| `workspaces` | 테넌트 원장 | 이름, 생성 주체, 생성·변경 시각 |
| `workspace_memberships` | 역할 권한 | 작업공간별 OIDC subject와 역할 |
| `workspace_email_invitations` | 이메일 초대 원장 | 수신 이메일·비-Owner 역할·토큰 SHA-256·만료·수락 주체/이메일·상태 |
| `workspace_email_invitation_deliveries` | 이메일 초대 전달 원장 | 시도 번호·공급자·message ID·성공 시각 또는 안전한 실패 코드/설명 |
| `workspace_support_access_grants` | Support 임시 접근 원장 | 대상 subject·사유·Owner 승인·만료·철회 주체/시각·상태 |
| `workspace_retention_policies` | 작업공간 보존 정책 승인 원장 | 추가 전용 revision·버전·사유별 보존일·변경 사유·Owner 승인 주체/시각 |
| `workspace_deletion_requests` | 작업공간 삭제 실행 원장 | 정책 버전·집계·유예·시도·실패·완료 상태 |
| `workspace_deletion_objects` | 삭제/보존 객체 원장 | 저장소·내부 key·정책 결정·시도 결과 |
| `works` | 작품 원장 | 제목, 설명, 상태, 생성 주체·서버 등록 시각, 현재 창작/공개·AI 자기신고 메타데이터, 모니터링 활성·주기 감사 |
| `workspace_subscriptions` | 작업공간 구독 entitlement | 플랜·상태·작품/저장량/월 탐지/최소 주기 한도와 외부 고객·구독 참조 |
| `workspace_subscription_revisions` | 구독 추가 전용 이력 | 리비전별 전체 entitlement, 변경 출처·공급자 이벤트와 적용 시각 |
| `subscription_provider_events` | 구독 webhook 멱등 원장 | 공급자 이벤트 ID·payload SHA-256, 발생/수신 시각과 적용·stale 결과 |
| `work_metadata_revisions` | 작품 메타데이터 추가 전용 이력 | 리비전별 제목·설명·창작/공개 시각·URL·AI 자기신고와 변경 주체·시각 |
| `subject_activity_disclosures` | 지정 심사자용 활동 사실 공개 원장 | 신청자·심사자 issuer/subject, 목적·동의 버전, token SHA-256, 최소 사실 JSON 스냅샷·유효기간 |
| `subject_activity_disclosure_revocations` | 활동 사실 공개 철회 원장 | 공개 식별자, 신청자 issuer/subject와 철회 시각 |
| `vault_files` | 파일 버전·무결성 | source·파생본 key와 hash, 선언·판별 MIME, 처리 상태 |
| `monitoring_runs` | 탐지 실행 ledger | 공급자·트리거·멱등 키, 실행 결과와 재시도 횟수 |
| `monitoring_provider_calls` | 공급자 요청 단위 원장 | 실행별 요청 상태·외부 요청 ID·논리 단위·단가 스냅샷·시작과 종료 시각 |
| `monitoring_provider_billing_records` | 공급자 청구 대조 원장 | 호출별 추가 전용 대조·정정 리비전, 확정 단위·금액·근거·수행 주체 |
| `monitoring_provider_billing_imports` | 공급자 청구 export 원장 | 원본·정규화 SHA-256, 기간, 행별 매칭 집계와 가져오기 주체 |
| `monitoring_provider_billing_import_rows` | 청구 export 불변 행 | request ID·금액·통화, exact/중복/다중 매칭 판단과 추천 대상 호출 |
| `monitoring_provider_billing_sources` | 자동 수집 청구 원문 원장 | import에 연결된 비공개 객체 key·SHA-256·형식·크기·보관 시각 |
| `monitoring_provider_billing_fetch_configurations` | 청구 자동 수집 target | 공급자·endpoint·secret 참조·주기·활성 상태와 생성/변경 감사 |
| `monitoring_provider_billing_fetch_runs` | 기간별 분산 실행 원장 | claim 상태·attempt·lease 시각·성공 import와 마지막 실패 |
| `monitoring_allowlist_entries` | 정상 사용 허용 규칙 | 작업공간·작품 범위 도메인과 하위 도메인 정책 |
| `licenses` | 라이선스 계약 스냅샷 | 구매자·기간·상태·구조화 조건·수행 주체 |
| `license_templates` | 재사용 라이선스 조건 | 현재 이름·조건·도메인·기본 이용 기간과 생성 출처 |
| `license_template_revisions` | 템플릿 추가 전용 이력 | 리비전별 전체 조건과 변경 주체·시각 |
| `license_domains` | 라이선스 허용 사용처 | 라이선스별 정규화 도메인과 하위 도메인 정책 |
| `license_documents` | 불변 라이선스 발급본 | 라이선스·작품 스냅샷, 렌더러 버전과 PDF SHA-256 |
| `license_acceptance_sessions` | 구매자 제한 수락 증적 | 토큰 해시, Issued 스냅샷·해시, 동의 버전·서명자·수락 환경 |
| `license_signature_envelopes` | 외부 전자서명 봉투 | 정확한 발급 문서·공급자 봉투·서명자·상태·완료 증명 |
| `license_signature_envelope_events` | 전자서명 공급자 이벤트 원장 | 이벤트 ID·payload SHA-256·상태·적용 여부·발생/수신 시각 |
| `notification_preferences` | 사용자 알림 설정 | 작업공간·주체별 이메일, 만료·신규 탐지 채널과 1~90일 사전 기간 |
| `notifications` | 인앱 알림 원장 | 수신 주체, 라이선스 만료 또는 탐지·작품 참조, 멱등 키, 제목·본문과 읽음 시각 |
| `notification_deliveries` | 채널 전달 원장 | 인앱·이메일 상태, 수신 주소, claim·시도·오류·공급자 message ID |
| `detections` | 탐지 결과 | 발견 URL, 공급자 정보, 판정, 반복 발견 정보 |
| `rights_cases` | 권리 사건 | 연결 작품·탐지, 사건 상태, 대상 URL, 상대방 연락처와 불변 종료 기록 |
| `case_timeline_events` | 사건 변경 이력 | 생성·상세·상태 변경 이벤트, 전이 전후 상태와 메모 |
| `case_captures` | 공개·승인 로그인 URL 캡처 | URL별 버전·유형, 승인 수명주기, 성공 무결성·렌더링 메타데이터·저장 위치 또는 실패 결과 |
| `case_capture_artifacts` | 캡처 불변 원본 집합 | snapshot·screenshot·DOM·응답 헤더·PDF별 MIME·크기·SHA-256·object key·수집 시각 |
| `case_capture_cleanup_runs` | 캡처 S3 고아 정리 실행 원장 | cutoff·S3 cursor·분류/삭제 건수·성공 또는 안전한 실패 정보 |
| `case_evidence_attachments` | 사용자·공급자 사건 증거 | 사건별 버전, 수신 응답 연결, 격리·검사·불변 저장 메타데이터 |
| `case_responses` | 사건 대응 문서 승인 원장 | 유형, 현재 리비전, 상태, 승인 리비전·주체·시각 |
| `case_response_revisions` | 대응 문서 추가 전용 이력 | 수신처·제목·본문과 작성 주체·시각 |
| `case_response_deliveries` | 승인 대응 발송 원장 | 승인 리비전 스냅샷, 멱등 키, 공급자 message ID·상태·시도 |
| `case_response_delivery_provider_events` | 공급자 결과 멱등 원장 | 공급자 이벤트 ID·전달/반송/실패·발생 시각 |
| `case_response_inbound_responses` | 외부 수신 응답 원장 | 발송 연결, 발신자·본문, 공급자 event/payload/RFC822 증명, 첨부 ID와 멱등 키 |
| `evidence_packages` | 불변 증거 스냅샷 | 사건·작품 manifest, SHA-256, HMAC 또는 로컬/KMS Ed25519 서명과 생성 주체 |
| `audit_exports` | 감사 내보내기 원장 | 조회 범위·건수·NDJSON SHA-256, 요청 주체 hash와 생성 시각 |
| `workspace_data_exports` | 전체 데이터 이동권 내보내기 원장 | 섹션별·전체 건수, NDJSON SHA-256, 요청 주체 hash와 생성 시각 |
| `event_retention_runs` | Outbox·Inbox 보존 실행 원장 | 각 cutoff·제한 배치 삭제 건수와 완료 시각 |
| `outbox_events` | 비동기 이벤트 전달 | 버전 payload, claim, 재시도, 발행 상태 |
| `consumer_event_receipts` | 소비자 멱등 처리 | 소비자별 처리 claim, 완료·실패 상태 |

## 2. 관계

```mermaid
erDiagram
    WORKSPACES ||--o{ WORKSPACE_MEMBERSHIPS : "workspace_id"
    WORKSPACES ||--o{ WORKSPACE_EMAIL_INVITATIONS : "workspace_id"
    WORKSPACES ||--o{ WORKSPACE_SUPPORT_ACCESS_GRANTS : "workspace_id"
    WORKSPACES ||--o{ WORKSPACE_RETENTION_POLICIES : "workspace_id"
    WORKSPACES ||--o{ NOTIFICATION_PREFERENCES : "workspace_id"
    WORKSPACES ||--o{ WORKSPACE_DELETION_REQUESTS : "logical workspace scope"
    WORKSPACE_DELETION_REQUESTS ||--o{ WORKSPACE_DELETION_OBJECTS : "workspace_id + request_id"
    WORKSPACES ||--o{ WORKS : "logical tenant scope"
    WORKS ||--|{ WORK_METADATA_REVISIONS : "workspace_id + work_id"
    SUBJECT_ACTIVITY_DISCLOSURES ||--o| SUBJECT_ACTIVITY_DISCLOSURE_REVOCATIONS : "disclosure_id"
    WORKSPACES ||--o{ MONITORING_ALLOWLIST_ENTRIES : "workspace_id"
    WORKS ||--o{ VAULT_FILES : "workspace_id + work_id"
    WORKS ||--o{ LICENSES : "workspace_id + work_id"
    LICENSES ||--o{ LICENSE_DOMAINS : "workspace_id + license_id"
    LICENSES ||--o{ LICENSE_DOCUMENTS : "workspace_id + license_id"
    LICENSES ||--o{ LICENSE_ACCEPTANCE_SESSIONS : "workspace_id + license_id"
    LICENSES ||--o{ LICENSE_SIGNATURE_ENVELOPES : "workspace_id + license_id"
    LICENSE_DOCUMENTS ||--o| LICENSE_SIGNATURE_ENVELOPES : "exact revision document"
    LICENSE_SIGNATURE_ENVELOPES ||--o{ LICENSE_SIGNATURE_ENVELOPE_EVENTS : "workspace_id + envelope_id"
    LICENSES ||--o{ NOTIFICATIONS : "workspace_id + license_id"
    NOTIFICATIONS ||--|{ NOTIFICATION_DELIVERIES : "workspace_id + notification_id"
    WORKS ||--o{ LICENSE_DOCUMENTS : "workspace_id + work_id"
    WORKS ||--o{ MONITORING_RUNS : "workspace_id + work_id"
    MONITORING_RUNS ||--o{ MONITORING_PROVIDER_CALLS : "workspace_id + monitoring_run_id"
    MONITORING_PROVIDER_CALLS ||--o{ MONITORING_PROVIDER_BILLING_RECORDS : "workspace_id + call_id"
    MONITORING_PROVIDER_BILLING_IMPORTS ||--|{ MONITORING_PROVIDER_BILLING_IMPORT_ROWS : "workspace_id + import_id"
    MONITORING_PROVIDER_BILLING_IMPORTS ||--o| MONITORING_PROVIDER_BILLING_SOURCES : "workspace_id + import_id + source_sha256"
    WORKSPACES ||--o{ MONITORING_PROVIDER_BILLING_FETCH_CONFIGURATIONS : "workspace_id"
    MONITORING_PROVIDER_BILLING_FETCH_CONFIGURATIONS ||--o{ MONITORING_PROVIDER_BILLING_FETCH_RUNS : "workspace_id + configuration_id"
    MONITORING_PROVIDER_BILLING_IMPORTS ||--o{ MONITORING_PROVIDER_BILLING_FETCH_RUNS : "successful billing_import_id"
    MONITORING_PROVIDER_CALLS ||--o{ MONITORING_PROVIDER_BILLING_IMPORT_ROWS : "exact matched_call_id"
    WORKS ||--o{ DETECTIONS : "workspace_id + work_id"
    WORKS ||--o{ RIGHTS_CASES : "workspace_id + work_id"
    DETECTIONS ||--o| RIGHTS_CASES : "workspace_id + detection_id"
    RIGHTS_CASES ||--o{ CASE_TIMELINE_EVENTS : "workspace_id + case_id"
    RIGHTS_CASES ||--o{ CASE_CAPTURES : "workspace_id + case_id"
    RIGHTS_CASES ||--o{ CASE_EVIDENCE_ATTACHMENTS : "workspace_id + case_id"
    RIGHTS_CASES ||--o{ CASE_RESPONSES : "workspace_id + case_id"
    CASE_RESPONSES ||--|{ CASE_RESPONSE_REVISIONS : "workspace_id + response_id"
    CASE_RESPONSES ||--o{ CASE_RESPONSE_DELIVERIES : "workspace_id + response_id"
    RIGHTS_CASES ||--o{ CASE_RESPONSE_DELIVERIES : "workspace_id + case_id"
    CASE_RESPONSE_DELIVERIES ||--o{ CASE_RESPONSE_DELIVERY_PROVIDER_EVENTS : "workspace_id + delivery_id"
    CASE_RESPONSE_DELIVERIES ||--o{ CASE_RESPONSE_INBOUND_RESPONSES : "workspace_id + delivery_id"
    RIGHTS_CASES ||--o{ EVIDENCE_PACKAGES : "workspace_id + case_id"
    WORKS ||--o{ EVIDENCE_PACKAGES : "workspace_id + work_id"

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

    WORKSPACE_DELETION_REQUESTS {
        text id PK
        text workspace_id
        text status
        text policy_version
        jsonb inventory
        jsonb retention_exceptions
        timestamptz scheduled_for
        integer attempts
    }

    WORKSPACE_DELETION_OBJECTS {
        text workspace_id PK
        text request_id PK, FK
        text store_kind PK
        text object_key PK
        text action
        text status
        text retention_reason
    }

    WORKS {
        text id PK
        text workspace_id
        text title
        text status
        text created_by_subject
        integer current_revision_number
        timestamptz authored_at
        timestamptz first_published_at
        jsonb publication_urls
        timestamptz created_at
        timestamptz updated_at
    }

    WORK_METADATA_REVISIONS {
        text workspace_id PK, FK
        text work_id PK, FK
        integer revision_number PK
        text title
        text description
        timestamptz authored_at
        timestamptz first_published_at
        jsonb publication_urls
        text changed_by_subject
        timestamptz changed_at
    }

    LICENSES {
        text id PK
        text workspace_id
        text work_id FK
        text buyer_name
        text status
        jsonb terms
        timestamptz valid_from
        timestamptz valid_until
        integer revision_number
    }

    LICENSE_DOMAINS {
        text workspace_id PK
        text license_id PK, FK
        text domain PK
        boolean include_subdomains PK
    }

    LICENSE_DOCUMENTS {
        text id PK
        text workspace_id
        text license_id FK
        text work_id FK
        integer license_revision_number
        jsonb license_snapshot
        jsonb work_snapshot
        text renderer_version
        text document_sha256
        timestamptz created_at
    }

    LICENSE_ACCEPTANCE_SESSIONS {
        text id PK
        text workspace_id
        text license_id FK
        integer license_revision_number
        text token_hash UK
        jsonb license_snapshot
        text license_snapshot_sha256
        text consent_version
        text consent_text
        text signature_method
        text status
        timestamptz expires_at
        text acceptance_evidence_sha256
        timestamptz accepted_at
    }

    NOTIFICATION_PREFERENCES {
        text workspace_id PK
        text subject PK
        text email
        boolean license_expiry_in_app
        boolean license_expiry_email
        integer license_expiry_lead_days
        timestamptz updated_at
    }

    NOTIFICATIONS {
        text id PK
        text workspace_id
        text recipient_subject
        text type
        text license_id FK
        text dedupe_key
        timestamptz valid_until
        timestamptz read_at
    }

    NOTIFICATION_DELIVERIES {
        text id PK
        text workspace_id
        text notification_id FK
        text channel
        text status
        integer attempts
        timestamptz available_at
        timestamptz claimed_until
        text provider_message_id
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

    MONITORING_PROVIDER_BILLING_RECORDS {
        text id PK
        text workspace_id
        text monitoring_provider_call_id FK
        integer revision_number
        text status
        numeric amount_micros
        text currency
        text created_by_subject
    }

    MONITORING_PROVIDER_BILLING_IMPORTS {
        text id PK
        text workspace_id
        text provider
        text source_sha256
        text normalized_sha256
        integer row_count
        integer matched_row_count
        integer ambiguous_row_count
        integer unmatched_row_count
        timestamptz imported_at
    }

    MONITORING_PROVIDER_BILLING_IMPORT_ROWS {
        text id PK
        text workspace_id
        text import_id FK
        integer row_number
        text provider_request_id
        numeric amount_micros
        text currency
        text match_status
        text match_reason
        text matched_call_id FK
    }

    MONITORING_PROVIDER_BILLING_SOURCES {
        text workspace_id PK
        text import_id PK, FK
        text sha256 FK
        text object_key
        text content_type
        bigint size_bytes
        timestamptz archived_at
    }

    MONITORING_PROVIDER_BILLING_FETCH_CONFIGURATIONS {
        text id PK
        text workspace_id FK
        text provider
        text endpoint_url
        text auth_secret_reference
        bigint interval_ms
        bigint lookback_ms
        boolean enabled
        text created_by_subject
        text updated_by_subject
        timestamptz created_at
        timestamptz updated_at
    }

    MONITORING_PROVIDER_BILLING_FETCH_RUNS {
        text id PK
        text workspace_id
        text configuration_id FK
        text provider
        timestamptz period_started_at
        timestamptz period_ended_at
        text status
        integer attempt_count
        text billing_import_id FK
        text error_code
        text last_failure_code
        timestamptz last_failed_at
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

    CASE_CAPTURES {
        text id PK
        text workspace_id
        text case_id FK
        text capture_type
        text source_url
        integer version_number
        text status
        text browser_renderer
        integer screenshot_height
        integer screenshot_width
        text final_url
        text content_type
        bigint size_bytes
        text sha256
        text object_key
        text error_code
        timestamptz completed_at
    }

    CASE_EVIDENCE_ATTACHMENTS {
        text id PK
        text workspace_id
        text case_id FK
        integer version_number
        text upload_object_key
        text evidence_object_key
        text sha256
        text status
        text failure_code
        text created_by_subject
    }

    CASE_RESPONSES {
        text id PK
        text workspace_id
        text case_id FK
        text response_type
        text status
        integer current_revision_number
        integer approved_revision_number
        text approved_by_subject
        timestamptz approved_at
    }

    CASE_RESPONSE_REVISIONS {
        text workspace_id PK
        text response_id PK, FK
        integer revision_number PK
        text channel
        text recipient_address
        text subject
        text body
        text created_by_subject
    }

    EVIDENCE_PACKAGES {
        text id PK
        text workspace_id
        text case_id FK
        text work_id FK
        jsonb manifest
        text manifest_sha256
        text signature_algorithm
        text signing_key_id
        text signature
        text created_by_subject
        timestamptz created_at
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
- 사건 하나에는 서로 다른 생성 시점의 불변 증거 패키지가 0개 이상 존재할 수 있다.
- 사건 하나에는 URL별로 순서가 분리된 캡처 버전이 0개 이상 존재할 수 있다.
- 사건 하나에는 제출 순서가 보존되는 사용자 증거 첨부 버전이 0개 이상 존재할 수 있다.
- 사건 하나에는 대응 문서가 0개 이상, 각 대응 문서에는 순서가 보존되는 리비전이 1개 이상 존재한다.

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
| `status` | `text` | 불가 | `active`, `pending_deletion`, `deleted` |
| `deletion_request_id` | `text` | 가능 | 현재 또는 완료 삭제 요청 식별자 |
| `deleted_at` | `timestamptz` | 가능 | 주 저장소 삭제 완료 시각 |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 변경 시각 |

작업공간 생성과 최초 Owner Membership은 하나의 데이터베이스 트랜잭션으로 저장한다. 삭제 상태 CHECK는 Active에는 삭제 필드가 없고 Pending에는 요청 ID만, Deleted에는 요청 ID와 완료 시각이 모두 있도록 강제한다.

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

### 3.3.1 `workspace_deletion_requests`, `workspace_deletion_objects`

삭제 요청 원장은 작업공간·정책 버전, 요청 주체 SHA-256, 대상/보존 집계 JSON, 보존 예외 JSON, 유예 시각과 상태별 시도·실패·완료 필드를 저장한다. CHECK는 `scheduled`, `executing`, `failed`, `completed`, `cancelled` 각 상태에 필요한 필드를 강제한다. 부분 유일 인덱스는 작업공간당 `scheduled|executing|failed` 요청 하나만 허용한다.

객체 원장은 `(workspace_id, request_id, store_kind, object_key)`를 기본 키로 사용한다. 저장소 종류는 `vault_source`, `vault_public`, `case_capture`, `case_evidence`, `monitoring_billing_source`, `license_signature_artifact`다. `retain` 결정은 보존 사유와 `retained` 상태가 반드시 필요하고 시도할 수 없다. `delete` 결정은 `pending|failed|deleted`와 시도 횟수·오류 조합을 검사한다. 요청 복합 외래 키, due 인덱스와 두 테이블의 `ENABLE/FORCE RLS`를 적용한다. 044의 `claimed_by`, `claimed_until` 쌍과 `FOR UPDATE SKIP LOCKED` claim은 실패·중단 실행을 lease 기반으로 분산 재개한다. 내부 객체 key는 삭제 API 응답에 노출하지 않는다. 청구 원문은 실제 PUT 완료를 기록한 source 원장의 객체 key만 inventory에 포함하며, 전자서명 산출물은 라이선스 문서 보존 예외로 유지한다. import 원장을 호출보다 먼저 제거해 exact match 외래 키가 삭제 순서를 막지 않게 한다.

### 3.3.2 `workspace_deletion_backup_proofs`, `workspace_deletion_backup_checks`

백업 증명 상태 원장은 삭제 요청별 `boundary_at`, `pending|failed|verified`, 공급자, 시도 횟수, 차단 복구 지점 수, 최신 차단 시각, evidence SHA-256과 claim lease를 저장한다. 삭제 완료 트랜잭션이 `completed_at`을 경계로 pending 행을 함께 생성한다. 분산 Scheduler는 실패·미완료 행을 `FOR UPDATE SKIP LOCKED`로 claim하며 claim 소유자가 일치해야 확인 결과를 기록할 수 있다.

확인 원장은 `(workspace_id, request_id, attempt)` 추가 전용 기본 키다. `pending` 확인은 차단 지점과 canonical evidence가, `verified` 확인은 차단 지점 0개와 evidence가, `failed` 확인은 오류만 있어야 한다. UPDATE·DELETE trigger가 과거 증거 변경을 거부하고 두 테이블 모두 FORCE RLS를 적용한다. 외부 vault·resource·recovery point 식별자 원문은 저장하지 않고 SHA-256 참조만 evidence JSON에 포함한다.

### 3.3.3 `workspace_retention_expirations`, `workspace_retention_expiration_objects`

작품별 보존 만료 원장은 삭제 요청, 정책 버전, 사유별 만료일 JSON, 최종 만료 시각, `pending|executing|failed|completed`, 시도·claim lease·완료·오류를 저장한다. 활성 라이선스, 증거 패키지, 라이선스 문서의 설정 기간을 각각 기준 시각에 더하고 가장 늦은 결과를 선택한다. 정책 스냅샷은 최초 생성 뒤 변경할 수 없다.

객체 원장은 보존 작품에 연결된 Vault·사건·전자서명 객체를 작품별로 고정하고 `pending|failed|deleted`와 시도 이력을 저장한다. 모든 객체가 deleted일 때만 외래 키 순서의 업무 행 파기와 완료 이벤트가 같은 트랜잭션에서 실행된다. 만료·객체 원장은 FORCE RLS를 적용하며 완료 원장, deleted 객체와 모든 ledger DELETE를 trigger가 거부한다.

### 3.4 `works`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 작품 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 논리적 작업공간 식별자 |
| `title` | `text` | 불가 | 작품 제목, 1~200자 |
| `description` | `text` | 가능 | 작품 설명 |
| `status` | `text` | 불가 | `draft`, `active`, `archived` |
| `created_by_subject` | `text` | 불가 | 작품을 등록한 인증 주체, 변경 불가 |
| `current_revision_number` | `integer` | 불가 | 현재 메타데이터 리비전, 1 이상 |
| `authored_at` | `timestamptz` | 가능 | 사용자가 입력한 창작 시각 |
| `first_published_at` | `timestamptz` | 가능 | 사용자가 입력한 최초 공개 시각 |
| `publication_urls` | `jsonb` | 불가 | 정규화된 공개 HTTP·HTTPS URL 배열, 최대 20개 |
| `ai_classification` | `text` | 불가 | `human`, `ai_assisted`, `ai_generated`, `mixed`, `not_declared` 사용자 자기신고 |
| `ai_tools` | `jsonb` | 불가 | 선택적 사용 도구 배열, 최대 20개 |
| `ai_process_note` | `text` | 가능 | 선택적 작업 과정 설명, 최대 2,000자 |
| `ai_declared_by_subject`, `ai_declared_at` | `text`, `timestamptz` | 불가 | 현재 AI 자기신고의 실제 선언 주체·서버 시각 |
| `monitoring_enabled` | `boolean` | 불가 | 정기 모니터링 활성 여부, 기본 `true` |
| `monitoring_interval_minutes` | `integer` | 불가 | 작품별 실행 간격, 60~43,200분 |
| `monitoring_configuration_changed_at` | `timestamptz` | 불가 | 현재 모니터링 설정 변경 시각 |
| `monitoring_configuration_changed_by_subject` | `text` | 불가 | 현재 설정 변경 인증 주체 |
| `created_at` | `timestamptz` | 불가 | 서버가 기록한 작품 등록 시각, 변경 불가 |
| `updated_at` | `timestamptz` | 불가 | 마지막 변경 시각 |

제약과 인덱스:

- 기본 키: `id`
- 복합 유일성: `(workspace_id, id)`
- 제목 길이 검사: `char_length(title) BETWEEN 1 AND 200`
- 상태값 검사: `draft`, `active`, `archived`
- 최초 공개일이 창작일보다 빠르지 않은지 검사
- 생성 작업공간·주체·서버 등록 시각 변경 차단
- 메타데이터 변경 시 현재 리비전을 정확히 1 증가하고 일치하는 리비전 스냅샷 요구
- AI 자기신고는 기술 판정과 분리된 사용자 입력이며 구분·도구 수·설명 길이 검사
- 모니터링 설정 없는 감사 필드 변경과 감사 시각 역행을 trigger로 차단
- 활성화된 활성 작품의 주기 후보 부분 인덱스
- 조회 인덱스: `(workspace_id, updated_at DESC)`

`(workspace_id, id)` 유일성은 하위 테이블의 복합 외래 키가 같은 작업공간 안에서만 작품을 참조하도록 하기 위해 유지한다.

### 3.4.1 `work_metadata_revisions`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `workspace_id` | `text` | 불가 | 작업공간, 복합 기본 키·외래 키 |
| `work_id` | `text` | 불가 | 작품, 복합 기본 키·외래 키 |
| `revision_number` | `integer` | 불가 | 1부터 연속 증가하는 복합 기본 키 |
| `title` | `text` | 불가 | 해당 시점 작품 제목 |
| `description` | `text` | 가능 | 해당 시점 설명 |
| `authored_at` | `timestamptz` | 가능 | 해당 시점 사용자 입력 창작일 |
| `first_published_at` | `timestamptz` | 가능 | 해당 시점 최초 공개일 |
| `publication_urls` | `jsonb` | 불가 | 해당 시점 공개 URL 배열 |
| `ai_classification`, `ai_tools`, `ai_process_note` | `text`, `jsonb`, `text` | 조건부 | 해당 시점 AI 자기신고 전체 스냅샷 |
| `ai_declared_by_subject`, `ai_declared_at` | `text`, `timestamptz` | 불가 | 신고를 실제로 변경한 주체·시각 |
| `changed_by_subject` | `text` | 불가 | 생성 또는 변경한 인증 주체 |
| `changed_at` | `timestamptz` | 불가 | 서버 시계 변경 시각 |

기본 키는 `(workspace_id, work_id, revision_number)`이며 작품 복합 외래 키는 작품 삭제에만 cascade된다. 일반 UPDATE는 trigger가 모두 거부한다. `works`의 메타데이터 변경 trigger는 다음 번호의 이력 행과 현재 값 전체가 정확히 일치하는지 확인하므로 리비전 번호만 올리는 직접 SQL도 거부한다. 테이블에는 `ENABLE/FORCE RLS`와 작업공간 격리 정책을 적용한다.

### 3.4.2 `workspace_subscriptions`

작업공간별 한 행으로 플랜(`free`, `creator`, `pro`, `studio`, `custom`), 상태(`trialing`, `active`, `past_due`, `canceled`), 작품 수·저장 바이트·월 탐지 횟수의 nullable 상한과 최소 모니터링 주기, 현재 리비전 번호를 보존한다. 결제대행사 공급자·고객·구독 식별자는 전부 또는 전무이며 결제수단과 카드 정보는 저장하지 않는다.

Free API 경로는 작품 3개, 저장량 1GiB, 월 탐지 30회, 최소 1,440분 주기를 멱등 생성한다. 작품과 Vault INSERT trigger는 작업공간 advisory lock으로 동시 한도 우회를 차단하고, 작품 모니터링 trigger는 구독 상태·최소 주기를 검사한다. Scheduler 후보 조회는 월 시작 이후 실행 수와 상태를 적용한다. 테이블에는 `ENABLE/FORCE RLS`를 적용한다.

`workspace_subscription_revisions`는 Free 생성과 공급자 webhook의 전체 entitlement 스냅샷을 1부터 연속 저장한다. 현재 행 UPDATE trigger는 정확한 다음 리비전과 모든 현재값이 일치해야 통과한다. `subscription_provider_events`는 `(provider, provider_event_id)`를 기본 키로 canonical payload SHA-256과 적용 또는 `stale` 결과를 저장한다. 두 원장은 UPDATE·DELETE를 거부하고 FORCE RLS를 적용한다.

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
| `provider_request_id` | `text` | 가능 | adapter가 제공한 외부 공급자 요청 식별자, 최대 500자 |
| `started_at` | `timestamptz` | 불가 | 요청 시도 시작 시각 |
| `finished_at` | `timestamptz` | 가능 | 성공·실패 종료 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 상태 변경 시각 |

요청 원장을 먼저 저장하지 못하면 공급자 adapter를 호출하지 않는다. 응답 전에 Worker가 중단된 `started` 행은 결과와 과금 여부가 불확실한 시도로 보존한다. 단가 세 필드는 모두 있거나 모두 없어야 하며, 호출 시점 설정을 스냅샷으로 보존한다. `requested_units × unit_price_micros`는 추정치이고 공급자 청구 확정값으로 해석하지 않는다. 작품·실행 외래 키, 상태·단가 조합 CHECK, 작업공간 RLS와 최근 요청·실행별 인덱스를 적용한다. 외부 요청 ID에는 `(workspace_id, provider, provider_request_id)` 부분 인덱스를 두되 공급자별 유일성을 가정하지 않는다.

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
| `revision_number` | `integer` | 불가 | 호출별 1부터 증가하는 대조 리비전 |
| `supersedes_billing_record_id` | `text` | 가능 | 정정 전 최신 대조 레코드, 최초 리비전은 없음 |
| `correction_reason` | `text` | 가능 | 정정 사유, 정정 리비전은 필수 |
| `idempotency_key` | `text` | 가능 | 정정 요청 멱등 키, 정정 리비전은 필수 |
| `created_by_subject` | `text` | 불가 | 대조를 기록한 OIDC subject |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |

`(workspace_id, monitoring_provider_call_id, revision_number)`가 호출별 리비전을 유일하게 유지한다. 최초 행은 리비전 1이고 supersession·정정·멱등 값이 없어야 한다. 이후 행은 직전 최신 행을 `supersedes_billing_record_id`로 참조하고 정정 사유와 멱등 키를 반드시 보존한다. insert guard trigger가 건너뛴 번호나 과거 행을 가리키는 체인을 거부하며 UPDATE trigger는 모든 대조 행 변경을 차단한다. `billed`는 통화·금액이 필요하고 `not_billed`는 단위 0이며 통화·금액이 없어야 한다. 최신 리비전 인덱스, 공급자 호출·이전 대조 복합 외래 키와 작업공간 RLS를 적용한다.

### 3.6.3 `monitoring_provider_billing_imports`, `monitoring_provider_billing_import_rows`, `monitoring_provider_billing_sources`

import 원장은 공급자·원본 참조, 원본 SHA-256, 서버 정규화 SHA-256, 청구 기간, 전체·matched·ambiguous·unmatched 행 수와 가져오기 주체·시각을 저장한다. `(workspace_id, provider, source_sha256)`가 같은 원본의 멱등 가져오기를 보장하며 네 집계값은 합계 CHECK와 deferred constraint trigger로 실제 행 수·상태 수에 대조된다.

행 원장은 1부터 증가하는 `row_number`, 선택적 `provider_request_id`, 공급자 참조, 과금 단위·`numeric(30,0)` 마이크로 금액·ISO 통화, 선택적 사용 기간과 매칭 상태·사유·후보 수를 보존한다. exact 1:1만 `matched_call_id` 복합 외래 키를 가지며 import 시점에 이미 대조된 호출은 `existing_billing_record_id`도 고정한다. export 내부 request ID 중복, 호출 원장의 다중 request ID, ID 누락과 미매칭은 각각 별도 사유로 남고 추천 확정은 수행하지 않는다. 두 테이블의 UPDATE는 trigger가 거부하며 RLS와 최근 import·상태·request ID 인덱스를 적용한다.

자동 fetch가 비공개 객체 저장소 PUT까지 완료하면 source 원장에 import별 최대 한 행을 기록한다. `(workspace_id, import_id, sha256)` 복합 외래 키가 원장의 hash와 import의 실제 원본 hash를 묶고, 전역 유일 `object_key`, 1~100 MiB 크기, content type과 보관 시각을 저장한다. 수동 import처럼 원문 객체를 보관하지 않은 import에는 source 행이 없다. source 행은 UPDATE할 수 없고 import 삭제 시 함께 제거되며, 작업공간 삭제 inventory는 이 행에 실제 기록된 객체만 대상으로 삼는다.

### 3.6.4 `monitoring_provider_billing_fetch_configurations`, `monitoring_provider_billing_fetch_runs`

설정 원장은 작업공간·공급자별 하나의 endpoint, 원문 값이 아닌 최대 500자의 secret 참조, 1분~31일 주기, 1분~90일 조회 기간, 활성 상태와 생성·변경 주체·시각을 저장한다. 공급자와 최초 생성 감사 식별자는 trigger로 불변이며 endpoint·secret 참조·주기·활성 상태만 변경할 수 있다. 실제 token은 이 스키마에 저장하지 않는다.

실행 원장은 `(workspace_id, configuration_id, period_started_at, period_ended_at)`를 유일하게 묶어 여러 Scheduler의 같은 기간 중복 획득을 차단한다. 상태는 `running|succeeded|failed`이고 재claim마다 `attempt_count`를 정확히 1 증가시킨다. 저장소의 완료·실패 전이는 현재 `attempt_count`가 실행자가 획득한 값과 일치할 때만 수행해 만료된 lease 소유자의 늦은 쓰기를 차단한다. 성공은 같은 작업공간 billing import FK와 종료 시각이 필요하며, 실패는 안전한 오류 코드·종료 시각과 동일한 마지막 실패 코드·시각을 남긴다. 재시도 뒤 성공해도 마지막 실패 쌍은 감사 목적으로 유지한다. trigger는 `running → succeeded|failed`, lease/retry의 `running|failed → running`만 허용하고 성공 행의 모든 UPDATE를 거부한다. 설정·실행 복합 FK, 최근 실행·활성 설정 인덱스, 상태 shape CHECK와 두 테이블의 RLS를 적용한다.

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

### 3.7.1 `licenses`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 라이선스 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 대상 작품 |
| `buyer_name` | `text` | 불가 | 구매자 또는 이용자 이름, 최대 200자 |
| `buyer_email` | `text` | 가능 | 정규화된 구매자 이메일 |
| `external_reference` | `text` | 가능 | 외부 계약·결제 참조, 최대 500자 |
| `status` | `text` | 불가 | `draft`, `issued`, `accepted`, `revoked` |
| `terms` | `jsonb` | 불가 | 구조화 이용·지역·금액·결제·크레딧 조건 스냅샷 |
| `template_id` | `text` | 가능 | 생성에 사용한 라이선스 템플릿 |
| `template_revision_number` | `integer` | 가능 | 복제한 정확한 템플릿 리비전 |
| `valid_from` | `timestamptz` | 불가 | 유효기간 시작, 포함 경계 |
| `valid_until` | `timestamptz` | 불가 | 유효기간 종료, 제외 경계 |
| `revision_number` | `integer` | 불가 | 갱신 체인의 연속 리비전, 최초 1 |
| `renewed_from_license_id` | `text` | 가능 | 후속 리비전의 직전 라이선스 |
| `renewal_root_license_id` | `text` | 불가 | 최초 라이선스 ID, 체인 전체에서 동일 |
| `created_by_subject` | `text` | 불가 | Draft 생성 주체 |
| `issued_at`, `issued_by_subject` | `timestamptz`, `text` | 가능 | 발급 시각과 수행 주체 |
| `accepted_at`, `accepted_by_subject` | `timestamptz`, `text` | 가능 | 수락 시각과 수행 주체 |
| `revoked_at`, `revoked_by_subject` | `timestamptz`, `text` | 가능 | 취소 시각과 수행 주체 |
| `revocation_reason` | `text` | 가능 | 취소 근거, 최대 2,000자 |
| `created_at` | `timestamptz` | 불가 | 생성 시각 |
| `updated_at` | `timestamptz` | 불가 | 마지막 상태 변경 시각 |

`valid_until > valid_from`, 양의 리비전, 상태값과 수행 시각·주체 쌍을 CHECK로 검증한다. 작품 복합 외래 키는 다른 작업공간 작품과의 연결을 차단하고 작품 삭제 시 라이선스를 함께 제거한다. 최초 리비전은 루트가 자기 ID이고 직전 계약이 없어야 하며, 후속 리비전은 같은 작업공간의 직전 계약을 가리킨다. `(workspace_id, renewal_root_license_id, revision_number)` 유일 제약과 trigger가 동일 루트·동일 작품·정확히 1 증가한 연결만 허용하고 체인 식별자의 UPDATE를 막는다. Accepted 유효기간 조회를 위한 부분 인덱스와 작업공간·작품별 최근 변경·갱신 체인 인덱스를 둔다. 저장소의 충돌 갱신은 상태·상태 감사 필드만 변경해 최초 조건·기간·구매자·도메인 스냅샷을 덮어쓰지 않는다.

템플릿 식별자와 리비전은 둘 다 있거나 둘 다 없어야 한다. `(workspace_id, template_id, template_revision_number)` 외래 키가 실제 템플릿 리비전을 가리키며 생성 후 출처 변경은 trigger가 거부한다.

### 3.7.1.1 `license_templates`, `license_template_revisions`

현재 템플릿 행은 이름·설명, 기본 이용 기간, 정규화 도메인 JSON, 구조화 조건 JSON, 현재 리비전, 생성/변경 주체·시각을 저장한다. 리비전 테이블의 기본 키는 `(workspace_id, template_id, revision_number)`이며 각 시점의 전체 값을 추가 전용으로 보존한다.

현재값 변경은 번호를 정확히 1 증가시키고 값이 일치하는 다음 리비전 행을 같은 트랜잭션에 먼저 저장해야 한다. 이전 리비전 UPDATE, 생성 출처 변경과 리비전 없는 직접 SQL을 trigger가 차단한다. 두 테이블 모두 `ENABLE/FORCE RLS`를 적용한다.

### 3.7.2 `license_domains`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `workspace_id` | `text` | 불가 | 작업공간 식별자, 복합 기본 키 |
| `license_id` | `text` | 불가 | 연결 라이선스, 복합 기본 키 |
| `domain` | `text` | 불가 | 소문자 정규화 hostname, 복합 기본 키 |
| `include_subdomains` | `boolean` | 불가 | 명시적 하위 도메인 포함 여부, 복합 기본 키 |

라이선스와의 복합 외래 키에 `ON DELETE CASCADE`를 적용한다. `(workspace_id, domain, license_id)` 인덱스는 탐지 승인 후보 조회를 지원한다. 자동 승인은 연결 라이선스가 `accepted`이고 조회 시각이 `[valid_from, valid_until)` 안에 있을 때만 적용한다.

### 3.7.3 `license_documents`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 불변 문서 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `license_id` | `text` | 불가 | 발급 대상 라이선스 |
| `work_id` | `text` | 불가 | 발급 시점 작품 |
| `license_revision_number` | `integer` | 불가 | 고정한 라이선스 리비전 |
| `license_snapshot` | `jsonb` | 불가 | 조건·도메인·상태·발급/수락 기록 전체 |
| `work_snapshot` | `jsonb` | 불가 | 작품 제목·설명·상태 전체 |
| `renderer_version` | `text` | 불가 | 결정적 PDF 렌더러 버전 |
| `document_sha256` | `text` | 불가 | 최초 PDF의 64자리 소문자 SHA-256 |
| `created_by_subject` | `text` | 불가 | 문서 생성 주체 |
| `created_at` | `timestamptz` | 불가 | 문서 생성 시각 |

`(workspace_id, license_id, license_revision_number)` 유일 제약으로 재시도와 동시 요청을 멱등 처리한다. 라이선스·작품 복합 외래 키와 JSONB 내부 ID·작업공간·리비전 CHECK가 다른 자료의 혼입을 막으며 snapshot 상태는 `issued|accepted`만 허용한다. 모든 UPDATE를 거부하는 trigger, `ENABLE/FORCE RLS`와 리비전별 최신 조회 인덱스를 적용한다. 다운로드 시 저장 스냅샷을 재렌더해 `document_sha256`과 비교한다.

### 3.7.4 `license_acceptance_sessions`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 구매자 제한 세션 식별자 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `license_id` | `text` | 불가 | 정확한 발급 라이선스 |
| `license_revision_number` | `integer` | 불가 | 고정한 발급 리비전 |
| `buyer_email` | `text` | 불가 | 발급본에서 고정한 정규화 구매자 이메일 |
| `token_hash` | `text` | 불가 | 원문을 저장하지 않는 64자리 SHA-256, 전역 유일 |
| `license_snapshot` | `jsonb` | 불가 | 공개 구매자 화면에 표시한 전체 `issued` 발급본 |
| `license_snapshot_sha256` | `text` | 불가 | canonical 발급본의 64자리 SHA-256 |
| `work_title` | `text` | 불가 | 세션 생성 시점 작품 제목 |
| `consent_version` | `text` | 불가 | `artist-guild-license-clickwrap-v1` |
| `consent_text` | `text` | 불가 | 해당 버전에서 구매자에게 표시한 정확한 불변 문구 |
| `signature_method` | `text` | 불가 | 현재 `clickwrap` |
| `status` | `text` | 불가 | `pending`, `accepted`, `cancelled`, `expired` |
| `expires_at` | `timestamptz` | 불가 | 토큰 만료 시각 |
| `acceptance_evidence_sha256` | `text` | 가능 | 수락 canonical 증적 SHA-256 |
| `accepted_at` | `timestamptz` | 가능 | 정확한 수락 시각 |
| `accepted_by_name`, `accepted_by_email` | `text` | 가능 | 수락자가 제출한 이름과 구매자 일치 이메일 |
| `accepted_client_ip`, `accepted_user_agent` | `text` | 가능 | 부정 방지·감사용 요청 환경 |
| `created_by_subject` | `text` | 불가 | 세션 생성 주체 |
| `created_at`, `updated_at` | `timestamptz` | 불가 | 생성·최종 상태 시각 |

같은 작업공간·라이선스·리비전의 `pending` 행은 부분 유일 인덱스로 하나만 허용한다. 라이선스 복합 외래 키와 JSONB 내부 ID·작업공간·리비전·상태·구매자 CHECK가 세션과 표시 스냅샷을 결합한다. `accepted`는 증적 해시·시각·서명자·IP·User-Agent가 모두 있어야 하고 만료 전이어야 한다. trigger는 식별 정보와 발급본·해시·동의 버전·만료 시각을 불변으로 만들고 `pending`에서 터미널 상태로만 전이시키며 터미널 행 변경을 거부한다. `ENABLE/FORCE RLS`를 적용한다.

### 3.7.4.1 `license_signature_envelopes`, `license_signature_envelope_events`

봉투 테이블은 내부·작업공간·라이선스·리비전·문서 ID, 공급자와 공급자 봉투 ID, 최초 서명자, `pending|sent|completed|declined|voided|failed` 상태, 생성 감사와 마지막 적용 공급자 이벤트를 저장한다. 완료 상태는 완료 시각·서명자·완료 문서 SHA-256·완료 증명 ID가 모두 필요하다. 043은 원본 PDF와 완료 PDF·인증서의 비공개 객체 키, SHA-256, byte 크기, Content-Type, 보관 시각을 추가한다. 거절·실패·무효화도 각 터미널 시각과 상태별 필드를 CHECK로 강제한다.

`(workspace_id, license_id, license_revision_number)`와 `(provider, provider_envelope_id)` 유일 제약이 한 리비전·공급자 봉투의 중복을 차단한다. 세 객체 키에는 부분 유일 인덱스를 두고 보관 메타데이터는 전부 NULL 또는 완전한 묶음이어야 한다. 원본 SHA-256까지 포함한 복합 외래 키는 보관한 원본이 연결된 `license_documents.document_sha256`과 같음을 강제한다. 042 기존 행은 NULL을 허용하지만 새 서비스 경로는 원본을 생성 전에, 완료 산출물을 완료 전이에 함께 기록한다. 라이선스와 정확한 `(workspace_id, document_id, license_id, license_revision_number)` 발급 문서에 복합 외래 키로 연결한다. trigger는 식별 정보, 원본 보관 참조, 생성 출처와 터미널 행을 불변으로 만들고 `pending → sent|terminal`, `sent → terminal`만 허용한다. 마지막 공급자 이벤트와 변경 시각은 역행할 수 없다.

이벤트 테이블은 전역 `(provider, provider_event_id)` 유일성, payload SHA-256, 공급자 발생 시각·서버 수신 시각과 실제 상태 적용 여부를 추가 전용으로 저장한다. 모든 UPDATE는 trigger가 거부한다. 두 테이블 모두 `ENABLE/FORCE RLS`를 적용하며 봉투 완료와 조건부 라이선스 `issued → accepted`, Outbox 저장은 하나의 트랜잭션이다.

### 3.7.5 알림 설정·원장·전달

`notification_preferences`는 `(workspace_id, subject)`를 기본 키로 사용한다. 설정이 없으면 라이선스 만료와 신규 탐지 모두 인앱 활성·이메일 비활성, 만료는 14일 전 기본값을 적용한다. 어느 이메일 채널이든 활성화된 행에는 이메일 주소가 반드시 있어야 하며 만료 사전 기간은 1~90일이다.

`notifications`는 수신 주체와 `license_expiring|detection_created` 유형, 제목·본문, 생성·발생·읽음 시각을 저장한다. 만료 유형은 라이선스·만료 시각만, 탐지 유형은 탐지·작품 참조만 가질 수 있도록 shape CHECK가 강제한다. `(workspace_id, dedupe_key)` 유일 제약은 반복 scheduler와 at-least-once Inbox 소비를 멱등 처리한다. 탐지 알림 키에는 탐지와 수신 주체를 모두 포함하므로 구성원마다 한 건만 생성된다. 각 복합 외래 키는 다른 작업공간 연결을 차단하며 원본 aggregate 삭제 시 알림도 cascade한다. 읽음 시각 외의 내용은 trigger가 변경을 거부하며 이미 기록한 읽음 시각도 다시 바꿀 수 없다.

알림의 갱신 해소 정보는 별도 가변 컬럼이 아니다. 연결 라이선스와 같은 루트에서 더 높은 리비전의 최초 `accepted_at`을 조회해 `license_renewed` 응답으로 계산하므로 알림 원장과 전달 감사는 변경하지 않는다.

`notification_deliveries`는 알림당 채널 하나를 `(workspace_id, notification_id, channel)`로 고정한다. 인앱은 생성 시 `sent`이며 이메일은 `pending|failed`에서 due 시각과 만료 lease를 만족할 때 `FOR UPDATE SKIP LOCKED`로 claim한다. 시도 횟수는 감소할 수 없고 `sent`에는 공급자·발송 시각이 필요하며 완료된 delivery의 모든 변경을 trigger가 차단한다. 세 테이블 모두 `ENABLE/FORCE RLS`를 적용한다. 작업공간 삭제 완료는 보존 라이선스 여부와 무관하게 알림·전달·개인 설정을 제거한다.

### 3.8 `rights_cases`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 사건 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `work_id` | `text` | 불가 | 연결 작품 식별자 |
| `detection_id` | `text` | 불가 | 사건으로 전환한 탐지 결과 |
| `title` | `text` | 불가 | 사건 제목 |
| `subject_url` | `text` | 불가 | 검토·대응 대상 URL |
| `counterparty_name` | `text` | 가능 | 상대방 또는 담당자 이름 |
| `counterparty_platform` | `text` | 가능 | 상대 플랫폼 이름 |
| `counterparty_email` | `text` | 가능 | 정규화된 연락 이메일 |
| `counterparty_contact_url` | `text` | 가능 | 인증 정보 없는 HTTP(S) 연락처 URL |
| `status` | `text` | 불가 | 사건 진행 상태 |
| `resolution_reason` | `text` | 가능 | 종료 사유, 최초 확정 뒤 불변 |
| `resolution_outcome` | `text` | 가능 | 종료 결과, 최초 확정 뒤 불변 |
| `resolution_recorded_at` | `timestamptz` | 가능 | 종료 기록 확정 시각 |
| `resolution_recorded_by_subject` | `text` | 가능 | 종료 기록 확정 주체 |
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
- 종료 기록 네 필드의 전부 또는 전무, 종료 상태 연결과 확정 뒤 변경 차단 trigger
- 최근 사건 조회: `(workspace_id, updated_at DESC, id DESC)`

도메인 서비스는 `suspected_infringement` 판정이 있는 탐지만 사건으로 전환하며, 데이터베이스 유일성 제약은 같은 탐지가 중복 사건으로 저장되는 것을 추가로 방지한다. 상대방·플랫폼 연락처는 이름·플랫폼·이메일·URL 중 하나 이상을 요구하고, 종료 사유·결과는 `resolved|closed_no_action`에서만 최초 확정할 수 있다. `058_case_details` trigger는 애플리케이션을 우회한 확정 종료 기록 변경도 거부한다.

### 3.9 `case_timeline_events`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 이벤트 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `case_id` | `text` | 불가 | 대상 사건 식별자 |
| `event_type` | `text` | 불가 | `created`, `details_updated`, `status_changed` |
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
- 이벤트 유형 CHECK: `created`, `details_updated`, `status_changed`
- 사건 내 순번 유일성: `(workspace_id, case_id, sequence_number)`
- 시간 조회 인덱스: `(workspace_id, case_id, occurred_at ASC)`

`064_case_state_ledger_guard`는 `from_status`와 `to_status`의 허용값, 사건 상태 전이 쌍, 이벤트 유형별 shape를 CHECK로 강제한다. deferred constraint trigger는 커밋 시점에 1부터 연속된 순번, 앞 이벤트의 도착 상태와 다음 이벤트의 출발 상태, 사건 현재 상태·`updated_at`과 마지막 이벤트의 일치를 검증한다. 사건이 남아 있는 동안 기존 이벤트의 UPDATE·DELETE는 거부하며, 사건 자체가 삭제될 때의 외래 키 cascade만 허용한다.

### 3.10 `case_captures`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 캡처 요청 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `case_id` | `text` | 불가 | 캡처 대상 사건 |
| `capture_type` | `text` | 불가 | 공개 HTTP·browser 또는 `authenticated_browser_screenshot` |
| `source_url` | `text` | 불가 | fragment를 제거한 HTTP·HTTPS 대상 URL |
| `version_number` | `integer` | 불가 | 같은 사건·URL 안에서 1부터 증가하는 버전 |
| `status` | `text` | 불가 | `requested`, `captured`, `failed` |
| `requested_by_subject` | `text` | 불가 | 요청한 인증 주체 |
| `requested_at` | `timestamptz` | 불가 | 요청 시각 |
| 승인 주체·사유·시각·만료 | `text`, `timestamptz` | 로그인 유형만 | `approved_by_subject`, `approval_reason`, `approved_at`, `approval_expires_at` |
| `approval_consumed_at` | `timestamptz` | 종결 로그인 유형만 | 1회 승인 소비 시각, `completed_at`과 동일 |
| `session_secret_reference` | `text` | 대기 로그인 유형만 | 전용 AWS Secrets Manager 참조, 종결 시 제거 |
| `session_secret_reference_hash` | `text` | 로그인 유형만 | 비밀 참조 원문의 SHA-256 증명 |
| `browser_renderer` | `text` | 가능 | 성공 PNG를 생성한 renderer ID, 최대 200자 |
| `screenshot_height`, `screenshot_width` | `integer` | 가능 | 성공 PNG의 양의 CSS pixel 크기 |
| `final_url` | `text` | 가능 | 리디렉션을 모두 적용한 성공 URL |
| `http_status` | `integer` | 가능 | 성공한 2xx 상태 |
| `content_type` | `text` | 가능 | 허용된 응답 media type |
| `size_bytes` | `bigint` | 가능 | 저장 응답 바이트 크기 |
| `sha256` | `text` | 가능 | 저장 바이트 SHA-256 |
| `object_key` | `text` | 가능 | 비공개 S3 내부 위치 |
| `captured_at` | `timestamptz` | 가능 | 성공 수집 시각 |
| `completed_at` | `timestamptz` | 가능 | 성공 또는 실패 종결 시각 |
| `error_code`, `error_message` | `text` | 가능 | 예상된 수집 실패 코드와 안전한 설명 |
| `updated_at` | `timestamptz` | 불가 | 마지막 허용 전이 시각 |

`(workspace_id, case_id, source_url, version_number)` 유일 제약과 transaction advisory lock이 유형과 관계없이 동시 요청의 URL 버전 순서를 보장한다. 상태별 CHECK는 대기 행에 결과가 없고, 성공 행에는 최종 URL·2xx·형식·크기·해시·object key·시각이 모두 있으며, 실패 행에는 성공 자료 대신 오류와 완료 시각만 있도록 강제한다. 유형 shape CHECK는 두 browser 유형의 성공 행에 `image/png`·renderer·양의 dimensions가 모두 있고 HTTP snapshot에는 browser metadata가 없도록 강제한다. 로그인 유형은 승인 메타데이터와 참조 hash를 항상 요구하고, 대기 중에만 secret reference를 보유하며 종결 시 참조 제거와 승인 소비 시각을 강제한다. 운영 조회는 작업공간별 `requested_at` 부분 인덱스와 종결 `completed_at` 부분 인덱스로 최장 대기·최근 성공/실패 집계를 지원한다.

trigger는 capture type을 포함한 요청 식별 정보 변경과 종결 행의 UPDATE를 거부하며 `requested → captured|failed`만 허용한다. 사건 복합 외래 키, 사건별 최신 요청·유형 인덱스와 작업공간 RLS를 적용한다. 요청·종결 상태와 각 Outbox 이벤트는 같은 트랜잭션에 저장한다.

#### 3.10.1 `case_capture_artifacts`

복합 기본 키 `(workspace_id, capture_id, artifact_kind)` 아래 `snapshot`, `screenshot`, `dom`, `response_headers`, `pdf`를 저장한다. 각 행은 MIME·양의 크기·SHA-256·전역 유일 object key·수집 시각을 가지며 캡처 삭제에만 cascade된다. 종류별 MIME은 screenshot `image/png`, DOM `text/html|application/xhtml+xml`, 헤더 `application/json`, PDF `application/pdf`로 고정한다.

일반 공개 snapshot·browser screenshot은 주 artifact 하나를, 새 `authenticated_browser_screenshot`은 screenshot·DOM·응답 헤더·PDF 네 개를 요구한다. deferred constraint trigger는 커밋 시 주 artifact가 `case_captures`의 content type·크기·SHA-256·object key·수집 시각과 정확히 일치하고 로그인 캡처 네 종류가 모두 있는지 확인한다. artifact UPDATE는 trigger로 거부하고 runtime 역할의 UPDATE·DELETE 권한을 회수한다. 테이블에는 `ENABLE/FORCE ROW LEVEL SECURITY`를 적용한다.

#### 3.10.2 `case_capture_cleanup_runs`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 정리 실행 식별자, 기본 키 |
| `cutoff_at` | `timestamptz` | 불가 | 이 시각보다 오래된 객체만 삭제 후보로 판단 |
| `started_at`, `completed_at` | `timestamptz` | 불가 | 실행 범위, 시작은 완료보다 늦을 수 없음 |
| `status` | `text` | 불가 | `completed` 또는 `failed` |
| `scan_cursor`, `next_cursor` | `text` | 가능 | 이번 S3 페이지 시작·다음 continuation token |
| `scanned_count` | `integer` | 불가 | 페이지에서 읽은 후보 수 |
| `referenced_count` | `integer` | 불가 | DB 원장 참조가 있어 보존한 수 |
| `deleted_count` | `integer` | 불가 | 참조가 없어 모든 S3 version을 삭제한 수 |
| `skipped_count` | `integer` | 불가 | 최근 객체 또는 안전한 key 형식이 아니어서 건너뛴 수 |
| `error_code`, `error_message` | `text` | 실패만 | 구조화 코드와 500자 이하 안전한 실패 설명 |

세 분류 건수의 합은 `scanned_count`와 같아야 한다. 성공에는 오류가 없고 실패에는 오류가 모두 있어야 한다. 실행 행은 trigger와 runtime UPDATE·DELETE 권한 회수로 추가 전용이며, 최신 성공은 `next_cursor`, 실패는 `scan_cursor`에서 재개한다. 작업공간 데이터가 아닌 Worker 전역 운영 원장이므로 RLS를 적용하지 않는다.

### 3.11 `case_evidence_attachments`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 첨부 식별자, 기본 키 |
| `workspace_id`, `case_id` | `text` | 불가 | 소유 작업공간과 사건 |
| `version_number` | `integer` | 불가 | 사건 안에서 1부터 증가하는 제출 버전 |
| `file_name`, `note` | `text` | 이름 불가 | 사용자 파일명과 선택 메모 |
| `origin` | `text` | 불가 | `user_submitted` 또는 `provider_inbound` |
| `inbound_response_id` | `text` | 공급자만 | 공급자 수신 응답 복합 외래 키 |
| `content_type`, `detected_content_type` | `text` | 선언 불가 | 선언 MIME과 magic bytes 판별 MIME |
| `expected_size_bytes`, `actual_size_bytes` | `bigint` | 예상 불가 | 선언·실제 크기 |
| `client_sha256`, `sha256` | `text` | client 불가 | 선언·서버 계산 SHA-256 |
| `upload_object_key` | `text` | 불가 | 격리 객체 내부 key |
| `evidence_object_key` | `text` | 가능 | 검증 뒤 content-addressed 불변 key |
| `status` | `text` | 불가 | `pending_upload`, `quarantined`, `verified`, `available`, `rejected` |
| `failure_code` | `text` | 가능 | 만료·무결성·시그니처·악성·구조 실패 |
| `created_by_subject` | `text` | 불가 | 제출 인증 주체 |
| 검사·저장 시각/처리기 | `timestamptz`, `text` | 상태별 | 수신·악성 검사·형식 검사·증거 저장 이력 |

`(workspace_id, case_id, version_number)` 유일성과 advisory lock이 동시 제출의 순서를 보장한다. `provider_inbound`는 같은 작업공간 수신 응답을 반드시 참조하고 사용자 제출은 참조를 가질 수 없다. 상태별 CHECK는 각 단계에 필요한 실바이트 검사·악성 검사·형식 검사·불변 key가 완전하게 존재하도록 강제한다. trigger는 origin·수신 연결을 포함한 요청 메타데이터와 완료된 검사 결과를 불변으로 만들고 허용된 순방향 전이만 허용하며 `available`·`rejected` UPDATE를 거부한다.

### 3.12 `case_responses`

`case_responses`는 사건과 대응 유형을 연결하고 현재 리비전 번호와 `draft|approved` 상태를 보존한다. 승인 상태에는 승인 리비전 번호가 현재 리비전과 같고 승인 주체·시각이 모두 있어야 한다. 초안 상태에는 승인 필드가 모두 없어야 한다. trigger는 identity 변경과 리비전 건너뛰기를 거부하고 `draft → approved` 또는 다음 리비전 추가에 따른 `draft` 복귀만 허용한다.

### 3.13 `case_response_revisions`

복합 기본 키 `(workspace_id, response_id, revision_number)` 아래 채널, 수신자 이름·주소, 제목, 본문, 생성 주체·시각을 저장한다. 대응 문서 복합 외래 키와 `ON DELETE CASCADE`를 적용하되 일반 UPDATE는 불변성 trigger가 전부 거부한다. 수정은 항상 다음 번호의 새 행으로 추가된다.

### 3.14 대응 발송·수신 원장

`case_response_deliveries`는 `(workspace_id, response_id, idempotency_key)`를 유일하게 유지하고 승인 리비전 JSON, 승인 주체·시각, 공급자, message ID, 시도 횟수와 상태별 시각·실패 정보를 저장한다. JSON 내부 `revisionNumber`는 별도 승인 리비전 번호와 일치해야 한다. 공급자 message ID가 있으면 `(workspace_id, provider, provider_message_id)` 부분 유일 인덱스로 중복을 막는다.

상태 CHECK는 `sending`에 공급자 결과가 없고 `submitted` 이후에만 message ID·제출 시각이 존재하도록 한다. trigger는 승인 스냅샷과 identity를 불변으로 만들며 `sending → submitted|failed`, `submitted → delivered|bounced|failed`, `failed → sending` 재시도만 허용한다. 재시도는 시도 횟수를 정확히 1 증가시키고 이전 결과 필드를 비워야 한다.

`case_response_delivery_provider_events`의 복합 기본 키 `(workspace_id, delivery_id, provider_event_id)`와 `(workspace_id, provider, provider_event_id)` 유일 인덱스는 공급자 callback을 작업공간 안에서 멱등 처리한다. `case_response_inbound_responses`는 수동 기록의 `(workspace_id, delivery_id, idempotency_key)`와 공급자 수신의 부분 유일 `(workspace_id, provider, provider_event_id)`를 적용한다. 공급자 행은 `source=provider_webhook`, email 채널, canonical payload SHA-256, RFC822 SHA-256·양의 크기·비공개 object key·저장 시각, `text_plain|html_sanitized|empty` 본문 출처와 최대 10개 첨부 ID를 필수로 가진다. 수동 행은 이 공급자 필드와 첨부 ID를 가질 수 없다. 원장은 UPDATE trigger가 모든 수정을 거부하고 세 테이블 모두 `ENABLE/FORCE ROW LEVEL SECURITY`를 적용한다.

### 3.15 `evidence_packages`

| 컬럼 | 형식 | Null | 설명 |
| --- | --- | --- | --- |
| `id` | `text` | 불가 | 패키지 식별자, 기본 키 |
| `workspace_id` | `text` | 불가 | 작업공간 식별자 |
| `case_id` | `text` | 불가 | 스냅샷 대상 사건 |
| `work_id` | `text` | 불가 | 스냅샷 대상 작품 |
| `manifest` | `jsonb` | 불가 | 작품·파일·탐지·사건·라이선스 시점 스냅샷 |
| `manifest_sha256` | `text` | 불가 | canonical manifest의 64자리 소문자 SHA-256 |
| `signature_algorithm` | `text` | 불가 | `hmac-sha256`, 직접 `ed25519` 또는 KMS `ed25519-sha256` |
| `signing_key_id` | `text` | 불가 | 서명·검증 키 버전 식별자 |
| `signature` | `text` | 불가 | HMAC은 64자리 소문자 hex, Ed25519는 64바이트 base64url 86자리 |
| `timestamp_authority` | `text` | 가능 | 구성된 RFC 3161 TSA 식별자 |
| `timestamp_commitment_sha256` | `text` | 가능 | manifest 서명 envelope의 도메인 분리 commitment SHA-256 |
| `timestamp_certificate_status` | `jsonb` | 가능 | signer/issuer DER와 검증된 CRL 또는 nonce 결합 OCSP 원문·해시·유효 시각 |
| `timestamp_generated_at` | `timestamptz` | 가능 | TSA가 서명한 신뢰 시각 |
| `timestamp_policy_oid` | `text` | 가능 | 승인된 TSA 정책 OID |
| `timestamp_serial_number` | `text` | 가능 | TSA token 일련번호 |
| `timestamp_request` | `bytea` | 가능 | nonce·인증서 요청을 포함한 원본 DER `.tsq`, 최대 64KiB |
| `timestamp_request_sha256` | `text` | 가능 | 원본 요청 SHA-256 |
| `timestamp_response` | `bytea` | 가능 | 체인 검증을 통과한 원본 DER `.tsr`, 최대 1MiB |
| `timestamp_response_sha256` | `text` | 가능 | 원본 응답 SHA-256 |
| `timestamp_verified_at` | `timestamptz` | 가능 | 로컬 체인·nonce·imprint·시각 검증 완료 시각 |
| `created_by_subject` | `text` | 불가 | 패키지 생성을 요청한 인증 주체 |
| `created_at` | `timestamptz` | 불가 | manifest 생성 시각 |

manifest는 JSON 객체여야 하며 내부 `packageId`, `workspaceId`, 사건·작품 ID와 `schemaVersion: 1`이 행의 연결 정보와 일치해야 한다. 사건·작품 복합 외래 키는 다른 작업공간 자료의 혼합을 차단한다. `(workspace_id, case_id, created_at DESC, id DESC)` 인덱스로 사건별 최신 스냅샷을 결정적으로 조회한다.

`ENABLE/FORCE ROW LEVEL SECURITY`와 작업공간 정책을 적용한다. UPDATE trigger는 manifest·해시·서명뿐 아니라 행의 모든 수정을 거부한다. 삭제는 보존·파기 정책이 명시적으로 수행할 수 있도록 외래 키 cascade 경계에 남겨 둔다. 생성과 `evidence.package.created` Outbox 이벤트는 같은 트랜잭션에 저장하며 JSON·CSV·PDF·원본 포함 ZIP 다운로드 요청은 별도 `evidence.package.downloaded` 이벤트로 기록한다.

### 3.16 `outbox_events`

| 컬럼 | 형식 | Null | 기본값 | 설명 |
| --- | --- | --- | --- | --- |
| `id` | `text` | 불가 | 없음 | 이벤트 식별자, 기본 키와 멱등 키 |
| `workspace_id` | `text` | 불가 | 없음 | 이벤트 소유 작업공간 |
| `aggregate_type` | `text` | 불가 | 없음 | `work`, `detection`, `case`, `case_capture`, `case_evidence_attachment`, `case_response`, `case_response_delivery`, `vault_file`, `license`, `license_document`, `evidence_package`, `workspace_deletion` |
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

### 3.17 `consumer_event_receipts`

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

### 3.17 `vault_files`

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
| `visibility` | `text` | 불가 | `private`, `monitoring`, `public`; 기본 `monitoring` |
| `visibility_changed_at` | `timestamptz` | 불가 | 현재 공개 범위를 확정한 시각 |
| `visibility_changed_by_subject` | `text` | 불가 | 현재 공개 범위를 확정한 인증 주체 |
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
- 공개 범위 변경 없는 감사 필드 수정, 감사 시각 역행과 비어 있는 변경 주체는 trigger로 거부
- 모니터링 후보 인덱스는 `available`이면서 `monitoring` 또는 `public`인 파일만 포함
- `malware_detected`는 탐지명, 구조 실패는 형식 검사 메타데이터 필수
- 작품 버전 조회: `(workspace_id, work_id, version_number ASC)`
- 미처리 파일 조회: `status IN ('pending_upload', 'quarantined', 'verified')`

무결성 검증 파일은 악성 파일 검사 전까지 `quarantined`, clean 판정 후 `verified`로 유지한다. 허용된 PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF 제한 검사까지 통과하면 `validated`다. 원본을 불변 key로 승격하고 지원 raster, PDF 첫 페이지 또는 8-bit RGB·Gray·Indexed PSD composite의 WebP 파생본까지 저장하면 `available`이 된다. PSD renderer 정책 밖의 정상 파일은 승격 뒤에도 `validated`를 유지한다. 기존 배포에서 남은 `verified` 상태는 같은 트랜잭션에 저장된 `vault.file.verified` Outbox 이력을 이용해 backfill한다. source·파생본 object key는 API 응답에 포함하지 않는다.

### 3.18 `audit_exports`

Owner·Admin이 생성한 canonical NDJSON 감사 파일의 포함 범위, 이벤트 수, 전체 SHA-256, 요청 주체 SHA-256과 생성 시각을 저장한다. Workspace RLS를 강제하며 UPDATE·DELETE trigger가 모든 변경을 거부한다. 같은 트랜잭션에 `audit.export.created` Outbox 이벤트가 추가된다.

### 3.19 작업공간 RLS 정책

`works`, `work_metadata_revisions`, `vault_files`, `monitoring_runs`, `monitoring_provider_calls`, `monitoring_provider_billing_records`, `monitoring_provider_billing_imports`, `monitoring_provider_billing_import_rows`, `monitoring_provider_billing_sources`, `monitoring_provider_billing_fetch_configurations`, `monitoring_provider_billing_fetch_runs`, `monitoring_allowlist_entries`, `licenses`, `license_templates`, `license_template_revisions`, `license_domains`, `license_documents`, `license_acceptance_sessions`, `license_signature_envelopes`, `license_signature_envelope_events`, `detections`, `rights_cases`, `case_timeline_events`, `case_captures`, `case_capture_artifacts`, `case_evidence_attachments`, `case_responses`, `case_response_revisions`, 대응 발송·공급자 이벤트·수신 응답, `evidence_packages`, `audit_exports`, `workspace_deletion_requests`, `workspace_deletion_objects`에는 테이블별 작업공간 격리 정책이 있다.

### 3.20 신청자 활동 사실 공개·철회 원장

`subject_activity_disclosures`는 여러 작업공간에서 각자 RLS를 적용해 수집한 최소 서버 사실을 발급 시점 JSON으로 동결한다. 신청자와 지정 심사자의 OIDC issuer/subject, `ans_certification` 목적, consent version, 원문을 보존하지 않는 token SHA-256, 발급·만료 시각을 별도 컬럼과 JSON 양쪽에 저장하고 CHECK로 일치시킨다. JSON에는 `authoredAt`, `firstPublishedAt`, `publicationUrls` key가 들어갈 수 없다.

`subject_activity_disclosure_revocations`는 공개별 최대 한 행의 추가 전용 철회다. trigger는 철회 issuer/subject가 원 공개의 신청자와 정확히 일치하고 철회 시각이 발급보다 빠르지 않은지 확인한다. 두 테이블의 UPDATE·DELETE는 불변 trigger와 runtime 권한 회수로 이중 차단한다.

이 두 테이블은 단일 작업공간 업무 테이블이 아니라 신청자 동의로 여러 활성 작업공간에서 이미 최소화된 동결 결과를 담으므로 `workspace_id`와 RLS를 사용하지 않는다. 심사자는 원본 업무 테이블을 조회하지 않고 지정 OIDC 신원·별도 token·유효기간·철회 검증을 통과한 스냅샷만 읽는다.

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
- `065_work_state_transition_guard`가 같은 허용 전이를 PostgreSQL에도 적용해 직접 SQL 역전을 차단한다.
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

### 4.4 라이선스

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> issued
    issued --> accepted
    draft --> revoked
    issued --> revoked
    accepted --> revoked
    revoked --> [*]
```

같은 상태 요청은 멱등 처리한다. Accepted 계약의 `scheduled`, `active`, `expired`는 저장 상태가 아니라 현재 시각과 유효기간으로 계산한다. 발급·수락·취소 때 상태와 수행 주체를 같은 트랜잭션에 저장하고 실제 변경에만 Outbox 이벤트를 추가한다.

갱신은 Accepted 최신 계약에서 새 Draft 행을 만들며 기존 행은 변경하지 않는다. 기본 기간은 직전 계약과 연속되고 각 행의 효력은 독립 평가된다.

## 5. 애플리케이션 매핑

| 데이터베이스 | API·도메인 |
| --- | --- |
| `workspace_id` | `workspaceId` |
| `work_id` | `workId` |
| `detection_id` | `detectionId` |
| `license_id` | `licenseId` |
| `renewed_from_license_id` | `renewedFromLicenseId` |
| `renewal_root_license_id` | `renewalRootLicenseId` |
| `valid_from`, `valid_until` | `validFrom`, `validUntil` ISO 8601 문자열 |
| `revision_number` | `revisionNumber` |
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
| 21 | `021_licenses` | 구조화 라이선스·허용 도메인, 작품 복합 외래 키·유효기간·감사 제약과 RLS |
| 22 | `022_license_outbox_aggregate` | Outbox aggregate CHECK에 `license` 추가 |
| 23 | `023_evidence_packages` | 서명 manifest, 사건·작품 연결, 불변성 trigger, RLS와 증거 Outbox aggregate |
| 24 | `024_case_captures` | URL별 캡처 버전·종결 결과·전이 trigger·RLS와 캡처 Outbox aggregate |
| 25 | `025_case_evidence_attachments` | 사건별 사용자 첨부 버전·격리/검사/불변 저장 상태·전이 trigger·RLS와 Outbox aggregate |
| 26 | `026_case_responses` | 대응 문서·추가 전용 리비전, 정확한 승인 전이·불변성 trigger·RLS와 Outbox aggregate |
| 27 | `027_license_documents` | 리비전별 불변 라이선스·작품 스냅샷, PDF SHA-256·렌더러 버전·UPDATE 차단·RLS와 Outbox aggregate |
| 28 | `028_workspace_deletion` | 작업공간 삭제 상태, 정책·객체 원장, 활성 요청 유일성·RLS, 재시도 결과와 Outbox aggregate |
| 29 | `029_case_response_deliveries` | 승인 리비전 발송 스냅샷, 공급자 이벤트·수신 응답 불변 원장, 전이 trigger·RLS와 Outbox aggregate |
| 30 | `030_work_provenance` | 작품 생성 주체·창작/공개 메타데이터, 추가 전용 리비전·RLS·Outbox 이벤트 |
| 31 | `031_work_provenance_revision_guard` | 현재 작품 메타데이터와 다음 리비전 스냅샷 일치 강제 |
| 32 | `032_license_templates` | 라이선스 템플릿·추가 전용 리비전, 계약 출처 FK·불변 trigger, RLS·Outbox aggregate |
| 33 | `033_notifications` | 사용자 알림 설정, 멱등 만료 알림·채널 전달 ledger, lease·불변 trigger·RLS와 Outbox aggregate |
| 34 | `034_license_renewals` | 기존 루트 백필, 자기 참조 갱신 체인·연속 리비전·불변 식별자 제약과 인덱스 |
| 35 | `035_license_acceptance_sessions` | 구매자 제한 토큰 해시·발급본·클릭랩 증적, 터미널 불변 trigger·RLS·활성 세션 유일성 |
| 36 | `036_monitoring_provider_billing_corrections` | 외부 요청 ID, 추가 전용 청구 정정 리비전·연속 체인·불변 trigger |
| 37 | `037_case_capture_types` | HTTP·browser capture type, renderer·dimensions shape 제약, 유형 조회 인덱스와 불변 trigger |
| 38 | `038_monitoring_provider_billing_imports` | 청구 export·행 원장, exact request-ID 매칭 FK, count 검증·불변 trigger와 RLS |
| 39 | `039_workspace_deletion_billing_sources` | 자동 fetch 원문 객체 원장·불변성·RLS, 삭제 저장소 종류와 import-before-call 정리 경계 |
| 40 | `040_monitoring_provider_billing_fetch_targets` | 다중 target 설정·secret 참조, 기간별 분산 claim·lease·실패 실행 원장과 RLS |
| 41 | `041_monitoring_provider_billing_import_count_guard_fix` | import·행 공용 deferred count trigger의 테이블별 식별자 안전 분기 보정 |
| 42 | `042_license_signature_envelopes` | 정확한 발급 문서 연결, 공급자 봉투·불변 webhook 이벤트·완료 증명, 전이 trigger와 RLS |
| 43 | `043_license_signature_artifact_archive` | 원본·완료 PDF와 인증서 WORM 객체 메타데이터, 객체 키 유일성·완전성 제약과 원본 불변 trigger |
| 44 | `044_workspace_deletion_due_claims` | 삭제 요청 worker claim·lease·due 인덱스와 전자서명 WORM 보존 객체 종류 |
| 45 | `045_workspace_deletion_backup_proofs` | AWS Backup 만료 상태·추가 전용 확인 증거·불변 trigger·RLS·분산 claim 원장 |
| 46 | `046_workspace_retention_expirations` | 사유별 보존 만료 스냅샷·작품/객체 최종 파기·불변 원장·RLS·분산 claim |
| 47 | `047_postgres_runtime_roles` | API·Worker·Scheduler runtime 구성 역할, DML/default privilege와 public schema CREATE 회수 |
| 48 | `048_audit_exports` | 감사 NDJSON export digest 원장·RLS·불변 trigger와 Outbox 감사 핵심 필드 보호 |
| 49 | `049_workspace_data_exports` | 전체 데이터 NDJSON digest·섹션 집계 원장, RLS·불변 trigger |
| 50 | `050_event_operations` | 발행/처리 완료 보존 인덱스와 불변 retention 실행 원장 |
| 51 | `051_case_response_delivery_webhook` | 작업공간·공급자·이벤트 멱등, canonical payload SHA-256과 불변 callback 원장 |
| 52 | `052_authenticated_case_captures` | 승인 로그인 browser 유형, 15분 승인·secret reference 소비 shape와 강화 불변 trigger |
| 53 | `053_workspace_email_invitations` | 이메일·비-Owner 역할·SHA-256 토큰·만료/수락 원장, RLS·터미널 전이 guard와 Outbox aggregate |
| 54 | `054_workspace_support_access` | Owner 승인 Support 주체·사유·만료/철회 원장, RLS·터미널 전이 guard와 Outbox aggregate |
| 55 | `055_workspace_retention_policies` | 작업공간별 추가 전용 보존 정책 revision, Owner 승인 감사·RLS·Outbox aggregate |
| 56 | `056_works_keyset` | 작품 목록의 `(workspace_id, updated_at DESC, id DESC)` native keyset covering index |
| 57 | `057_core_lists_keyset` | 탐지 전역·작품별 `(last_seen_at DESC, id DESC)`, 사건 `(updated_at DESC, id DESC)`, Vault 작품별 `(version_number ASC, id ASC)` native keyset 인덱스 |
| 58 | `058_case_details` | 사건 상대방·플랫폼 연락처, 종료 사유·결과·기록 주체/시각, 상세 타임라인 유형과 종료 기록 불변 trigger |
| 59 | `059_detection_notifications` | 신규 탐지 인앱·이메일 설정, 탐지·작품 알림 참조와 유형별 shape/FK/불변 제약 |
| 60 | `060_work_ai_disclosure` | AI 자기신고 구분·도구·과정·선언 주체/시각, 기존 리비전 백필과 리비전 guard 확장 |
| 61 | `061_vault_file_visibility` | 파일별 비공개·모니터링·공개 범위, 변경 주체/시각 감사 guard와 모니터링 후보 인덱스 |
| 62 | `062_work_monitoring_configuration` | 작품별 모니터링 활성·60~43,200분 주기, 변경 감사 guard와 스케줄 후보 인덱스 |
| 63 | `063_subscription_usage` | 작업공간 구독 entitlement·RLS, 동시 작품·저장량·최소 탐지 주기 trigger와 월 탐지 후보 한도 |
| 64 | `064_case_state_ledger_guard` | 사건 상태값·허용 전이·이벤트 shape CHECK, 현재 상태와 추가 전용 타임라인의 deferred 일치 검증 |
| 65 | `065_work_state_transition_guard` | 작품 `draft·active·archived` 허용 전이 trigger와 직접 SQL 역전 차단 |
| 66 | `066_subscription_revisions` | 구독 전체 스냅샷 리비전·공급자 webhook 멱등 원장, RLS·불변성과 현재값 일치 trigger |
| 67 | `067_subscription_outbox` | Outbox `subscription` aggregate와 적용된 구독 변경의 원자 이벤트 허용 |
| 68 | `068_case_capture_artifacts` | 캡처별 불변 artifact 원장, 기존 주 원본 backfill, 로그인 4종 집합·주 원장 일치 deferred guard와 RLS |
| 69 | `069_case_capture_artifact_guard` | 캡처 행 직접 완료의 artifact 원장 완전성 재검증과 runtime UPDATE·DELETE 권한 회수 보강 |
| 70 | `070_case_capture_operations` | S3 고아 정리의 cutoff·연속 cursor·분류 건수·실패를 보존하는 불변 실행 원장과 runtime 최소 권한 |
| 71 | `071_case_capture_operations_indexes` | 작업공간별 대기 캡처 최장 지연과 최근 성공·실패 집계를 위한 상태별 부분 인덱스 |
| 72 | `072_subject_activity_disclosures` | 신청자·지정 심사자·동의 버전·token hash를 가진 최소 사실 동결 스냅샷, 추가 전용 철회·금지 사용자 주장 key CHECK·runtime 최소 권한 |
| 73 | `073_evidence_ed25519` | 증거 패키지 서명 알고리즘을 HMAC·Ed25519로 확장하고 알고리즘별 서명 형식 CHECK 적용 |
| 74 | `074_case_response_inbound_email` | 공급자 RFC822 원본 증명·본문 parser 메타데이터·첨부 연결, 부분 유일 이벤트와 불변 trigger/FK |
| 75 | `075_workspace_email_invitation_deliveries` | 이메일 초대 공급자 전달 시도·실패/성공 전이, RLS·터미널 불변성과 API runtime 최소 권한 |
| 76 | `076_evidence_kms_ed25519` | 4KiB 초과 manifest도 지원하는 KMS Ed25519 도메인 분리 SHA-256 커밋 서명 형식 CHECK |
| 77 | `077_evidence_rfc3161_timestamp` | RFC 3161 TSA metadata·요청/응답 DER·SHA-256의 선택적 all-or-none 및 크기·시각 CHECK |
| 78 | `078_evidence_tsa_certificate_status` | TSA signer/issuer 인증서와 CRL/OCSP `good` 상태 증명의 선택적 JSON shape·8MiB 상한 CHECK |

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
- 작품 생성 주체·서버 등록 시각 변경과 메타데이터 리비전 누락·건너뛰기 차단
- 이전 작품 메타데이터 리비전 UPDATE와 교차 작업공간 조회 차단
- 다른 작업공간의 작품·라이선스·허용 도메인이 외래 키로 잘못 연결되지 않음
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
- 라이선스 조건·기간·도메인은 상태 전이 저장으로 덮어쓰지 않음
- 라이선스 갱신 루트·직전 계약·연속 리비전·동일 작품 연결과 체인 식별자 불변성
- 라이선스 리비전별 발급 문서 중복 저장과 발급 후 모든 행 변경 차단
- 라이선스 문서의 행 연결 정보·JSON 스냅샷·SHA-256 형식 일치 강제
- 같은 라이선스 리비전의 활성 구매자 세션 중복과 원문 토큰 저장 방지
- 구매자 수락의 발급 스냅샷·동의 증적·서명자·요청 환경 완전성과 터미널 불변성
- 같은 라이선스 리비전·종료 시각의 만료 알림 중복 생성 차단
- 같은 탐지·수신 주체의 신규 탐지 알림 중복 생성 차단과 유형별 참조 shape
- 알림 내용·읽음 시각과 완료된 채널 전달 결과의 불변성
- 이메일 전달 claim lease·시도 횟수·상태별 필드 일관성과 작업공간 RLS
- 작업공간당 활성 삭제 요청 하나와 상태별 시도·실패·완료 필드 일관성 강제
- 객체별 삭제/보존 결정과 시도 결과의 배타적 완전성 및 교차 작업공간 접근 차단
- 동일 정규화 탐지 키와 동일 탐지 기반 사건의 중복 저장 방지
- 잘못된 주요 상태값과 0 이하 발견 횟수 거부
- 작품 `draft → active|archived`, `active ↔ archived` 이외의 직접 SQL 상태 전이 차단
- 사건 타임라인의 1부터 연속된 결정적 순서, 허용 상태 전이와 현재 사건 상태·시각 일치
- 사건이 존재하는 동안 기존 타임라인 UPDATE·DELETE와 직접 SQL 상태 우회 차단
- 사건·URL별 캡처 버전 유일성과 성공·실패 결과의 배타적 완전성
- 캡처 요청 메타데이터와 종결 결과의 변경 차단
- 사건별 사용자 첨부 버전 유일성과 단계별 검사 결과 완전성
- 사용자 첨부 요청·검사 결과·불변 증거 key 변경 및 종결 상태 UPDATE 차단
- 대응 문서 승인 리비전 일치와 편집 시 승인 필드 제거 강제
- 이전 대응 리비전 UPDATE와 리비전 건너뛰기 차단
- 증거 manifest의 행 식별자·작업공간·사건·작품·스키마 연결 일치
- 증거 패키지의 SHA-256·알고리즘별 HMAC/Ed25519 형식, RFC 3161 원문/해시/시각 shape와 생성 후 UPDATE 차단
- 업무 변경과 Outbox 이벤트의 원자적 커밋
- Outbox 이벤트의 감사 핵심 payload·식별자·발생 시각 변경 차단과 발행 운영 필드만 갱신 허용
- 감사 export의 Workspace RLS, 요청 주체 원문 비저장, 파일 digest 원장 변경·삭제 차단
- 소비자 이름과 이벤트 ID 기준 완료 중복 차단
- 참조 중인 작품·탐지·사건의 우발적 삭제 제한

### 애플리케이션이 보장하는 항목

- 작품·사건 상태 전이의 도메인 선검증
- 활성 작품에만 탐지 결과 기록
- URL 정규화와 추적 파라미터 제거
- 일치 유형 강화 순서
- exact·명시적 하위 도메인 허용 규칙과 pending 탐지 자동 승인
- 의심 판정 이후에만 사건 생성
- 모든 업무 조회의 작업공간 조건
- OIDC subject의 Membership과 역할 권한 검사
- 모든 PostgreSQL 업무 트랜잭션의 로컬 `app.workspace_id` 설정
- 증거 manifest의 canonical JSON SHA-256·로컬 직접/KMS 도메인 분리 Ed25519·HMAC 서명, nonce·체인·imprint 검증 RFC 3161 시각 증명, 공개 JWK와 과거 키 회전 검증
- 증거 패키지 조회·다운로드 전 무결성 재검증
- 캡처 대상의 공개 IP 고정·리디렉션 재검증과 응답 제한
- 실제 저장 객체의 크기·Content-Type·SHA-256 검증
- 사용자 첨부 magic bytes·악성·제한 형식 검사와 검증된 파일만 manifest 포함
- 대응 문서 변경을 새 리비전으로 보존하고 승인된 정확한 리비전만 manifest 포함
- Outbox claim 임대, 발행 완료와 지수 백오프 재시도
- SQS 메시지 검증, 소비 claim과 완료 중복 건너뛰기
- 사용자별 만료·신규 탐지 알림 기본값, 독립 채널과 1~90일 설정 검증
- 만료 후보의 작업공간 멤버십 확인, 이메일 lease·지수 backoff 전달
- `detection.created`의 전체 작업공간 구성원 조회, 비활성 설정 건너뛰기와 URL 비노출

### 아직 구현되지 않은 항목

- handler의 외부 부수 효과와 Inbox 완료 기록을 하나의 데이터베이스 트랜잭션으로 묶는 것은 불가능하므로, 공급자 멱등 키·Inbox claim과 업무별 원자 저장으로 보상한다.

## 8. 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [감사 이벤트 내보내기](./audit-export.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [시스템 아키텍처](./system-architecture.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [라이선스 만료 예정 알림](./license-expiration-notifications.md)
- [Vault 업로드·무결성](./vault-upload.md)
- [서명 증거 manifest와 PDF 패키지](./evidence-packages.md)
- [사건 공개 URL 캡처](./case-url-capture.md)
- [사건 사용자 제출 증거 첨부](./case-evidence-attachments.md)
- [사건 대응 문서 초안과 승인](./case-response-drafts.md)
