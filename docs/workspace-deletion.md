# Artist Guild 작업공간 보존 정책 기반 삭제

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.7 |
| 기준일 | 2026-08-20 |
| 구현 상태 | 소유자 확인·7일 유예·분산 due claim·S3 전체 버전 삭제·DB 정리·법적 보존 예외·AWS Backup 만료 증명·정책 기반 최종 파기 완료 |

## 1. 안전 원칙

작업공간 삭제는 단일 `DELETE` 요청으로 즉시 실행하지 않는다.

1. 현재 Owner가 작업공간 ID를 정확히 재입력한다.
2. 서버가 `workspace-deletion-v1` 정책으로 작품과 객체 목록을 고정한다.
3. 작업공간을 `pending_deletion`으로 전환해 일반 업무 API를 차단한다.
4. 7일 유예 기간에는 Owner가 요청을 취소할 수 있다.
5. 실행 직전에 데이터와 보존 예외가 최초 스냅샷과 같은지 다시 검사한다.
6. 삭제 대상 객체를 저장소별로 멱등 삭제하고 성공을 원장에 기록한다.
7. 비보존 업무 행과 Membership을 제거하고 작업공간을 `deleted` tombstone으로 만든다.
8. 설정된 AWS Backup vault에서 삭제 완료 경계 이전 복구 지점이 모두 사라질 때까지 확인하고 별도 증명 상태를 `verified`로 닫는다.

삭제 요청에는 인증 subject 원문을 저장하지 않고 정규화 subject의 SHA-256만 보존한다. Outbox payload에도 작품명, 파일명, 객체 key 또는 개인정보를 넣지 않는다.

## 2. 보존 예외

다음 자료와 연결된 작품·객체는 작업공간 접근을 제거한 뒤에도 정책 예외로 보존한다.

| 사유 코드 | 조건 | 목적 |
| --- | --- | --- |
| `evidence_package` | 불변 증거 패키지가 존재 | 분쟁·증거 무결성 유지 |
| `license_document` | 불변 라이선스 발급 문서가 존재 | 발급 계약 기록 유지 |
| `accepted_or_issued_license` | Issued 또는 Accepted 라이선스가 존재 | 계약상 보존 검토 |

한 작품에 여러 사유가 있으면 위 표의 우선순위로 대표 사유를 기록한다. 사건 첨부의 임시 upload/quarantine 객체는 보존 작품과 연결돼도 삭제하고, 검증을 통과한 불변 evidence 객체만 보존한다.

보존 예외는 삭제를 조용히 생략하지 않는다. API 응답의 `retentionExceptions`와 `inventory`가 보존 작품·객체 수를 명시한다. Scheduler가 정책을 등록한 뒤에는 `retentionExpiration`이 전체·대기·실행·실패·완료 작품 수와 다음 만료 시각을 제공한다.

최종 보존 기간은 코드 기본값으로 추정하지 않는다. `WORKSPACE_RETENTION_EXPIRATION_ENABLED=true`일 때 정책 버전과 다음 세 일수가 모두 있어야 Scheduler가 시작된다.

Owner는 운영 콘솔 또는 `GET/POST /v1/workspaces/{workspaceId}/retention-policies`에서 정책 이력을 조회하고 새 리비전을 승인할 수 있다. 승인은 최근 강화 인증과 작업공간 ID 재입력, 변경 사유를 요구하며 기존 리비전은 수정·삭제할 수 없다. Scheduler가 삭제된 작업공간의 최초 만료 스냅샷을 만들 때 최신 작업공간 승인 정책을 우선 사용하고, 승인 정책이 없을 때만 배포 환경의 기본 정책을 사용한다.

- `WORKSPACE_RETENTION_ACTIVE_LICENSE_DAYS`: Issued/Accepted 라이선스의 `validUntil`과 발급·수락 시각 중 늦은 시각 기준
- `WORKSPACE_RETENTION_EVIDENCE_PACKAGE_DAYS`: 작품의 마지막 증거 패키지 생성 시각 기준
- `WORKSPACE_RETENTION_LICENSE_DOCUMENT_DAYS`: 작품의 마지막 불변 라이선스 문서 생성 시각 기준

