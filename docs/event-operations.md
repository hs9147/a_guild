# Outbox·Inbox 보존과 지연 관측성

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-13 |
| 상태 | 제한 배치 보존 처리·불변 실행 원장·작업공간별 지연/실패 경보 완료 |
| 마이그레이션 | `050_event_operations` |

`GET /v1/operations/events/status`는 Owner·Admin의 `manage_audit` 권한으로 현재 작업공간의 Outbox 대기·실패·보존된 발행 완료 건수, Inbox 처리 중·실패·완료 건수, 최대 시도 횟수와 가장 오래된 미완료 레코드의 지연을 반환한다. 응답은 `no-store`이며 기본 5분을 넘으면 `warning`, 30분을 넘으면 `critical`이다. 실패 레코드가 하나라도 있으면 최소 `warning`이다. 임계치는 `EVENT_WARNING_DELAY_MS`, `EVENT_CRITICAL_DELAY_MS`로 설정한다.

Worker의 보존 작업은 다음 안전 조건을 적용한다.

- Outbox는 `published_at`이 보존 기준보다 오래됐고 현재 claim되지 않은 행만 삭제한다.
- Inbox는 `completed`이며 `processed_at`이 기준보다 오래된 행만 삭제한다.
- 미발행 Outbox와 `processing|failed` Inbox는 삭제하지 않는다.
- 각 테이블을 기본 1,000개 제한 배치와 `FOR UPDATE SKIP LOCKED`로 정리한다.
- 기본 보존은 Outbox 2,555일, Inbox 90일이며 환경 변수로 명시적으로 조정한다.
- 실행별 cutoff·삭제 건수·완료 시각을 `event_retention_runs`에 추가하고 UPDATE·DELETE를 차단한다.

운영 작업대는 상태, Outbox 대기, Inbox 처리 중, 실패 합계와 최고 지연을 표시한다. Worker는 `event_retention_completed|event_retention_failed` 구조화 로그를 남긴다.
