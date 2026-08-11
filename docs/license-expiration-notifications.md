# 라이선스 만료 예정 알림

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.1 |
| 기준일 | 2026-08-08 |
| 구현 상태 | 사용자 설정, 인앱 알림, 이메일 전달 원장·HTTP 공급자, scheduler·갱신 해소 상태 완료 |

## 1. 동작 범위

수락된 라이선스가 사용자별 사전 알림 기간 안으로 들어오면 작품의 등록 주체에게 `license_expiring` 알림을 생성한다. 설정을 저장하지 않은 사용자의 기본값은 인앱 알림 활성, 이메일 비활성, 14일 전이다. 사전 알림 기간은 1~90일이며 이메일은 주소를 저장하고 명시적으로 활성화해야 한다.

알림 멱등 키는 라이선스 ID, 라이선스 리비전과 종료 시각으로 만든다. scheduler가 반복 실행되거나 여러 프로세스가 같은 후보를 처리해도 `(workspace_id, dedupe_key)` 유일성으로 같은 만료 시점의 알림은 하나만 남는다. 취소됐거나 이미 만료된 라이선스, 작업공간에서 탈퇴한 작품 등록 주체, 두 채널을 모두 끈 사용자는 후보에서 제외한다.

알림 대상보다 높은 갱신 리비전에 수락 기록이 생기면 조회 응답에 `resolution: { type: "license_renewed", at, licenseId }`를 제공한다. `at`은 최초 수락된 후속 리비전의 수락 시각이고 `licenseId`는 그 계약 ID다. 이 값은 불변 갱신 체인과 수락 감사 필드에서 계산하므로 알림 내용·읽음·전달 원장을 수정하지 않으며, 후속 계약이 나중에 취소돼도 이미 완료된 갱신 이력은 유지한다.

## 2. API

모든 API는 `x-workspace-id`와 현재 인증 주체의 작업공간 `read` 권한을 요구한다. 설정과 알림은 현재 주체 자신의 데이터만 읽거나 변경할 수 있다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/v1/notification-preferences/me` | 저장값 또는 안전한 기본 설정 조회 |
| `PUT` | `/v1/notification-preferences/me` | 이메일, 채널, 사전 알림 일수 변경 |
| `GET` | `/v1/notifications?limit=...` | 내 알림 최신순 조회, 최대 200개 |
| `POST` | `/v1/notifications/{notificationId}/read` | 읽음 시각을 한 번만 기록 |

인앱 delivery는 알림 생성 트랜잭션에서 즉시 `sent`가 된다. 이메일 delivery는 `pending`으로 생성되고 Worker가 공급자에 제출한 뒤 `sent`, 실패하면 `failed`와 다음 재시도 시각을 기록한다.

목록과 읽음 처리 응답은 갱신 해소 상태를 함께 계산한다. Draft·Issued 후속 계약만 있으면 아직 해소되지 않으며, 후속 리비전이 한 번이라도 Accepted가 된 뒤부터 `resolution`이 포함된다.

## 3. 실행 설정

만료 후보 생성은 Scheduler에서 명시적으로 활성화한다. 모니터링 scheduler를 사용하지 않는 경우 `JOB_QUEUE_URL`은 필요하지 않다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
LICENSE_EXPIRY_NOTIFICATIONS_ENABLED=true \
LICENSE_EXPIRY_NOTIFICATION_BATCH_SIZE=100 \
SCHEDULER_INTERVAL_MS=60000 \
pnpm start:scheduler
```

이메일 공급자는 Worker에 HTTPS JSON endpoint로 연결한다. URL을 설정하지 않으면 외부 호출하지 않고 이메일 delivery를 `pending`으로 보존한다. 인앱 알림은 공급자 설정과 무관하게 제공된다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
NOTIFICATION_EMAIL_PROVIDER_URL=https://mailer.example/v1/send \
NOTIFICATION_EMAIL_PROVIDER_AUTH_TOKEN=replace-with-secret \
pnpm start:worker
```

요청 body는 `to`, `subject`, `body`, `workspaceId`, `notificationId`, `idempotencyKey`를 포함한다. 공급자는 다음 JSON을 반환해야 한다.

```json
{
  "providerMessageId": "provider-message-id",
  "sentAt": "2026-08-08T00:00:00.000Z"
}
```

운영 환경은 HTTPS만 허용한다. 응답 본문과 이메일 주소는 오류 로그에 출력하지 않는다.

## 4. 전달 신뢰성과 개인정보

- 이메일 claim은 PostgreSQL `FOR UPDATE SKIP LOCKED`와 만료 lease를 사용한다.
- 실패는 지수 backoff 후 최대 시도 횟수까지 다시 claim한다.
- `notification.created`, `notification.read`, `notification.delivery.sent`, `notification.delivery.failed`를 업무 변경과 같은 트랜잭션의 Outbox에 기록한다.
- 알림 본문에는 구매자 이메일을 넣지 않는다.
- 작업공간 삭제 완료 시 알림·delivery·사용자 설정을 모두 제거한다.
- 알림 내용과 전송 완료 delivery는 PostgreSQL trigger로 변경을 차단한다.
- 갱신 해소 상태는 라이선스 루트·리비전·`accepted_at`을 한 번의 작업공간 격리 조회로 계산한다.
- RLS는 작업공간을 격리하고, API는 그 안에서 현재 수신 주체를 추가로 제한한다.

## 5. 남은 확장

- 공급자 webhook 기반 실제 도달·반송 상태
- 알림 템플릿 버전과 다국어 렌더링
- 커서 페이지네이션과 일괄 읽음
