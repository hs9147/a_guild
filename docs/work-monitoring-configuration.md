# 작품별 모니터링 설정

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.1 |
| 기준일 | 2026-10-03 |
| 신규 작품 기본값 | 비활성, 저장 주기 1,440분(매일) |
| 허용 범위 | 60~43,200분 |

## 정책

작품마다 정기 모니터링 활성 여부와 실행 간격을 독립적으로 설정한다. 설정은 작품의 창작 출처·AI 자기신고 리비전과 분리된 운영 정보이며, 변경해도 `currentRevisionNumber`를 증가시키지 않는다.

신규 작품은 등록 요청의 `monitoring`을 사용하고 생략하면 비활성으로 등록한다. 독립 창작 기록만으로 시작할 수 있으며 아래 예처럼 명시적으로 켠 경우에만 정기 이미지 모니터링을 사용한다. 주기는 구독 한도도 충족해야 한다. Migration `080_work_media_credits`는 기존 작품의 활성 여부·주기를 변경하지 않는다. 음악·영상 작품을 등록해도 오디오/영상 탐지가 제공되는 것은 아니다.

```json
{
  "title": "봄의 초상",
  "monitoring": {
    "enabled": true,
    "intervalMinutes": 360
  }
}
```

기존 작품의 설정 변경 API:

```http
PATCH /v1/works/{workId}/monitoring
content-type: application/json

{"enabled":false,"intervalMinutes":1440}
```

`intervalMinutes`는 비활성 상태에서도 보존되므로 다시 활성화할 때 마지막 주기를 그대로 사용할 수 있다. 같은 값의 반복 요청은 멱등이며 변경 감사 시각·주체와 Outbox 이벤트를 추가하지 않는다.

## 스케줄 후보

PostgreSQL 후보 조회는 다음을 모두 만족해야 한다.

- 작품 상태가 `active`
- `monitoring_enabled = true`
- `monitoring` 또는 `public` 범위의 `available` 파생본 존재
- 최근 성공·정책 제외 실행이 작품별 `monitoring_interval_minutes`보다 오래됨
- 유효한 실행 lease나 실패 재시도 지연이 없음

Scheduler는 작품별 간격 window로 `scheduled:{window}` 멱등 키를 만든다. `MONITORING_INTERVAL_MS`는 이전 후보 구현이나 별도 repository가 간격을 반환하지 않을 때만 사용하는 호환 기본값이다. 후보 조회 tick은 `SCHEDULER_INTERVAL_MS`로 제어한다.

## 저장과 감사

`works`는 활성 여부, 분 단위 간격, 마지막 변경 주체·시각을 저장한다. 실제 변경은 `work.monitoring.configured` 이벤트와 같은 트랜잭션에 기록한다. PostgreSQL trigger는 설정을 바꾸지 않은 감사 필드 조작, 감사 시각 역행, 범위를 벗어난 간격과 비어 있는 주체를 거부한다.
