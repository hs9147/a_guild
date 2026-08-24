# PostgreSQL 영속화 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-13 |
| 대상 | Workspace·삭제 원장, Membership, 작품 출처·리비전, Vault, 탐지, 사건, 캡처, 사용자 증거 첨부, 대응 문서·발송·수신, 라이선스 템플릿·갱신·발급 문서·클릭랩·외부 전자서명·만료 알림, 증거 패키지, Outbox, Inbox, RLS |
| 드라이버 | node-postgres |
| 로컬 버전 | PostgreSQL 17 |

컬럼·관계·제약조건의 전체 데이터 사전은 [데이터베이스 스키마](./database-schema.md)를 참고한다.

## 구성

API는 `DATABASE_URL` 유무에 따라 저장소를 선택한다.

- 설정됨: 개발 환경은 migration 후, 운영 환경은 별도 migration 단계 검증 후 PostgreSQL 저장소 사용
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
- 작품 생성 주체·서버 등록 시각은 변경할 수 없고 메타데이터 변경은 전체 스냅샷 리비전과 `work.metadata.revised` 이벤트를 같은 트랜잭션에 저장한다.
- PostgreSQL trigger는 다음 번호의 리비전 스냅샷과 현재 작품 값의 일치를 검사해 직접 SQL 우회를 차단한다.
- Workspace와 최초 Owner Membership은 하나의 트랜잭션으로 저장한다.
- Membership은 `(workspace_id, subject)`로 역할을 하나만 유지한다.
- 탐지는 `workspace_id + dedupe_key` 유일성 제약으로 중복 저장을 방지한다.
- 사건은 `workspace_id + detection_id` 유일성 제약으로 중복 전환을 방지한다.
- 작품·탐지·사건 연결은 작업공간 식별자를 포함한 복합 외래 키로 보호한다.
- 사건 타임라인은 별도 테이블에 추가하고 사건별 순번을 유일하게 유지한다.
- 사건 상태 전이와 이벤트 shape는 CHECK로 제한하고, deferred trigger가 사건 현재 상태·시각과 연속 타임라인을 커밋 시점에 대조한다. 사건이 존재하는 동안 타임라인 UPDATE·DELETE는 차단한다.
- 업무 레코드와 Outbox 이벤트는 같은 데이터베이스 트랜잭션으로 저장한다.
- 소비자별 이벤트 receipt는 완료된 중복 메시지의 handler 재실행을 막는다.
- 작품·탐지·사건 삭제는 기본적으로 제한하고, 사건 타임라인만 사건 삭제에 종속한다.
- 업무 저장소는 트랜잭션마다 `app.workspace_id`를 설정하고 PostgreSQL RLS를 통과해야 한다.
- Vault 파일 상태와 격리·악성 검사 결과 이벤트는 한 트랜잭션으로 저장한다.
- Vault source 승격·파생본 메타데이터와 `available` 이벤트를 원자 저장하고, 기록 뒤 trigger로 무결성 필드 변경을 차단한다.
- 사건 사용자 첨부의 버전 할당·격리·악성/형식 검사·불변 저장과 각 이벤트를 단계별 단일 트랜잭션으로 보존한다.
- 사건 대응 문서의 다음 리비전 추가·승인 전이와 Outbox 이벤트를 원자 저장하고 이전 리비전 UPDATE를 차단한다.
- 승인 대응 발송은 정확한 승인 리비전을 복제해 고정하고, 공급자 결과·수신 event ID를 원자 확보한 뒤 상태·RFC822 증명·첨부 연결·Outbox를 저장한다.
- 라이선스 리비전별 문서 스냅샷·렌더러 버전·PDF SHA-256과 생성 이벤트를 원자 저장하고 모든 문서 UPDATE를 차단한다.
- 라이선스 갱신은 루트·직전 계약·연속 리비전을 자기 참조 제약과 trigger로 검증하며 기존 계약을 변경하지 않는다.
- 구매자 수락 세션은 원문 토큰 대신 SHA-256, 정확한 `issued` 스냅샷·해시와 버전 고정 클릭랩 증적을 보존한다. 세션 완료와 라이선스 수락·Outbox를 한 트랜잭션으로 저장하고 terminal 행 변경을 차단한다.
- 외부 전자서명 봉투는 정확한 라이선스 리비전·불변 PDF와 공급자 봉투를 결합한다. HMAC 검증 이벤트를 추가 전용으로 남기고 완료 증명·조건부 라이선스 수락·Outbox를 한 트랜잭션으로 저장한다.
- 만료 알림은 라이선스·리비전·종료 시각 기반 멱등 키로 생성하고 인앱·이메일 전달, 읽음·성공·실패 Outbox를 원자 저장한다.
- 이메일 전달은 due 시각, 만료 lease, `FOR UPDATE SKIP LOCKED`로 동시 Worker의 중복 제출을 차단한다.
- 삭제 정책·객체 원장은 재시도 상태를 보존하고 완료 트랜잭션에서 비보존 행·Membership 정리, Workspace tombstone과 Outbox 이벤트를 함께 커밋한다.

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
14. `014_monitoring_runs`: 작품별 탐지 실행 ledger와 RLS
15. `015_monitoring_run_concurrency`: 작품·공급자 단일 running claim
16. `016_monitoring_allowlist`: 작업공간·작품 허용 도메인과 RLS
17. `017_monitoring_run_history`: 최근 실행 조회 인덱스
18. `018_monitoring_provider_calls`: 공급자 요청 단위 원장과 RLS
19. `019_monitoring_provider_pricing`: 호출 시점 단가 스냅샷
20. `020_monitoring_provider_billing`: 불변 청구 대조 원장과 RLS
21. `021_licenses`: 구조화 라이선스·허용 도메인·상태 감사와 RLS
22. `022_license_outbox_aggregate`: 라이선스 Outbox aggregate 제약
23. `023_evidence_packages`: 서명 manifest, 불변성 trigger, 사건 조회 인덱스, RLS와 증거 Outbox aggregate
24. `024_case_captures`: URL별 캡처 버전, 종결 상태 제약·불변 전이 trigger, RLS와 캡처 Outbox aggregate
25. `025_case_evidence_attachments`: 사건별 첨부 버전, 격리·검사·불변 저장 제약과 전이 trigger, RLS·Outbox aggregate
26. `026_case_responses`: 대응 문서·불변 리비전, 정확한 승인 전이 trigger, RLS·Outbox aggregate
27. `027_license_documents`: 라이선스·작품 불변 발급 스냅샷, PDF SHA-256·렌더러 버전, UPDATE 차단, RLS·Outbox aggregate
28. `028_workspace_deletion`: 작업공간 삭제 상태, 정책·객체 실행 원장, 활성 요청 유일성, RLS와 삭제 Outbox aggregate
29. `029_case_response_deliveries`: 승인 리비전 발송, 공급자 결과 멱등 원장, 불변 수신 응답, 전이 trigger·RLS와 Outbox aggregate
30. `030_work_provenance`: 작품 생성 주체·창작/공개 메타데이터, 추가 전용 리비전·RLS와 Outbox 이벤트
31. `031_work_provenance_revision_guard`: 현재 작품 메타데이터 변경에 대응하는 정확한 다음 리비전 스냅샷 강제
32. `032_license_templates`: 템플릿 현재값·추가 전용 리비전, 라이선스 출처 FK·불변 trigger, RLS와 Outbox aggregate
33. `033_notifications`: 사용자 알림 설정, 멱등 만료 알림·채널 전달 원장, claim lease·불변 trigger·RLS와 Outbox aggregate
34. `034_license_renewals`: 기존 계약 루트 백필, 갱신 자기 참조·연속 리비전·체인 식별자 불변 제약
35. `035_license_acceptance_sessions`: 제한 토큰 해시, 발급본·클릭랩 증적, 활성 세션 유일성·전이 trigger·RLS
36. `036_monitoring_provider_billing_corrections`: 외부 공급자 요청 ID와 추가 전용 청구 정정 리비전·연속 체인·불변 trigger
37. `037_case_capture_types`: HTTP·browser capture type, renderer·dimensions shape 제약, 유형 인덱스와 불변 trigger
38. `038_monitoring_provider_billing_imports`: 청구 export·행 원장, exact request-ID 매칭 FK, count 검증·불변 trigger와 RLS
39. `039_workspace_deletion_billing_sources`: 자동 fetch 원문 객체 원장·불변성·RLS, 삭제 저장소 종류와 import-before-call 정리 경계
40. `040_monitoring_provider_billing_fetch_targets`: 다중 target 설정·secret 참조, 기간별 claim·lease·실패 실행 이력과 RLS
41. `041_monitoring_provider_billing_import_count_guard_fix`: import·행 deferred count trigger의 테이블별 식별자 분기 보정
42. `042_license_signature_envelopes`: 정확한 발급 문서 연결, 공급자 봉투·불변 webhook 이벤트·완료 증명·전이 trigger와 RLS
43. `043_license_signature_artifact_archive`: 원본·완료 PDF와 인증서 WORM 객체 참조, 메타데이터 완전성·객체 키 유일성·원본 불변성
44. `044_workspace_deletion_due_claims`: 작업공간 삭제 분산 claim·lease·실패/중단 재개 due 인덱스와 전자서명 보존 객체 종류
45. `045_workspace_deletion_backup_proofs`: AWS Backup 복구 지점 만료 증명과 추가 전용 확인 원장
46. `046_workspace_retention_expirations`: 승인 정책 기반 보존 예외 만료·객체/업무 최종 파기 원장
47. `047_postgres_runtime_roles`: API·Worker·Scheduler NOLOGIN 구성 역할, DML/default privilege와 schema CREATE 회수
48. `048_audit_exports`: Workspace 감사 NDJSON export digest 원장·RLS·불변 trigger와 Outbox 감사 핵심 필드 보호
49. `049_workspace_data_exports`: 작업공간 전체 NDJSON export digest·섹션 집계 불변 원장과 RLS
50. `050_event_operations`: Outbox·Inbox 보존 인덱스, 제한 배치 정리와 불변 실행 원장
51. `051_case_response_delivery_webhook`: 대응 발송 공급자 event 멱등·payload hash 불변 원장
52. `052_authenticated_case_captures`: 승인 로그인 캡처, 승인 수명·secret reference 소비 제약
53. `053_workspace_email_invitations`: 이메일 초대 token hash·만료·수락 원장과 RLS
54. `054_workspace_support_access`: Owner 승인 Support 임시 접근·만료·철회 원장과 RLS
55. `055_workspace_retention_policies`: 작업공간 보존 정책 추가 전용 리비전과 승인 감사
56. `056_works_keyset`: 작품 목록 native keyset 인덱스
57. `057_core_lists_keyset`: 탐지·사건·Vault 목록 native keyset 인덱스
58. `058_case_details`: 사건 상대방 정보·종료 기록과 불변 상태 원장
59. `059_detection_notifications`: 신규 탐지 알림 설정·참조·불변 제약
60. `060_work_ai_disclosure`: 작품·전체 메타데이터 리비전의 AI 자기신고, 선언 감사와 리비전 guard
61. `061_vault_file_visibility`: Vault 파일별 비공개·모니터링·공개 범위와 변경 감사
62. `062_work_monitoring_configuration`: 작품별 탐지 활성·주기와 변경 감사
63. `063_subscription_usage`: Free entitlement와 작품·저장량·탐지 주기·월 실행 한도
64. `064_case_state_ledger_guard`: 사건 허용 전이, 이벤트 shape와 현재 상태·추가 전용 타임라인 일치 강제
65. `065_work_state_transition_guard`: 작품 허용 상태 전이와 직접 SQL 역전 차단
66. `066_subscription_revisions`: 구독 전체 entitlement 리비전, 공급자 webhook 멱등·stale 원장과 현재값 guard
67. `067_subscription_outbox`: 적용 구독 변경의 `subscription.changed` Transactional Outbox aggregate
68. `068_case_capture_artifacts`: snapshot·screenshot·DOM·응답 헤더·PDF 불변 원장, 로그인 4종 완전성·주 캡처 일치 guard와 RLS
69. `069_case_capture_artifact_guard`: 직접 SQL 캡처 완료의 artifact 원장 완전성 deferred guard와 runtime 수정·삭제 권한 회수 보강
70. `070_case_capture_operations`: 캡처 S3 고아 객체 정리 cursor·분류 집계·실패 불변 원장
71. `071_case_capture_operations_indexes`: 대기 캡처 지연·최근 성공/실패 운영 부분 인덱스
72. `072_subject_activity_disclosures`: 지정 심사자용 최소 활동 사실·token hash·추가 전용 철회 원장
73. `073_evidence_ed25519`: 증거 패키지 HMAC·Ed25519 알고리즘과 서명 형식 제약
74. `074_case_response_inbound_email`: 공급자 수신 RFC822 원본 증명, MIME 본문 출처·첨부 연결과 불변성·멱등 제약
75. `075_workspace_email_invitation_deliveries`: 초대 전달 시도 번호·공급자 결과/실패, 단일 처리 중 시도·RLS·불변 전이 제약
76. `076_evidence_kms_ed25519`: KMS용 도메인 분리 SHA-256 커밋 Ed25519 알고리즘과 64바이트 서명 형식 제약
77. `077_evidence_rfc3161_timestamp`: 독립 TSA commitment·정책·serial·생성/검증 시각과 DER 요청/응답 원문·SHA-256 all-or-none 제약
78. `078_evidence_tsa_certificate_status`: TSA signer/issuer와 CRL/OCSP 장기 상태 증명의 불변 JSONB shape·크기 제약

