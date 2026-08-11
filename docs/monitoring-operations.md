# 모니터링 실행 이력과 운영 요약

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.7 |
| 기준일 | 2026-08-11 |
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
| `POST` | `/v1/monitoring/billing-imports` | 정규화 청구 export의 hash·행과 request ID 매칭 추천 저장 |
| `GET` | `/v1/monitoring/billing-imports` | 최근 청구 export 가져오기 원장 조회 |
| `GET` | `/v1/monitoring/billing-imports/{importId}/rows` | 행별 exact·중복·다중·미매칭 판단과 추천 조회 |
| `POST`, `GET` | `/v1/monitoring/billing-fetch-configurations` | 자동 fetch target 생성·목록 조회 |
| `PATCH` | `/v1/monitoring/billing-fetch-configurations/{configurationId}` | endpoint·secret 참조·주기·활성 상태 변경 |
| `GET` | `/v1/monitoring/billing-fetch-runs` | 설정·기간별 claim·attempt·성공/실패 이력 조회 |

모든 API는 `x-workspace-id`가 필요하다. OIDC 모드에서 일반 조회는 Workspace Membership의 `read` 권한이 필요하므로 Viewer 이상 역할이 사용할 수 있다. 최초 청구 대조·정정, export 가져오기, 자동 fetch 설정·실행 이력은 별도 `manage_billing` 권한이 있는 Owner와 Admin만 가능하다. 정정 `POST`는 최대 200자의 `Idempotency-Key` header가 필수다. PostgreSQL 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다.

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

PostgreSQL 조회는 항상 `workspace_id` 조건과 RLS 안에서 수행한다. `017_monitoring_run_history` 마이그레이션은 최근 실행 정렬을 위한 `(workspace_id, started_at DESC, id DESC)` 인덱스를 추가한다. `018_monitoring_provider_calls`는 실행별 공급자 요청 시도와 요청 단위를 별도 원장에 저장하고, `019_monitoring_provider_pricing`은 호출 시점 단가 스냅샷을 추가한다. `020_monitoring_provider_billing`은 최초 청구 대조와 수행 주체를 보존한다. `036_monitoring_provider_billing_corrections`는 공급자 요청 식별자와 추가 전용 정정 리비전·불변 trigger를 추가한다. `038_monitoring_provider_billing_imports`는 export·행 원장, exact match FK, row count deferred 검증, 불변 trigger와 RLS를 추가하고 `041_monitoring_provider_billing_import_count_guard_fix`는 이 공용 trigger의 테이블별 식별자 분기를 보정한다. `039_workspace_deletion_billing_sources`는 실제 보관을 마친 원문 객체의 불변 원장과 RLS를 추가하고, `040_monitoring_provider_billing_fetch_targets`는 다중 target 설정과 기간별 claim·lease·실패 실행 원장을 추가한다. 인메모리 조회 어댑터도 같은 의미를 사용한다.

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

## 7. 청구 export 가져오기와 추천

Owner·Admin은 공급자별 adapter가 정규화한 최대 1,000행의 export를 가져올 수 있다. 요청은 공급자·청구 기간·원본 참조·원본 SHA-256과 각 행의 공급자 request ID, 공급자 참조, 과금 단위, ISO 통화, 마이크로 금액, 선택적 사용 기간을 포함한다. 서버는 공급자·기간·행을 다시 정규화한 canonical JSON SHA-256을 별도로 계산하며 파일명 같은 원본 참조 라벨은 canonical 내용에서 제외한다. `(workspace, provider, sourceSha256)`가 같은 재전송은 최초 원본 참조를 포함한 기존 import와 행을 반환하고, 같은 원본 hash에 다른 정규화 내용이 들어오면 `409`다.

매칭은 같은 작업공간·공급자의 `providerRequestId` exact 비교만 사용한다.

- export와 호출이 각각 정확히 한 건이면 `matched/exact_request_id`와 기존 호출 ID, `billed` 추천 payload를 제공한다.
- export 안에 같은 request ID가 여러 행이면 `ambiguous/duplicate_export_request_id`다.
- 호출 원장에 같은 request ID가 여러 건이면 `ambiguous/multiple_matching_calls`다.
- request ID가 없거나 호출이 없으면 `unmatched`다.

