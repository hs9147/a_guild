# 모니터링 실행 이력과 운영 요약

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-07-29 |
| 원장 | PostgreSQL `monitoring_runs` |
| 접근 권한 | Workspace `read` |

## 1. 목적

최초·이벤트·주기 탐지가 남긴 실행 원장을 작업공간 사용자가 조회할 수 있게 한다. API는 공급자 호출 원문이나 자격 증명을 노출하지 않고, 제한된 상태·오류 코드와 운영 집계만 반환한다.

## 2. API

| 메서드 | 경로 | 역할 |
| --- | --- | --- |
| `GET` | `/v1/monitoring/runs` | 최근 실행 이력 조회 |
| `GET` | `/v1/monitoring/runs/summary` | 같은 기간의 상태·처리량·실행시간 집계 |

두 API 모두 `x-workspace-id`가 필요하다. OIDC 모드에서는 Workspace Membership의 `read` 권한도 검사하므로 Viewer 이상 역할이 조회할 수 있다. PostgreSQL 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다.

공통 query:

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `from` | 아니오 | ISO 8601 조회 시작 시각, 기본값은 종료 시각 24시간 전 |
| `to` | 아니오 | ISO 8601 조회 종료 시각, 기본값은 현재 시각 |
| `workId` | 아니오 | 특정 작품으로 제한 |
| `provider` | 아니오 | 특정 공급자 식별자로 제한 |

이력 API는 `status=running|completed|skipped|failed`와 `limit`도 받는다. `limit` 기본값은 50, 최대값은 200이다. 결과는 `startedAt DESC, id DESC` 순서이며 현재 응답의 `nextCursor`는 `null`이다.

예:

```bash
curl \
  -H 'authorization: Bearer {accessToken}' \
  -H 'x-workspace-id: {workspaceId}' \
  'http://127.0.0.1:4000/v1/monitoring/runs?workId={workId}&status=failed&limit=50'
```

```bash
curl \
  -H 'authorization: Bearer {accessToken}' \
  -H 'x-workspace-id: {workspaceId}' \
  'http://127.0.0.1:4000/v1/monitoring/runs/summary?provider=google-cloud-vision-web-v1'
```

## 3. 상태와 집계 의미

| 상태 | 의미 |
| --- | --- |
| `running` | lease를 보유한 실행 중 시도 |
| `completed` | 공급자 응답을 받고 탐지 결과 저장까지 완료 |
| `skipped` | 비활성 작품, 파생본 부재·미지원 등 정책상 호출 제외 |
| `failed` | 공급자·저장·lease 처리 중 실패 |

요약 응답:

- `statusCounts`: 상태별 실행 수
- `matchesReceived`: 완료 실행이 공급자에서 받은 결과 수 합계
- `recorded`: 정규화·중복 병합 뒤 기록한 결과 수 합계
- `averageDurationMs`: `finishedAt`이 있는 완료·제외·실패 실행의 평균 소요시간
- `period`: 실제 적용한 정규화된 시작·종료 시각

`skipped`는 정책상 정상 제외이므로 실패율에 합산하지 않는다. API는 해석이 섞인 단일 성공률 대신 원시 상태 수를 제공한다. 진행 중 행은 종료 시각이 없어 평균 실행시간에서 제외한다.

## 4. 저장소와 성능

PostgreSQL 조회는 항상 `workspace_id` 조건과 RLS 안에서 수행한다. `017_monitoring_run_history` 마이그레이션은 최근 실행 정렬을 위한 `(workspace_id, started_at DESC, id DESC)` 인덱스를 추가한다. 인메모리 조회 어댑터도 같은 필터·정렬·집계 의미를 사용해 API 테스트와 로컬 개발의 계약을 맞춘다.

## 5. 의도적으로 제외한 값

현재 원장은 공급자 호출 단계, billable unit, 통화별 단가와 공급자 요청 ID를 저장하지 않는다. 따라서 API는 비용이나 과금 호출 수를 추정하지 않는다. 비용 지표를 추가하려면 먼저 다음 값을 실행 원장 또는 별도 사용량 원장에 원자적으로 기록해야 한다.

1. 공급자 요청 시작·수락 여부와 안정적인 요청 식별자
2. 공급자가 정의한 과금 단위와 수량
3. 단가 버전, 통화와 적용 시점
4. lease 회수로 반복된 실제 외부 호출 여부

## 6. 남은 운영 과제

- cursor 기반 페이지네이션
- 공급자 사용량 원장과 검증 가능한 비용 집계
- 시간 구간별 latency percentile과 공급자 health
- 장기 원장 보존·파티셔닝 정책
- 운영 대시보드와 임계치 경보
