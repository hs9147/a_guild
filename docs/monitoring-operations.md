# 모니터링 실행 이력과 운영 요약

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.4 |
| 기준일 | 2026-08-08 |
| 원장 | PostgreSQL `monitoring_runs` |
| 접근 권한 | Workspace `read` |

## 1. 목적

최초·이벤트·주기 탐지가 남긴 실행 원장을 작업공간 사용자가 조회할 수 있게 한다. API는 공급자 호출 원문이나 자격 증명을 노출하지 않고, 제한된 상태·오류 코드와 운영 집계만 반환한다.

## 2. API

| 메서드 | 경로 | 역할 |
| --- | --- | --- |
| `GET` | `/v1/monitoring/runs` | 최근 실행 이력 조회 |
| `GET` | `/v1/monitoring/runs/summary` | 같은 기간의 상태·처리량·실행시간 집계 |
| `GET` | `/v1/monitoring/provider-calls` | 최근 공급자 호출과 청구 대조 상태 조회 |
| `PUT` | `/v1/monitoring/provider-calls/{callId}/billing` | 호출의 청구 여부·확정 금액 대조 |
| `GET` | `/v1/monitoring/provider-calls/{callId}/billing` | 최신순 청구 대조·정정 리비전 조회 |
| `POST` | `/v1/monitoring/provider-calls/{callId}/billing/corrections` | 기존 결과를 보존하는 청구 정정 리비전 추가 |

모든 API는 `x-workspace-id`가 필요하다. OIDC 모드에서 조회는 Workspace Membership의 `read` 권한이 필요하므로 Viewer 이상 역할이 사용할 수 있다. 최초 청구 대조와 정정 기록은 별도 `manage_billing` 권한이 있는 Owner와 Admin만 가능하다. 정정 `POST`는 최대 200자의 `Idempotency-Key` header가 필수다. PostgreSQL 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다.

공통 query:

| 이름 | 필수 | 설명 |
| --- | --- | --- |
| `from` | 아니오 | ISO 8601 조회 시작 시각, 기본값은 종료 시각 24시간 전 |
| `to` | 아니오 | ISO 8601 조회 종료 시각, 기본값은 현재 시각 |
| `workId` | 아니오 | 특정 작품으로 제한 |
| `provider` | 아니오 | 특정 공급자 식별자로 제한 |
| `providerRequestId` | 아니오 | 공급자 호출 조회에서 외부 요청 식별자로 제한 |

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
- `providerCalls`: 요청 시도 상태, 요청 단위 합계, 종료된 요청의 평균시간, 설정 단가 기반 추정 비용과 운영자 확정 청구 집계
- `period`: 실제 적용한 정규화된 시작·종료 시각

`skipped`는 정책상 정상 제외이므로 실패율에 합산하지 않는다. API는 해석이 섞인 단일 성공률 대신 원시 상태 수를 제공한다. 진행 중 행은 종료 시각이 없어 평균 실행시간에서 제외한다.

## 4. 저장소와 성능

PostgreSQL 조회는 항상 `workspace_id` 조건과 RLS 안에서 수행한다. `017_monitoring_run_history` 마이그레이션은 최근 실행 정렬을 위한 `(workspace_id, started_at DESC, id DESC)` 인덱스를 추가한다. `018_monitoring_provider_calls`는 실행별 공급자 요청 시도와 요청 단위를 별도 원장에 저장하고, `019_monitoring_provider_pricing`은 호출 시점 단가 스냅샷을 추가한다. `020_monitoring_provider_billing`은 최초 청구 대조와 수행 주체를 보존한다. `036_monitoring_provider_billing_corrections`는 공급자 요청 식별자와 추가 전용 정정 리비전·불변 trigger를 추가한다. 인메모리 조회 어댑터도 같은 실행 필터·정렬 의미를 사용한다.

## 5. 공급자 요청 단위

Worker는 공급자 adapter를 호출하기 전에 `monitoring_provider_calls`에 다음 값을 기록한다.

- 실행·작품·작업공간·공급자 식별자
- 공급자 기능을 나타내는 `unitType`
- 논리 요청의 `requestedUnits`
- 선택적 `pricingVersion`, ISO 4217 형식 통화와 단위당 `unitPriceMicros`
- `started`, `succeeded`, `failed` 상태와 제한 오류 코드
- adapter가 제공한 선택적 외부 `providerRequestId`
- 시작·종료 시각

