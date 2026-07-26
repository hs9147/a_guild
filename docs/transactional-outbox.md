# Transactional Outbox 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-07-26 |
| 상태 | PostgreSQL Outbox, SQS 발행·소비와 Inbox 멱등 처리 완료 |
| 마이그레이션 | `003_transactional_outbox`, `004_event_inbox` |
| 발행 어댑터 | 로컬 JSON Lines, 운영용 Amazon SQS |

## 목적

업무 데이터 변경과 후속 이벤트 기록을 같은 PostgreSQL 트랜잭션으로 커밋한다. API 요청이 성공했는데 이벤트가 사라지거나, 업무 저장이 롤백됐는데 이벤트만 전달되는 문제를 방지한다.

```mermaid
sequenceDiagram
    participant API
    participant Domain
    participant PostgreSQL
    participant Worker
    participant Publisher

    API->>Domain: 업무 명령
    Domain->>PostgreSQL: 업무 스냅샷 + 이벤트
    PostgreSQL->>PostgreSQL: 같은 트랜잭션으로 COMMIT
    Worker->>PostgreSQL: 미발행 이벤트 claim
    Worker->>Publisher: 이벤트 발행
    alt 성공
        Worker->>PostgreSQL: published_at 기록
    else 일시 실패
        Worker->>PostgreSQL: 오류와 다음 재시도 시각 기록
    end
```

## 구현 이벤트

| 이벤트 | 발생 조건 | 주요 payload |
| --- | --- | --- |
| `work.created` | Draft 작품 생성 | `status` |
| `work.activated` | 작품 활성화 | `fromStatus`, `toStatus` |
| `work.archived` | 작품 보관 | `fromStatus`, `toStatus` |
| `vault.file.quarantined` | 업로드 객체의 크기·MIME·SHA-256 검증 완료 | `workId`, `fileKind` |
| `detection.created` | 최초 탐지 저장 | `workId`, `provider`, `matchType`, `occurrenceCount` |
| `detection.seen` | 정규화 키가 같은 탐지 재발견 | `workId`, `provider`, `matchType`, `occurrenceCount` |
| `detection.reviewed` | 사용자 판정 | `workId`, `reviewStatus` |
| `case.created` | 의심 탐지를 사건으로 전환 | `workId`, `detectionId`, `status` |
| `case.status.changed` | 사건 상태 전이 | `workId`, `fromStatus`, `toStatus` |

이벤트에는 사용자 메모, 작품 제목과 발견 URL을 넣지 않는다. 후속 소비자가 필요하면 `workspaceId`, aggregate 유형과 ID로 권한을 확인한 뒤 원본 데이터를 조회한다.

## 원자성 경계

도메인 서비스가 aggregate와 이벤트를 저장소의 단일 `save` 호출에 전달한다. PostgreSQL 작품·Vault·탐지·사건 저장소는 다음 작업을 하나의 트랜잭션으로 실행한다.

1. 업무 레코드 insert 또는 update
2. 사건이면 신규 타임라인 이벤트 insert
3. Outbox 이벤트 insert
4. commit

중간 SQL이 실패하면 전체 트랜잭션이 rollback된다. 인메모리 저장소는 개발 폴백이므로 이벤트를 영속화하거나 발행하지 않는다.

## claim과 재시도

`PostgresOutboxRepository`는 발행 가능한 행을 `FOR UPDATE SKIP LOCKED`로 선택하고 작업자 ID와 임대 만료 시각을 기록한다. 여러 작업자가 동시에 실행되어도 같은 시점에 같은 행을 claim하지 않는다.

- claim 시 `attempts` 증가
- 성공 시 `published_at` 기록 및 claim 해제
- 실패 시 `last_error`, `available_at` 기록 및 claim 해제
- 재시도 지연: `baseDelay × 2^(attempts-1)`, 최대 지연 상한 적용
- 작업자가 중단되면 `claimed_until` 이후 다른 작업자가 다시 claim

전달 의미는 at-least-once이다. 발행 성공 후 완료 기록 전에 작업자가 중단될 수 있으므로 소비자는 이벤트 `id`로 중복을 제거한다.

## Worker 실행

`DATABASE_URL`이 있을 때 Worker가 시작 시 마이그레이션을 적용하고 Outbox polling을 시작한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm start:worker
```

| 환경 변수 | 기본값 | 역할 |
| --- | ---: | --- |
| `WORKER_POLL_INTERVAL_MS` | `1000` | poll 간격 |
| `OUTBOX_WORKER_ID` | `worker-{pid}` | claim 소유자 |
| `OUTBOX_BATCH_SIZE` | `50` | 한 번에 claim할 최대 행 |
| `OUTBOX_LEASE_DURATION_MS` | `30000` | claim 임대 시간 |
| `OUTBOX_RETRY_BASE_DELAY_MS` | `1000` | 첫 재시도 지연 |
| `OUTBOX_MAX_RETRY_DELAY_MS` | `900000` | 재시도 최대 지연 |
| `OUTBOX_QUEUE_URL` | 없음 | 설정 시 SQS publisher 활성화 |
| `AWS_REGION` | SDK 설정 체인 | SQS 리전 |
| `OUTBOX_SQS_ENDPOINT` | AWS 기본 endpoint | LocalStack 등 호환 endpoint |
| `INBOX_QUEUE_URL` | 없음 | 설정 시 SQS consumer 활성화 |
| `INBOX_CONSUMER_NAME` | `artist-guild-worker` | 멱등 처리 소비자 이름 |
| `INBOX_LEASE_DURATION_MS` | `60000` | 처리 claim 임대 시간 |
| `INBOX_MAX_MESSAGES` | `10` | receive당 최대 메시지 |
| `INBOX_WAIT_TIME_SECONDS` | `20` | SQS long polling 시간 |
| `INBOX_SQS_ENDPOINT` | AWS 기본 endpoint | 소비용 호환 endpoint |

`OUTBOX_QUEUE_URL`이 없으면 `JsonLineOutboxPublisher`가 이벤트를 표준 출력으로 발행한다. URL이 있으면 AWS SDK v3 기반 `SqsOutboxPublisher`를 선택한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
OUTBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
pnpm start:worker
```

