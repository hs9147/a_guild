# Artist Guild 작업공간 보존 정책 기반 삭제

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.3 |
| 기준일 | 2026-08-11 |
| 구현 상태 | 소유자 확인·7일 유예·정책 스냅샷·객체 삭제·DB 정리·법적 보존 예외·재시도 원장 완료 |

## 1. 안전 원칙

작업공간 삭제는 단일 `DELETE` 요청으로 즉시 실행하지 않는다.

1. 현재 Owner가 작업공간 ID를 정확히 재입력한다.
2. 서버가 `workspace-deletion-v1` 정책으로 작품과 객체 목록을 고정한다.
3. 작업공간을 `pending_deletion`으로 전환해 일반 업무 API를 차단한다.
4. 7일 유예 기간에는 Owner가 요청을 취소할 수 있다.
5. 실행 직전에 데이터와 보존 예외가 최초 스냅샷과 같은지 다시 검사한다.
6. 삭제 대상 객체를 저장소별로 멱등 삭제하고 성공을 원장에 기록한다.
7. 비보존 업무 행과 Membership을 제거하고 작업공간을 `deleted` tombstone으로 만든다.

삭제 요청에는 인증 subject 원문을 저장하지 않고 정규화 subject의 SHA-256만 보존한다. Outbox payload에도 작품명, 파일명, 객체 key 또는 개인정보를 넣지 않는다.

## 2. 보존 예외

다음 자료와 연결된 작품·객체는 작업공간 접근을 제거한 뒤에도 정책 예외로 보존한다.

| 사유 코드 | 조건 | 목적 |
| --- | --- | --- |
| `evidence_package` | 불변 증거 패키지가 존재 | 분쟁·증거 무결성 유지 |
| `license_document` | 불변 라이선스 발급 문서가 존재 | 발급 계약 기록 유지 |
| `accepted_or_issued_license` | Issued 또는 Accepted 라이선스가 존재 | 계약상 보존 검토 |

한 작품에 여러 사유가 있으면 위 표의 우선순위로 대표 사유를 기록한다. 사건 첨부의 임시 upload/quarantine 객체는 보존 작품과 연결돼도 삭제하고, 검증을 통과한 불변 evidence 객체만 보존한다.

보존 예외는 삭제를 조용히 생략하지 않는다. API 응답의 `retentionExceptions`와 `inventory`가 보존 작품·객체 수를 명시한다. 구체적인 법정 기간 종료 뒤 예외 자료를 파기하는 후속 정책은 아직 별도 승인 작업이 필요하다.

## 3. 상태와 재시도

```mermaid
stateDiagram-v2
    [*] --> scheduled
    scheduled --> cancelled
    scheduled --> executing
    executing --> completed
    executing --> failed
    failed --> executing
    failed --> cancelled
```

객체 항목은 `pending → deleted` 또는 `pending/failed → failed/deleted`로 진행한다. 이미 `deleted`인 항목은 재실행에서 건너뛴다. S3 `DeleteObject`는 존재하지 않는 key에도 성공하므로 DB 기록 전 장애가 발생해도 안전하게 다시 요청할 수 있다.

저장소 설정이 없거나 삭제가 실패하면 요청은 `failed`에 남고 DB 업무 행을 지우지 않는다. 일부 객체가 이미 삭제됐더라도 다음 실행은 완료 항목을 건너뛰고 남은 항목부터 재개한다. 예약 뒤 객체·작품·보존 사유가 달라지면 실행을 차단하며, Owner가 취소 후 새 정책 스냅샷을 확인해야 한다.

## 4. API

모든 경로는 인증 subject를 사용하며 생성·목록·취소·실행은 현재 Owner만 허용한다. 완료 뒤 Membership이 없어도 최초 요청자는 개별 요청 결과를 조회할 수 있다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests` | 삭제 요청 이력과 정책 집계 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests` | ID 재입력 확인과 유예 예약 |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}` | 상태·시도·예외·실패 원인 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/cancel` | 예약 또는 실패 요청 취소 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/execute` | 유예 종료 뒤 멱등 실행·재실행 |

현재 실행 API는 운영 작업자나 Owner가 명시적으로 호출한다. due 요청을 자동 claim하는 전용 Worker poller는 후속 운영 자동화 범위다.

## 5. 저장소와 데이터베이스

마이그레이션 `028_workspace_deletion`은 다음을 추가한다.

- `workspaces.status`, `deletion_request_id`, `deleted_at`
- `workspace_deletion_requests`: 정책·집계·시도·실패·완료 원장
- `workspace_deletion_objects`: 내부 key별 저장소·삭제/보존 결정·시도 결과
- 한 작업공간의 활성 요청 하나만 허용하는 부분 유일 인덱스
- due 요청 인덱스와 두 원장 테이블의 `ENABLE/FORCE RLS`
- `workspace_deletion` Outbox aggregate

지원 저장소 종류는 `vault_source`, `vault_public`, `case_capture`, `case_evidence`, `monitoring_billing_source`다. 마이그레이션 `039_workspace_deletion_billing_sources`가 마지막 종류를 허용한다. 운영 PostgreSQL 모드에서는 해당 객체가 존재하는 모든 저장소가 구성되어야 한다. 누락된 저장소를 인메모리로 대체하지 않고 실행을 실패시킨다.

예약 fetch로 보관한 청구 원문은 작품 하나에 귀속되지 않는 작업공간 범위 자료이므로 `monitoring_provider_billing_sources`에 PUT 완료가 기록된 객체 key만 삭제 inventory에 포함한다. 수동 import처럼 source 원장이 없는 자료에는 존재하지 않는 객체 삭제를 요구하지 않는다. 완료 트랜잭션은 청구 fetch 실행·설정을 먼저 제거하고 청구 import·행·source 원장을 공급자 호출보다 먼저 제거한 뒤 비보존 사건·라이선스·모니터링·Vault·탐지·작품 행을 외래 키 순서대로 정리하고, 전역 허용 목록과 Membership을 삭제한다. 보존 작품은 데이터베이스에 남지만 Membership 제거와 `deleted` 상태 검사로 제품 API 접근이 차단된다.

## 6. 이벤트

- `workspace.deletion.requested`
- `workspace.deletion.started`
- `workspace.deletion.failed`
- `workspace.deletion.cancelled`
- `workspace.deletion.completed`

요청/시작/실패/완료 상태와 Outbox 이벤트는 같은 PostgreSQL 트랜잭션에 저장한다.

## 7. 운영 한계와 후속 과제

- 자동 due-request Worker claim과 운영자 재처리 화면
- 법률 검토로 확정한 사유별 보존 만료일과 최종 예외 파기
- OIDC 공급자 계정 자체 삭제 또는 연결 해지
- 백업 순환 만료·S3 versioned object delete marker까지 포함한 완료 증명
- 강화 인증/MFA 확인과 별도 Owner 승인 정책

현재 `completedAt`은 주 저장소와 운영 데이터베이스 정리가 끝난 시각이다. 백업과 객체 버전의 물리 파기 시점까지 의미하지 않으며, 백업 만료 정책은 별도로 사용자에게 고지해야 한다.