Google Vision Web Detection은 현재 한 논리 요청을 `image_web_detection` 1단위로 기록한다. 이 값은 시스템이 요청한 기능 단위이며 공급자가 확정한 청구 수량이 아니다. 인증·입력 stream·network 실패도 요청 시도에 포함될 수 있고, Worker가 중단되면 `started`가 남아 결과가 불확실함을 표시한다. 공급자 adapter는 성공 또는 구조화된 실패에서 외부 요청 ID를 보고할 수 있고 원장은 500자 이하로 정규화해 보존한다.

Google Vision REST 문서는 공급자가 발급하는 안정된 응답 request ID를 명시하지 않는다. 따라서 현재 Google adapter는 내부 호출 ID를 `X-Goog-Request-Reason`으로 보내 Cloud Audit Logs와 상관 분석할 수 있게 하지만 이를 `providerRequestId`로 가장하지 않는다. 이 header가 감사 로그에 기록되는 용도라는 점은 [Google Cloud system parameters](https://docs.cloud.google.com/apis/docs/system-parameters)의 공식 계약을 따른다. 공급자가 공식 요청 ID를 제공하는 adapter만 `providerRequestId`를 채운다.

단가 설정 세 값은 모두 있거나 모두 없어야 한다. Worker는 공급자를 호출하기 전에 당시 설정을 호출 행에 복사하므로 이후 계약 단가를 바꿔도 과거 추정치가 바뀌지 않는다. 요약의 `costEstimates`는 통화·단가 버전·호출 상태별 `requestedUnits`와 `amountMicros`를 반환한다. 금액은 JSON 정밀도 손실을 피하기 위한 10진 정수 문자열이다. 단가가 없던 단위는 `unpricedRequestedUnits`에 별도로 집계한다.

`started`와 `failed` 그룹의 추정 금액은 과금 가능성이 불확실한 노출액이다. `succeeded`도 공급자의 확정 청구 내역이 아니므로 세 그룹을 합쳐 실제 비용으로 표시하면 안 된다.

## 6. 청구 대조 원장

Owner 또는 Admin은 공급자 호출을 다음 두 상태 중 하나로 대조한다.

- `billed`: 공급자 참조, 과금 단위, 통화와 확정 마이크로 금액
- `not_billed`: 무료 허용량, 인증 실패 등 청구되지 않았음을 확인

최초 대조 레코드는 `revisionNumber=1`이며 생성 주체와 시각을 보존한다. 같은 내용을 `PUT`으로 다시 보내면 기존 레코드를 반환하지만 다른 상태·금액·근거로 덮어쓰기는 `409`로 거부한다. `providerReference`와 메모는 선택 항목이다. `not_billed`는 과금 단위 0이며 통화·금액을 저장하지 않는다.

잘못된 최초 대조는 UPDATE하지 않는다. 정정 `POST`는 새 전체 결과와 `correctionReason`을 받아 다음 리비전을 추가하고 `supersedesBillingRecordId`, 수행 주체·시각과 멱등 키를 함께 고정한다. 같은 멱등 키와 같은 내용을 재전송하면 기존 리비전을 반환하고, 같은 키의 다른 내용은 `409`다. 호출 행 잠금과 `(workspace, call, revision)` 유일 제약이 동시 정정의 연속 번호를 보장하며 모든 정산 행 UPDATE는 trigger가 거부한다.

요약과 호출 목록은 호출별 최신 리비전만 현재값으로 사용한다. `billing.statusCounts`는 `billed`, `notBilled`, `unreconciled` 호출 수를 제공하고 `confirmedCosts`는 최신 상태가 `billed`인 레코드만 통화별로 합산한다. 조회 기간 기준은 호출 시작 시각이다. 전체 과거값은 청구 이력 API에서 최신 리비전부터 확인한다. 이 값은 권한 있는 운영자가 입력한 확정값이지 공급자 시스템에서 자동 검증한 값은 아니다.

## 7. 남은 운영 과제

- cursor 기반 페이지네이션
- 공급자별 청구서·사용량 export 자동 가져오기와 요청 ID 기반 대조 추천
- 청구 기간·세금·할인·환율 근거
- 시간 구간별 latency percentile과 공급자 health
- 장기 원장 보존·파티셔닝 정책
- 운영 대시보드와 임계치 경보