## 로컬 실행

```bash
docker compose up -d postgres
```

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm db:migrate
```

개발 환경에서는 API·Worker·Scheduler 시작 시 같은 마이그레이션이 자동 적용된다. 운영 애플리케이션은 `RUN_DATABASE_MIGRATIONS=true`를 명시해도 시작을 거부한다. 배포 단계에서 `MIGRATION_DATABASE_URL`로 migration을 실행하고 runtime LOGIN 역할에는 각 component NOLOGIN 역할만 부여한다.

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

통합 테스트는 핵심 권리 흐름, 작품 출처 리비전·직접 SQL 우회 차단, Outbox·Inbox, Workspace·Membership에 더해 Vault·사건 첨부 검사, 대응 문서 리비전·승인·공급자 수신 RFC822 증명·첨부 연결·중복 webhook·불변 원장, 라이선스 PDF·구매자 제한 수락 동시성, 외부 전자서명 완료·라이선스 원자 수락, 정책 삭제의 계약 보존·비보존 행 정리·tombstone·이벤트 round trip과 RLS 교차 테넌트 차단을 검증한다.

## RLS 런타임 요구사항

모든 작업공간 업무 테이블(`works`, `work_metadata_revisions`, `vault_files`, `licenses`, `license_templates`, `license_template_revisions`, `license_documents`, `license_acceptance_sessions`, `license_signature_envelopes`, `license_signature_envelope_events`, `detections`, 사건·증거 테이블 등)에 RLS가 활성화되어 있다. 각 저장소는 `BEGIN` 직후 다음 값을 트랜잭션 로컬로 설정한다.

```sql
SELECT set_config('app.workspace_id', $1, true);
```

운영 연결 역할은 SUPERUSER, `BYPASSRLS`, CREATEDB, CREATEROLE, REPLICATION 또는 public schema CREATE 권한이 없어야 한다. production API·Worker·Scheduler는 시작 시 이를 검사하고 `DATABASE_EXPECTED_RUNTIME_ROLE`과 실제 역할도 비교한다. 스키마 소유·마이그레이션 계정과 component별 runtime LOGIN 계정을 분리한다. 로컬 Docker 기본 계정은 superuser이므로 통합 테스트가 047의 별도 비-superuser 구성 역할로 전환해 DML과 schema CREATE 거부를 검증한다.

## 남은 운영 과제

1. 운영 배포 파이프라인에서 migration 전용 역할의 실패·롤백 rehearsal 자동화
2. 대규모 테이블 기준 RLS·부분 인덱스 실행 계획과 vacuum 임계치 검증

## 관련 문서

- [구현 현황](./implementation-skeleton.md)
- [데이터베이스 스키마](./database-schema.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [작품 창작 출처와 메타데이터 리비전](./work-provenance.md)
- [Transactional Outbox](./transactional-outbox.md)
- [PostgreSQL 백업·복구 운영](./postgres-backup-restore.md)
- [감사 이벤트 내보내기](./audit-export.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./vault-upload.md)
- [Vault 악성 파일 검사](./vault-malware-scanning.md)
- [Vault 불변 원본·공개 파생본](./vault-publication.md)
- [라이선스 구매자 제한 수락 세션](./license-acceptance-sessions.md)
