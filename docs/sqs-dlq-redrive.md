# SQS DLQ 점검·재처리

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-13 |
| 방식 | AWS SQS native message move task |
| 안전 경계 | 명시적 DLQ ARN, 시작/취소 확인 값, 초당 1~500개 제한 |

## 사전 점검

redrive는 원인을 고친 뒤에만 시작한다. 다음을 먼저 확인한다.

1. CloudWatch의 DLQ 유입 시작 시각과 메시지 수
2. 표본 메시지의 schema version·event type·실패 로그
3. consumer 배포 버전과 외부 공급자·DB·객체 저장소 상태
4. Inbox 멱등 receipt가 부분 성공 재실행을 안전하게 막는지
5. 원본 queue 처리량과 redrive rate가 정상 트래픽을 압도하지 않는지

## 상태 조회

```bash
AWS_REGION=ap-northeast-2 \
DLQ_SOURCE_ARN='arn:aws:sqs:ap-northeast-2:123456789012:artist-guild-dlq' \
pnpm dlq:redrive status
```

## 시작

기본 rate는 초당 10개다. destination을 비우면 queue redrive policy의 원본 queue를 사용한다.

```bash
AWS_REGION=ap-northeast-2 \
DLQ_SOURCE_ARN='arn:aws:sqs:ap-northeast-2:123456789012:artist-guild-dlq' \
DLQ_REDRIVE_MAX_MESSAGES_PER_SECOND=10 \
DLQ_REDRIVE_CONFIRM=REDRIVE \
pnpm dlq:redrive start
```

다른 queue로 격리 이동할 때만 `DLQ_DESTINATION_ARN`을 명시한다. 실행 결과의 task handle, 시작자, 원인 incident, source/destination ARN, rate와 시각을 운영 감사 기록에 남긴다.

## 취소

오류율 상승, downstream 장애 또는 잘못된 destination이 확인되면 즉시 취소한다.

```bash
DLQ_REDRIVE_TASK_HANDLE='...' \
DLQ_REDRIVE_CONFIRM=CANCEL \
pnpm dlq:redrive cancel
```

취소는 이미 이동된 메시지를 되돌리지 않는다. status의 이동 수와 원본/DLQ 잔량을 함께 확인한다.

## IAM

운영 명령 역할에는 대상 범위로 제한한 다음 권한만 부여한다.

- `sqs:StartMessageMoveTask`
- `sqs:ListMessageMoveTasks`
- `sqs:CancelMessageMoveTask`
- source DLQ의 `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:GetQueueAttributes`
- destination queue의 `sqs:SendMessage`

애플리케이션 runtime 역할에는 redrive 관리 권한을 부여하지 않는다.
