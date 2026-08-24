# 신규 탐지 알림

| 항목 | 내용 |
| --- | --- |
| 구현 상태 | 작업공간 구성원별 인앱·이메일 설정, 멱등 이벤트 소비, 전달 원장과 운영 UI 완료 |
| 이벤트 | `detection.created` |
| 소비자 | Inbox Worker |
| 데이터베이스 | migration `059_detection_notifications` |

## 동작

최초 탐지가 탐지 레코드와 `detection.created` Outbox 이벤트를 한 트랜잭션에 저장한다. 이벤트가 Inbox Worker에 도착하면 Worker는 이벤트의 `workspaceId`와 탐지 ID로 현재 탐지·작품·작업공간 Membership을 조회한다. 각 구성원은 자신의 설정에 따라 인앱, 이메일, 둘 다 또는 알림 없음으로 처리된다.

기본값은 신규 탐지 인앱 활성·이메일 비활성이다. 이메일을 켜려면 유효한 개인 수신 주소가 필요하다. 라이선스 만료 채널과 신규 탐지 채널은 독립적으로 설정하지만 이메일 주소는 공유한다.

## 멱등성과 개인정보

알림 멱등 키는 `detection-created:{detectionId}:{recipientSubject}` 형태다. `(workspace_id, dedupe_key)` 유일 제약으로 같은 이벤트가 다시 전달되거나 receipt 완료 전에 Worker가 중단돼도 구성원별 알림은 하나만 남는다. 전달 레코드는 알림당 채널 하나만 허용한다.

Outbox payload에는 `detectionId`, `workId`, 알림 유형만 저장한다. 발견 URL, 작품명, 사용자 이메일은 이벤트에 넣지 않는다. 알림 본문도 작품명과 정규화 도메인만 포함하며 발견 URL은 복제하지 않는다. 알림·설정·전달 테이블은 FORCE RLS로 작업공간을 격리하고 API는 인증 subject 본인의 알림만 조회·읽음 처리한다.

## API

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET` | `/v1/notification-preferences/me` | 내 만료·신규 탐지 채널과 이메일 조회 |
| `PUT` | `/v1/notification-preferences/me` | `detectionCreatedInApp`, `detectionCreatedEmail` 포함 설정 변경 |
| `GET` | `/v1/notifications` | 내 알림과 채널 전달 상태 조회 |
| `POST` | `/v1/notifications/{notificationId}/read` | 내 알림 최초 읽음 시각 멱등 기록 |

## 운영 조건

탐지 알림 생성에는 Outbox publisher와 `INBOX_QUEUE_URL`을 사용하는 Worker consumer가 필요하다. 이메일 전달은 별도 polling 경계이며 `NOTIFICATION_EMAIL_PROVIDER_URL`이 없으면 실행되지 않는다. 공급자 호출은 HTTPS, 선택적 bearer token, lease, 제한 시도와 지수형 backoff를 사용한다. 인앱 알림은 공급자 설정 없이 생성 즉시 `sent`로 기록된다.

검증 범위는 구성원별 채널 설정, 비활성 구성원 건너뛰기, 중복 이벤트 재처리, URL 비노출, PostgreSQL 복합 외래 키·shape·불변 trigger와 이메일 pending 원장을 포함한다.