여러 사유가 겹치면 각 사유 만료일 중 가장 늦은 시각까지 보존한다. 정책 버전·사유별 만료일·최종 `retainedUntil`은 작품별 원장에 고정되며 이후 환경 변수 변경이 기존 스냅샷을 소급 변경하지 않는다.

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

객체 항목은 `pending → deleted` 또는 `pending/failed → failed/deleted`로 진행한다. 이미 `deleted`인 항목은 재실행에서 건너뛴다. S3 adapter는 정확히 일치하는 key의 모든 object version과 delete marker를 `ListObjectVersions`로 열거해 `DeleteObjects`로 제거하고, 다시 열거해 부재를 확인한다. versioning이 없는 bucket은 멱등 `DeleteObject`로 처리한다. Object Lock 보존 객체는 inventory에서 `retain`으로 분리하므로 이 파기 경계를 통과하지 않는다.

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

Owner 수동 실행 API와 별도로 Scheduler는 `WORKSPACE_DELETION_SCHEDULER_ENABLED=true`일 때 due 요청을 자동 실행한다. 044 claim lease와 `FOR UPDATE SKIP LOCKED`가 여러 Scheduler의 중복 획득을 막고, 실패 요청은 기본 15분 뒤 재시도한다. claim 뒤 프로세스가 중단된 `executing` 요청은 기본 1시간 lease 만료 뒤 이미 삭제한 객체를 건너뛰며 재개한다.

## 5. 저장소와 데이터베이스

마이그레이션 `028_workspace_deletion`은 다음을 추가한다.

- `workspaces.status`, `deletion_request_id`, `deleted_at`
- `workspace_deletion_requests`: 정책·집계·시도·실패·완료 원장
- `workspace_deletion_objects`: 내부 key별 저장소·삭제/보존 결정·시도 결과
- 한 작업공간의 활성 요청 하나만 허용하는 부분 유일 인덱스
- due 요청 인덱스와 두 원장 테이블의 `ENABLE/FORCE RLS`
- `workspace_deletion` Outbox aggregate

지원 저장소 종류는 `vault_source`, `vault_public`, `case_capture`, `case_evidence`, `monitoring_billing_source`, `license_signature_artifact`다. `case_capture` inventory는 주 캡처뿐 아니라 snapshot·screenshot·DOM·응답 헤더·PDF artifact object key를 모두 포함한다. 039는 청구 원문을, 044는 전자서명 WORM 산출물과 due claim을 추가한다. 전자서명 산출물은 불변 라이선스 문서 보존 사유로 `retain`만 되며 삭제 store를 호출하지 않는다. 운영 PostgreSQL 모드에서는 삭제 대상 객체가 존재하는 모든 저장소가 구성되어야 한다. 누락된 저장소를 인메모리로 대체하지 않고 실행을 실패시킨다.

예약 fetch로 보관한 청구 원문은 작품 하나에 귀속되지 않는 작업공간 범위 자료이므로 `monitoring_provider_billing_sources`에 PUT 완료가 기록된 객체 key만 삭제 inventory에 포함한다. 수동 import처럼 source 원장이 없는 자료에는 존재하지 않는 객체 삭제를 요구하지 않는다. 완료 트랜잭션은 청구 fetch 실행·설정을 먼저 제거하고 청구 import·행·source 원장을 공급자 호출보다 먼저 제거한 뒤 비보존 사건·라이선스·모니터링·Vault·탐지·작품 행을 외래 키 순서대로 정리하고, 전역 허용 목록과 Membership을 삭제한다. 보존 작품은 데이터베이스에 남지만 Membership 제거와 `deleted` 상태 검사로 제품 API 접근이 차단된다.

## 6. 이벤트

- `workspace.deletion.requested`
- `workspace.deletion.started`
- `workspace.deletion.failed`
- `workspace.deletion.cancelled`
- `workspace.deletion.completed`
- `workspace.deletion.backup.verified`
- `workspace.retention.expiration.completed`

요청/시작/실패/완료 상태와 Outbox 이벤트는 같은 PostgreSQL 트랜잭션에 저장한다.

## 7. 백업 파기 증명