SQS 메시지 본문은 버전이 포함된 Outbox 이벤트 JSON이다. `eventId`, `eventType`, `eventVersion`, `workspaceId`, `aggregateType`을 message attribute로 함께 보낸다.

FIFO queue URL이 `.fifo`로 끝나면 이벤트 ID 기반 `MessageDeduplicationId`와 aggregate 기반 `MessageGroupId`를 SHA-256 키로 생성한다. FIFO 중복 제거 구간 이후의 재전달 가능성은 남으므로 소비자는 이벤트 ID 멱등 처리를 구현해야 한다.

Worker 실행 역할에는 발행 queue의 `sqs:SendMessage`와 소비 queue의 `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:GetQueueAttributes` 권한이 필요하다. 장기 access key를 환경 변수나 저장소에 넣지 않고 배포 환경의 IAM role을 사용한다.

## SQS와 DLQ 배포

[`deploy/aws/sqs-outbox.yaml`](../deploy/aws/sqs-outbox.yaml)은 다음 리소스를 정의한다.

- 서버 측 암호화를 사용하는 표준 SQS queue
- 14일 보존하는 dead-letter queue
- 소비 실패 5회 이후 DLQ로 보내는 redrive policy
- 20초 long polling과 60초 visibility timeout

```bash
aws cloudformation deploy \
  --template-file deploy/aws/sqs-outbox.yaml \
  --stack-name artist-guild-events-dev \
  --parameter-overrides EnvironmentName=dev
```

Outbox publisher 자체의 SQS 전송 실패는 PostgreSQL `available_at` 기반으로 재시도한다. SQS 전송 성공 후 소비자가 처리하지 못한 메시지는 source queue의 redrive policy에 따라 DLQ로 이동한다. 두 재시도 계층은 서로 다른 실패 구간을 담당한다.

## Inbox 멱등 소비

`INBOX_QUEUE_URL`을 설정하면 Worker가 SQS long polling과 메시지 삭제 루프를 함께 시작한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
INBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
pnpm start:worker
```

소비 순서:

1. JSON 본문과 이벤트 유형·버전·시각·payload를 검증한다.
2. `(consumer_name, event_id)` receipt를 claim한다.
3. 새 이벤트면 handler를 실행하고 `completed`로 기록한다.
4. 이미 완료된 이벤트면 handler를 건너뛴다.
5. 처리 또는 완료 중복 메시지만 SQS에서 삭제한다.
6. 처리 중 충돌, 잘못된 메시지와 handler 실패는 삭제하지 않아 SQS 재시도·DLQ 대상으로 남긴다.

현재 Worker handler는 검증된 통합 이벤트를 구조화 로그로 기록하는 기본 경계다. 후속 업무 handler는 같은 `IdempotentEventConsumer`에 연결한다.

Inbox receipt는 정상적인 완료 후 중복 전달을 차단한다. handler의 외부 부수 효과와 `completed` 기록 사이에 프로세스가 중단되는 경우까지 exactly-once로 만들지는 않으므로, 외부 API 호출도 공급자 멱등 키로 보호해야 한다.

## 검증

- Dispatcher 성공·실패 혼합 처리
- 시도 횟수 기반 지수 백오프
- 표준·FIFO SQS 명령과 message attribute
- SQS 오류를 Dispatcher 재시도로 전파
- 유효 메시지 처리·삭제와 완료 중복 건너뛰기
- 처리 중·실패·잘못된 메시지의 SQS 잔류
- 실제 PostgreSQL에 핵심 흐름 이벤트 7개 원자 저장
- Vault 격리 상태와 `vault.file.quarantined` 이벤트 원자 저장
- 이벤트 claim과 `published_at` 완료 기록
- Outbox insert 실패 시 aggregate insert도 rollback
- PostgreSQL Inbox가 같은 이벤트의 handler를 소비자별 한 번만 실행
- 기존 도메인, API, Memory 저장소 회귀 테스트

## 다음 단계

1. 업무별 통합 이벤트 handler
2. 외부 공급자 멱등 키와 처리 상태 연결
3. Outbox·Inbox 완료 행 보존·정리 정책
4. DLQ redrive 운영 명령과 권한 자동화
5. 메트릭과 미발행·미처리 이벤트 지연 알림

참고: [AWS SDK v3 `SendMessageCommand`](https://docs.aws.amazon.com/goto/SdkForJavaScriptV3/sqs-2012-11-05/SendMessage), [Amazon SQS DLQ](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)