추천은 청구 확정 기록을 자동 생성하지 않는다. 사용자는 원본 export와 호출을 검토한 뒤 기존 `PUT /provider-calls/{callId}/billing` 경계에서 확정한다. import 시점에 이미 최신 대조가 있으면 그 불변 billing record ID도 행에 고정해 중복 검토를 돕는다. import·행은 UPDATE할 수 없고 summary count와 실제 행 수·상태 수는 deferred constraint trigger가 커밋 전에 대조한다.

### 7.1 예약 fetch와 원문 보관

Owner·Admin은 작업공간별 설정 API에서 공급자, endpoint, `env:VARIABLE_NAME` secret 참조, 주기·조회 기간과 활성 상태를 관리한다. endpoint에는 사용자 정보·query·fragment를 허용하지 않고 원문 token은 DB에 저장하지 않는다. `(workspace, provider)`는 하나의 현재 설정만 허용하고 공급자·생성 감사 식별자는 변경할 수 없으며 endpoint·secret 참조·주기·활성 상태 변경에는 변경 주체와 시각을 남긴다.

`MONITORING_BILLING_FETCH_ENABLED=true`인 Scheduler는 활성 작업공간의 설정을 모아 각 설정의 UTC epoch 기준 결정적 주기 경계와 직전 조회 기간을 계산한다. 배치가 전체 설정 수보다 작아도 마지막 작업공간·설정 cursor 다음부터 순환 조회해 뒤쪽 tenant가 굶지 않게 한다. 이 조회 cursor는 프로세스 재시작 시 처음부터 다시 순환하지만 실행 claim·이력은 DB에 유지된다. `(workspace, configuration, period)` 유일 실행을 PostgreSQL에서 claim하므로 여러 Scheduler 중 하나만 획득한다. claim 트랜잭션은 현재 설정 행을 잠그고 조회 후보와 달라졌거나 비활성화된 설정을 건너뛴다. `running` lease가 만료됐거나 실패 재시도 지연이 지난 실행만 attempt를 증가시켜 다시 획득하며, 완료·실패 쓰기는 획득한 attempt 번호를 fencing token으로 확인해 만료된 실행자의 늦은 갱신을 거부한다. 성공 import ID와 마지막 실패 코드·시각을 실행 원장에 보존한다. 재시작이나 다중 실행으로 같은 원문을 다시 받더라도 서버가 실제 원문 byte로 계산한 SHA-256과 기존 `(workspace, provider, sourceSha256)` 유일성으로 import가 멱등 처리된다.

HTTP JSON adapter에는 작업공간 ID와 요청 기간만 POST한다. 성공 응답은 요청과 동일한 기간, 수동 import와 같은 최대 1,000개의 정규화 행, `source.reference`, `source.contentType`, `source.contentBase64`를 반환해야 한다. Scheduler는 JSON 응답·디코딩 원문·timeout 상한을 각각 적용하고 공급자 오류 본문을 기록하지 않는다. 운영 모드에서는 HTTPS endpoint, 해석된 Bearer token과 exact hostname 허용 목록이 없으면 시작하거나 실행하지 않는다.

원문은 import가 성공한 뒤 `monitoring-billing-sources/{workspace}/{provider}/{sourceSha256}.source` 결정적 key로 전용 S3 bucket에 저장한다. S3 PUT은 full-object SHA-256 checksum과 SSE-S3 또는 지정 KMS key를 사용하고 선택적으로 bucket owner를 고정한다. 객체 저장이 실패하면 tick을 실패로 남겨 재시도하며, 이미 생성된 import는 다음 시도에서 멱등 반환된 뒤 같은 key의 원문 보관을 다시 수행한다. PUT이 끝나면 `monitoring_provider_billing_sources`에 import·hash·객체 key·형식·크기·보관 시각을 불변 기록한다. 원장 저장 실패도 같은 결정적 key PUT과 원장 쓰기를 재시도한다. 작업공간 삭제 inventory는 이 원장에 실제 존재하는 객체만 `monitoring_billing_source` 저장소에서 먼저 지우고, 완료 트랜잭션은 import를 공급자 호출보다 먼저 정리한다. 내부 객체 key는 API나 Scheduler 로그에 노출하지 않는다.

## 8. 남은 운영 과제

- cursor 기반 페이지네이션
- AWS Secrets Manager·Vault 등 외부 secret resolver와 설정 리비전 이력
- 청구 기간·세금·할인·환율 근거
- 시간 구간별 latency percentile과 공급자 health
- 장기 원장 보존·파티셔닝 정책
- 운영 대시보드와 임계치 경보