`completedAt`은 운영 PostgreSQL 정리와 삭제 대상 S3 key의 현재 객체·이전 version·delete marker 제거가 끝난 시각이다. 이 시각에 백업 원장은 `backupDeletionProof.status=pending`으로 시작한다.

Scheduler는 `WORKSPACE_DELETION_BACKUP_VAULT_NAMES`의 각 AWS Backup vault를 조회한다. `WORKSPACE_DELETION_BACKUP_RESOURCE_ARNS`가 있으면 vault·resource 조합만, 없으면 vault 전체를 검사한다. `boundaryAt=completedAt` 이전 또는 같은 시각에 생성되어 아직 API 조회에 나타나는 복구 지점은 모두 차단 지점이다. `DELETING`이나 `EXPIRED` 상태를 추정해 조기 완료하지 않고 목록에서 실제로 사라질 때까지 기다린다. 이후 생성된 복구 지점은 삭제 커밋 뒤 상태를 담으므로 차단하지 않는다.

각 확인은 `workspace_deletion_backup_checks`에 추가 전용으로 저장한다. DB trigger는 UPDATE·DELETE를 거부한다. vault 이름, resource ARN과 recovery point ARN 원문은 저장하거나 API로 반환하지 않고 SHA-256 참조와 canonical evidence SHA-256만 남긴다. 현재 상태는 다음과 같다.

- `pending`: 아직 확인하지 않았거나 경계 이전 복구 지점이 남음
- `failed`: AWS API·권한·응답 검증 실패, 증명을 만들지 않고 재시도
- `verified`: 구성된 모든 범위에서 차단 복구 지점 0개를 실제 확인

운영 작업공간 삭제를 활성화한 production Scheduler는 `WORKSPACE_DELETION_BACKUP_PROOF_ENABLED=true`가 아니면 시작을 거부한다. 실행 역할에는 대상 범위의 `backup:ListRecoveryPointsByBackupVault`, 삭제 대상 S3 bucket의 `s3:ListBucketVersions`, `s3:DeleteObject`, `s3:DeleteObjectVersion` 권한이 필요하다. AWS Backup 밖의 RDS automated backup/PITR 또는 별도 복제본이 있다면 해당 복구 경계를 AWS Backup 범위에 포함하거나 별도 verifier를 추가하기 전에는 전체 백업 파기 완료로 고지하면 안 된다.

## 8. 보존 예외 최종 파기

Scheduler는 삭제된 작업공간에 남은 작품을 조회해 `workspace_retention_expirations`와 객체 inventory를 생성한다. 만료 전에는 claim하지 않는다. 만료 뒤에는 작품별 고유 fencing token으로 claim하고 다음 순서를 지킨다.

1. Vault source·public derivative, 사건 캡처·증거, 전자서명 원본·완료 PDF·인증서의 모든 S3 version과 delete marker를 제거한다.
2. 객체별 성공·실패를 원장에 기록한다.
3. 모든 객체가 `deleted`일 때만 증거 패키지, 라이선스 문서·전자서명, 사건·라이선스·탐지·Vault와 작품 행을 외래 키 순서로 제거한다.
4. 작품별 만료 원장을 `completed`로 닫고 Outbox 이벤트를 같은 트랜잭션에 저장한다.

S3 Object Lock COMPLIANCE 기간이 정책 만료보다 길면 삭제 오류를 기록하고 업무 행은 유지한다. 잠금이 실제로 끝난 후 재시도하므로 WORM을 우회하지 않는다. 완료 만료 원장과 `deleted` 객체 원장은 UPDATE·DELETE trigger로 변경할 수 없다. 수동 API는 보존 기간을 우회할 수 있으므로 제공하지 않는다.

## 9. 운영 한계와 후속 과제

- 운영자 재처리·claim 관찰 화면
- 법률 검토로 확정한 사유별 기간과 정책 버전의 배포 승인
- OIDC 공급자 계정 자체 삭제 또는 연결 해지
- 강화 인증/MFA 확인과 별도 Owner 승인 정책

실행기는 구현됐지만 실제 일수는 법률·운영 승인 전에는 비활성 상태로 둔다. 백업 만료 기간, 최종 파기 정책과 각 증명 시각의 의미는 사용자에게 별도로 고지해야 한다.
