# 공개 파생본 기반 이미지 탐지 공급자

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.8 |
| 기준일 | 2026-08-11 |
| 구현 공급자 | Google Cloud Vision Web Detection |
| 입력 | Public Derivative bucket의 `image/webp` |
| 인증 | Google Application Default Credentials |
| 저장 결과 | 정규화된 `detections`와 Outbox 이벤트 |

## 1. 목적

외부 이미지 탐지 공급자에는 원본·레이어 파일이 아니라 publication을 완료한 공개용 WebP 파생본만 전달한다. 공급자별 응답 형식과 인증은 infrastructure adapter에 가두고, 도메인은 `DetectionProvider` 포트와 `exact`, `partial`, `similar` 정규화 결과만 사용한다.

Google Cloud Vision의 Web Detection은 로컬 이미지 바이트를 Base64 `content`로 보내는 `POST /v1/images:annotate` 요청에서 `WEB_DETECTION` 기능을 제공한다. 현재 adapter는 이 공식 REST 계약을 사용한다. [Google Cloud Vision Web Detection](https://docs.cloud.google.com/vision/docs/detecting-web)

## 2. 처리 흐름

```mermaid
sequenceDiagram
    participant Inbox
    participant Jobs as SQS Job Queue
    participant Scheduler
    participant Worker
    participant DB as PostgreSQL
    participant Public as Public Derivative
    participant Adapter as Google Vision adapter
    participant Vision as Cloud Vision API

    Scheduler->>DB: 주기가 지난 active 작품 조회
    Scheduler->>Jobs: monitor.work.requested
    Jobs->>Worker: 예약 작업
    Inbox->>Worker: vault.file.available 또는 work.activated
    Worker->>DB: idempotency key로 monitoring_runs claim
    Worker->>DB: active 작품·최신 available 파일 조회
    alt 대상 없음
        Worker->>DB: skipped 실행 완료
    else 대상 있음
        Worker->>Public: derivative_object_key GET stream
        Public-->>Worker: image/webp
        Worker->>DB: 공급자 호출 started + 내부 call ID
        Worker->>Adapter: contentType + body + 내부 상관 ID
        Adapter->>Adapter: 7 MiB 상한·Base64 인코딩
        Adapter->>Vision: WEB_DETECTION + OAuth Bearer + request reason
        Vision-->>Adapter: pages·full·partial·similar images
        Adapter-->>Worker: 정규화된 match 목록 + 선택적 외부 request ID
        Worker->>DB: 호출 succeeded/failed + 외부 request ID
        Worker->>DB: URL 중복 제거·허용 도메인 대조
        Worker->>DB: Detection 저장·Outbox
        Worker->>DB: completed 실행 완료
    end
```

`vault.file.available`은 작품이 이미 활성 상태일 때 탐지한다. 파생본이 먼저 준비되고 작품이 나중에 활성화되는 순서는 `work.activated`가 다시 확인한다. 두 이벤트는 기존 `(consumer_name, event_id)` Inbox receipt와 이벤트 ID 기반 실행 멱등 키를 사용한다.

주기 scheduler는 최근 `completed` 또는 `skipped` 실행이 설정 주기보다 오래된 활성 작품만 고른다. 최신 공개 파생본이 없는 작품, 유효 lease 안에서 실행 중인 작품, 실패 재시도 지연 안에 있는 작품은 후보에서 제외한다. 같은 주기 구간의 작업은 동일한 멱등 키를 사용한다. Worker의 `monitoring_runs` claim과 작품·공급자당 단일 `running` 인덱스가 같은 작업뿐 아니라 서로 다른 이벤트가 겹치는 공급자 호출도 직렬화한다.

## 3. 외부 전달 경계

공급자 입력 타입에는 다음 두 필드만 있다.

- `contentType`: 반드시 `image/webp`
- `body`: Public Derivative 저장소에서 읽은 byte stream

작업공간 ID, 작품 ID·제목, 사용자 파일명, Source Vault key, 원본 SHA-256과 파생본 object key는 adapter 요청에 전달하지 않는다. Worker는 Source Vault와 별도로 구성한 Public Derivative 객체 저장소만 모니터링 서비스에 주입한다.

Google 요청 JSON은 `requests[].image.content`와 `requests[].features[]`만 포함한다. access token은 Authorization header에만 사용하고 로그나 데이터베이스에 저장하지 않는다. metering wrapper가 만든 내부 호출 ID는 Google의 공식 `X-Goog-Request-Reason` header로 전달해 Cloud Audit Logs와 내부 원장을 상관 분석할 수 있게 한다. 이 값은 작품·사용자 메타데이터가 아니며 공급자가 발급한 요청 ID와 구분한다. [Google Cloud system parameters](https://docs.cloud.google.com/apis/docs/system-parameters)

## 4. 응답 정규화

Cloud Vision 응답의 의미는 공식 `WebDetection` 계약을 따른다. full match는 리사이즈된 복사본을 포함할 수 있고, partial match는 crop처럼 일부 key-point를 공유하는 이미지이며, visually similar image는 유사 결과다. [Cloud Vision WebDetection REST reference](https://docs.cloud.google.com/vision/docs/reference/rest/v1/AnnotateImageResponse)

| Google 응답 | 내부 `matchType` | `sourceUrl` |
| --- | --- | --- |
| page의 `fullMatchingImages` | `exact` | page URL |
| page의 `partialMatchingImages` | `partial` | page URL |
| page에 세부 image가 없는 matching page | `partial` | page URL |
| top-level `fullMatchingImages` | `exact` | image URL |
| top-level `partialMatchingImages` | `partial` | image URL |
| `visuallySimilarImages` | `similar` | image URL |

HTTP(S) URL만 수용하며 인증 정보와 fragment를 거부·제거하고 추적 query parameter를 정규화한다. 같은 응답에서 정규화 page URL이 중복되면 `exact > partial > similar` 순으로 하나만 남긴다. 외부 결과 ID가 없으므로 match type·source URL·image URL의 SHA-256을 `providerResultId`로 사용한다.

Google의 WebImage·WebPage score는 deprecated 상태이므로 값이 유한할 때만 공급자 원시 점수로 보존하며 다른 공급자의 점수나 침해 확률과 비교하지 않는다.

정규화된 결과의 hostname은 먼저 `monitoring_allowlist_entries`, 다음으로 해당 작품의 유효 라이선스 도메인과 대조한다. 허용 목록 규칙은 작업공간 전체 또는 특정 작품 범위이며, 라이선스 규칙은 `accepted` 상태이면서 조회 시각이 유효기간 안인 계약만 사용한다. 두 경로 모두 exact 일치와 `includeSubdomains=true`인 명시적 하위 도메인 일치만 지원한다. 단순 문자열 접미사를 사용하지 않으므로 `example.com.evil.test`는 `example.com` 규칙과 일치하지 않는다. 일치한 `pending` 결과는 자동 `authorized`가 되지만 사용자가 이미 내린 판정은 변경하지 않는다.

허용 목록 관리 API:

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `GET` | `/v1/monitoring/allowlist` | `read` | 전체 규칙 조회 |
| `GET` | `/v1/monitoring/allowlist?workId=...` | `read` | 작품에 적용되는 전역·작품 규칙 조회 |
| `POST` | `/v1/monitoring/allowlist` | `write` | 도메인 규칙을 멱등 생성 |
| `PATCH` | `/v1/monitoring/allowlist/{entryId}` | `write` | 도메인·하위 도메인·작품 범위·메모 수정 |
| `POST` | `/v1/monitoring/allowlist/{entryId}/reclassify` | `write` | 일치하는 `pending` 탐지 소급 승인 |
| `DELETE` | `/v1/monitoring/allowlist/{entryId}` | `write` | 규칙 제거 |

`domain`에는 scheme, path, port나 wildcard 없이 hostname만 입력한다. 하위 도메인 적용은 wildcard 문자열 대신 `includeSubdomains` boolean으로 설정한다.

수정 요청에서 `note: null`은 메모를, `workId: null`은 작품 범위를 해제해 작업공간 전체 규칙으로 바꾼다. 소급 판정 응답의 `scanned`는 현재 규칙에 일치해 조건부 승인을 시도한 `pending` 수이고 `authorized`는 저장 시점에도 `pending`이어서 실제 갱신된 수다. 저장소는 상태 조건 확인과 `detection.reviewed` Outbox 기록을 원자적으로 처리하므로 동시에 완료된 사용자 판정을 덮어쓰지 않는다. 규칙 수정·삭제만으로 기존 `authorized` 결과를 되돌리지는 않는다.

라이선스도 `POST /v1/licenses/{licenseId}/reclassify`로 같은 원자적 소급 판정을 제공한다. 이 경로는 현재 시각이 아니라 각 탐지의 `detectedAt`을 계약 기간과 비교하고, 중도 취소 계약은 `revokedAt`을 종료 경계로 사용한다.

## 5. 인증과 설정

Google 공식 인증 라이브러리의 Application Default Credentials를 사용한다. 로컬 개발, Google Cloud service account, Workload Identity Federation 등 실행 환경에 맞는 ADC를 배포 환경에서 구성한다. credential JSON이나 access token은 저장소와 일반 환경 설정 파일에 커밋하지 않는다. [Application Default Credentials](https://docs.cloud.google.com/docs/authentication/provide-credentials-adc)

| 변수 | 기본값 | 설명 |
| --- | ---: | --- |
| `GOOGLE_VISION_WEB_DETECTION_ENABLED` | `false` | `true`일 때만 공급자 호출 활성화 |
| `GOOGLE_CLOUD_QUOTA_PROJECT` | 없음 | 선택적 `x-goog-user-project` |
| `GOOGLE_VISION_ENDPOINT` | 공식 v1 endpoint | 테스트·호환 endpoint override |
| `GOOGLE_VISION_MAX_INPUT_BYTES` | `7340032` | Base64 inline WebP 입력 상한, 최대 7 MiB |
| `GOOGLE_VISION_MAX_RESPONSE_BYTES` | `4194304` | JSON 응답 상한 |
| `GOOGLE_VISION_MAX_RESULTS` | `50` | 공급자 요청 `maxResults`, 최대 50 |
| `GOOGLE_VISION_MAX_NORMALIZED_RESULTS` | `100` | 한 호출에서 저장할 정규화 결과 상한 |
| `GOOGLE_VISION_TIMEOUT_MS` | `30000` | ADC와 HTTP를 포함한 전체 timeout |
| `VAULT_PUBLIC_BUCKET` | 없음 | Public Derivative 읽기 bucket |
| `DATABASE_URL` | 없음 | 작품·파일 조회와 Detection 저장 |
| `JOB_QUEUE_URL` | 없음 | scheduler와 Worker 사이의 전용 SQS 작업 queue |
| `JOB_SQS_ENDPOINT` | AWS 기본 endpoint | LocalStack 등 작업 queue endpoint override |
| `MONITORING_RUN_LEASE_DURATION_MS` | `300000` | 실행 중 claim 만료·회수 기준 |
| `MONITORING_PROVIDER_PRICING_VERSION` | 없음 | 호출에 고정할 계약·가격표 버전 |
| `MONITORING_PROVIDER_PRICE_CURRENCY` | 없음 | 단가 통화, 대문자 ISO 4217 형식 세 글자 |
| `MONITORING_PROVIDER_UNIT_PRICE_MICROS` | 없음 | 논리 요청 단위당 0 이상의 마이크로 통화 정수 |

Scheduler 설정:

| 변수 | 기본값 | 설명 |
| --- | ---: | --- |
| `MONITORING_SCHEDULER_ENABLED` | `false` | `true`일 때 주기 작업 발행 |
| `MONITORING_PROVIDER_ID` | `google-cloud-vision-web-v1` | 후보 조회와 작업 대상 공급자 |
| `MONITORING_INTERVAL_MS` | `86400000` | 후보가 작품별 간격을 제공하지 않는 legacy repository용 기본값 |
| `MONITORING_FAILURE_RETRY_DELAY_MS` | `900000` | 실패 실행 후보 재등록 지연 |
| `MONITORING_SCHEDULER_BATCH_SIZE` | `100` | tick당 최대 작품 수, 최대 1,000 |
| `SCHEDULER_INTERVAL_MS` | `60000` | 후보 조회 tick 간격 |

실제 PostgreSQL 후보는 작품의 `monitoringEnabled`와 `monitoringIntervalMinutes`를 사용한다. 사용자가 비활성화한 작품은 후보에서 제외하고, 각 작품의 최근 성공·정책 제외 실행이 해당 간격보다 오래된 경우에만 작업을 발행한다. 상세 계약은 [작품별 모니터링 설정](./work-monitoring-configuration.md)을 참고한다.

청구 export Scheduler 설정:

| 변수 | 기본값 | 설명 |
| --- | ---: | --- |
| `MONITORING_BILLING_FETCH_ENABLED` | `false` | `true`일 때 DB에 활성화된 다중 target 예약 fetch 활성화 |
| `MONITORING_BILLING_FETCH_BATCH_SIZE` | `100` | tick당 처리할 활성 설정 수, 최대 1,000 |
| `MONITORING_BILLING_FETCH_FAILURE_RETRY_DELAY_MS` | `900000` | 같은 기간 실패 재시도 지연 |
| `MONITORING_BILLING_FETCH_RUNNING_LEASE_MS` | `300000` | 중단된 running 실행 재claim 기준 |
| `MONITORING_BILLING_FETCH_TIMEOUT_MS` | `30000` | adapter 전체 timeout |
| `MONITORING_BILLING_FETCH_MAX_SOURCE_BYTES` | `10485760` | 디코딩한 원문 byte 상한 |
| `MONITORING_BILLING_FETCH_MAX_RESPONSE_BYTES` | source base64 + 1 MiB | adapter JSON 응답 상한 |
| `MONITORING_BILLING_FETCH_ALLOWED_HOSTS` | 없음 | 쉼표로 구분한 adapter hostname 허용 목록, 운영 필수 |
| `MONITORING_BILLING_SOURCE_BUCKET` | 없음 | checksum·암호화 원문 보관 S3 bucket |
| `MONITORING_BILLING_SOURCE_KMS_KEY_ID` | SSE-S3 | 선택적 원문 KMS key |

작업공간별 endpoint·공급자·주기·조회 기간은 Owner·Admin 설정 API로 관리한다. endpoint 사용자 정보·query·fragment는 거부한다. 인증값은 DB에 넣지 않고 현재 지원되는 `env:VARIABLE_NAME` 참조만 저장하며 실제 환경 변수는 Scheduler에 주입한다. 운영에서는 HTTPS, 해석된 Bearer token과 `MONITORING_BILLING_FETCH_ALLOWED_HOSTS` exact hostname 일치가 모두 필요하다.

명시적 enable 상태에서 데이터베이스나 Public Derivative bucket이 없으면 Worker가 시작을 거부한다. ADC 발급 실패, HTTP 오류, quota 오류, timeout과 비정상 응답은 handler 실패로 전파되어 Inbox·SQS 재시도 대상이 된다.

Vision API는 이미지 파일은 20MB까지 허용하지만 JSON 요청 객체는 10MB로 제한하고 Base64가 원본보다 커질 수 있다고 명시한다. 현재 adapter는 공개 URL이나 Google Cloud Storage URI를 만들지 않고 byte를 inline 전송하므로 JSON 여유 공간을 포함해 7MiB를 강제 상한으로 둔다. 그보다 큰 정상 파생본은 결정적 오류로 재시도하지 않고 `derivative_unsupported`로 건너뛴다. [Cloud Vision quotas and limits](https://docs.cloud.google.com/vision/quotas)

## 6. 검증

- 요청 body가 WebP byte와 `WEB_DETECTION` 옵션만 포함하는지 검사
- OAuth Bearer와 선택적 quota project header 검사
- full·partial·similar와 page URL 우선 정규화
- 추적 parameter 제거와 비 HTTP(S) 결과 제외
- 입력·응답 byte, 결과 수와 timeout 상한
- 7 MiB를 넘는 정상 파생본의 provider 호출 전 정책 제외
- provider 오류·quota·잘못된 Content-Type·JSON 거부
- 최신 `available` 버전의 derivative key만 읽는 도메인 검사
- 비활성 작품·파생본 미완료 작품의 provider 호출 차단
- PostgreSQL Detection·Outbox 저장 통합 검사
- PostgreSQL 실행 claim·완료·완료 중복 제거와 주기 후보 제외
- SQS 작업 envelope 발행·소비·실패 메시지 보존
- 작업공간·작품 범위 exact·하위 도메인 매칭과 사용자 판정 보존
- 허용 규칙 수정·선택 필드 해제와 pending 탐지 원자적 소급 승인
- 실행 기간·작품·공급자·상태 필터와 작업공간 RLS
- 상태 수·수신·기록 건수와 종료 실행 평균시간 집계
- 요청 전 사용량 원장 기록과 성공·실패·불확실 상태 보존
- 내부 호출 ID의 Google 감사 상관 header와 adapter 제공 외부 요청 ID 보존
- 최초 정산·멱등 정정 리비전·최신값 집계와 PostgreSQL 불변 trigger

## 7. 현재 한계

- 최초 탐지와 주기별 재탐지는 모두 실행 ledger를 사용한다. 다음 실행 시각은 별도 컬럼이 아니라 최근 실행과 설정 주기로 계산한다.
- 공급자 호출 성공 뒤 ledger 완료 전에 Worker가 중단되면 lease 만료 뒤 호출이 반복될 수 있다. Detection URL은 병합되지만 이 짧은 장애 구간의 공급자 비용까지 exactly-once로 만들지는 않는다.
- 실행 이력, 요청 단위 원장, 호출 시점 단가 기반 상태별 추정 비용과 Owner·Admin의 호출별 청구 대조·정정 이력을 제공한다. `requestedUnits`와 추정 `amountMicros`는 내부 논리 요청량·설정 단가 추정치다. 공급자가 공식 외부 요청 ID를 제공하는 adapter는 이를 호출 원장에 보존할 수 있다. 정규화 청구 export의 원본·canonical hash와 행을 불변 저장하고 exact 1:1 request ID만 검토용 대조 payload로 추천한다. 다중 작업공간·공급자 HTTPS JSON adapter 설정, secret 참조, 기간별 분산 claim·lease·실패 이력과 checksum·암호화 source 원문 보관도 제공한다. Google Vision REST는 안정된 응답 request ID를 문서화하지 않아 현재 adapter는 내부 상관 ID만 감사 header로 보낸다. 장기 실행 원장 파티셔닝과 외부 secret manager resolver는 아직 없다.
- 허용 목록과 구조화 라이선스 도메인 자동 승인은 적용한다. 대규모 소급 작업의 cursor·batch 처리, 승인 취소 정책과 라이선스 변경에 따른 명시적 소급 판정은 아직 없다.
- 실제 계정의 탐지 품질·비용 검증은 credential과 과금 승인이 필요한 운영 PoC다.
