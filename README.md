# Artist Guild

디자이너·뮤지션 등 미디어 아티스트의 독립 작품, 참여 크레딧, 창작·공개 이력과 사용 허락을 연결하는 MVP 모노레포입니다. 의뢰·클라이언트·프로젝트 없이 작품부터 등록합니다.

2026-10-03 기준 제품 범위와 지원 한계는 [독립형 미디어 아티스트](docs/independent-media-artists.md), 실행 범위는 [구현 계획](docs/independent-media-artists-plan.md)을 따릅니다. 별도의 의뢰 절차는 추가하지 않습니다. 음악·영상은 매체/참여 크레딧/공개 주소 기록을 지원하며, 오디오·영상 파일 업로드·재생·유사도 탐지는 아직 지원하지 않습니다.

## 현재 구현

- 작품 매체·참여 크레딧·창작/공개 시각·공개 주소의 웹 등록/수정/이력 조회. 크레딧은 사용자 기재이며 권리 귀속이나 참여자의 동의를 뜻하지 않음
- 신규 작품의 이미지 모니터링 기본 끔, 웹 원본 업로드 기본 비공개. 기존 작품 설정 유지
- Next.js 기반 반응형 웹 대시보드, 브라우저 SHA-256 원본 직접 업로드와 탐지 판정·사건 전환/상태·라이선스 상태·알림·감사/전체 데이터 운영 작업대
- Fastify 기반 REST API
- 작업공간별 작품 생성·상세 조회·상태 관리
- 인증 주체·서버 등록 시각, 사용자 창작/공개 시각·URL과 추가 전용 메타데이터 리비전
- Human·AI-assisted·AI-generated·Mixed·Not declared 자기신고, 선택적 도구·과정과 선언 주체·시점 리비전
- OIDC 액세스 토큰 검증과 Workspace Membership 역할 권한
- 신청자 동의·지정 심사자·별도 token으로 제한한 최소 서버 활동 사실 공개와 추가 전용 철회
- society Directory의 `name`·`orgRef`·`profileRef` 색인과 a_guild 프로필 본문 소유 경계 capability
- 탐지 URL 정규화, 반복 결과 중복 제거와 사용자 판정
- 작업공간 격리된 단일 탐지·사건 상세 조회
- 무단 사용 의심 결과의 사건 전환과 상태 타임라인
- 작품·탐지·사건 도메인과 저장소 포트
- PostgreSQL 작품·탐지·사건 저장소와 버전 마이그레이션
- PostgreSQL Workspace·Membership 저장과 업무 테이블 RLS
- 작품 파일 버전, 단기 업로드 URL, 서버 SHA-256과 magic bytes 검증
- 작품별 PDF·JPEG·PNG·WebP·TIFF·PSD 원본 선택, 공개 범위 지정과 처리 상태 표시
- 인메모리 개발 Vault와 KMS 암호화 S3 운영 Vault
- ClamAV 스트리밍 악성 파일 검사와 `verified` 상태 전환
- PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF 제한 구조 검사
- heap·timeout·페이지 상한이 적용된 PDF.js 격리 프로세스
- non-root·read-only·무외부통신 PDF parser container와 streaming gateway
- 검증된 source의 SHA-256 기반 불변 key 승격
- JPEG·PNG·WebP·TIFF의 메타데이터 제거 WebP 파생본과 `available` 상태
- PDF 첫 페이지의 제한 WebP 렌더링과 `available` 상태
- 8-bit RGB·Gray·Indexed PSD composite의 제한 WebP 렌더링
- non-root·read-only·무외부통신 파생본 decoder container와 streaming gateway
- source·파생본 S3 bucket 분리와 데이터베이스 불변성 trigger
- 업무 저장과 이벤트 기록을 원자적으로 묶는 Transactional Outbox
- PostgreSQL Inbox 기반 소비자 이벤트 ID 멱등 처리
- Outbox·Inbox 안전 보존 배치, 불변 실행 원장과 작업공간별 backlog·최고 지연·실패 경보
- Owner·Admin canonical NDJSON 감사 export, 파일/payload SHA-256과 불변 export 원장
- 작품·Vault 메타데이터·사건·라이선스 전체 canonical NDJSON 이동권 export와 불변 digest 원장
- 확인 값과 처리율 제한을 강제하는 SQS native DLQ redrive 운영 명령
- 공개 WebP 파생본만 전송하는 Google Cloud Vision Web Detection 어댑터
- 탐지 결과의 full·partial·similar 정규화와 PostgreSQL 중복 병합
- 작업공간·작품별 허용 도메인과 pending 탐지 자동 승인
- 허용 도메인 수정과 사용자 요청 기반 pending 탐지 소급 승인
- 최근 24시간 기본 범위의 모니터링 실행 이력·운영 요약 API
- 공급자 요청 시도·결과·요청 단위를 보존하는 사용량 원장
- adapter 제공 외부 요청 ID와 Google 감사 상관 ID 보존
- 호출 시점 단가 버전·통화 스냅샷과 상태별 추정 비용
- 추가 전용 청구 정정 리비전과 최신값 기준 운영자 확정 비용
- 정규화 청구 export의 원본·canonical hash, 불변 행과 보수적 request-ID 대조 추천
- 다중 target 청구 export 설정·분산 claim·예약 HTTPS fetch와 checksum·KMS 원문/실패 원장
- 구조화 라이선스의 발급·수락·취소와 유효 도메인 기반 탐지 승인
- 추가 전용 리비전 라이선스 템플릿과 템플릿 출처를 고정한 Draft 생성
- Accepted 최신 계약에서 기존 행을 보존하는 비중첩 라이선스 갱신 체인
- 해시 토큰으로 제한한 구매자 발급본 열람과 버전 고정 클릭랩 수락 증적
- 정확한 불변 PDF를 연결한 공급자 중립 외부 전자서명 봉투와 선택형 DocuSign REST/Connect JSON SIM·원문 HMAC·RS256 JWT grant·완료 증명 원장
- 전자서명 WORM 원본·완료 PDF·인증서의 권한 기반 전체 무결성 검증 다운로드와 감사 이벤트
- 라이선스 리비전별 불변 발급 스냅샷과 SHA-256 검증 한글 A4 PDF
- 수락된 갱신 리비전에 따른 이전 만료 알림 자동 해소 상태
- 신규 탐지 이벤트의 작업공간 구성원별 멱등 인앱 알림과 선택적 이메일 전달
- 만료·중도 취소 계약의 실제 유효 시점 pending 탐지 소급 승인
- 사건별 AWS KMS/로컬 Ed25519 또는 레거시 HMAC 서명 manifest, RFC 3161 독립 시각·CRL/OCSP signer 상태 증명, 공개 JWK·stateless 검증 API와 JSON·CSV·한글 A4 PDF 증거 패키지
- 권한 제한 KMS·TSA 성공/실패·지연·연속 실패 상태 API와 민감정보 없는 운영 패널
- 봉인 manifest·불변 Vault source·검증 사건 첨부를 재검증해 스트리밍하는 선택적 원본 포함 ZIP 증거 패키지
- 증거 패키지 불변 PostgreSQL 저장·RLS·다운로드 감사 이벤트
- 공개 URL HTTP 응답의 버전 캡처·실패 원장과 증거 manifest 연결
- DNS 공개 IP 고정·리디렉션 재검증·크기·시간·형식 제한 SSRF 방어
- SSRF 검증 HTML만 전달하는 무외부통신 Chromium 전체 페이지 PNG 캡처
- browser renderer·dimensions·capture type 불변 원장과 CSV·PDF 증거 연결
- 캡처 원본 전체 무결성 재검증과 최대 15분 승인 다운로드·감사 이벤트
- Owner·Admin 승인 로그인 live-page의 screenshot·DOM·민감 헤더 제거 응답 JSON·PDF 불변 artifact 원장과 개별 다운로드
- 캡처 S3의 24시간 유예 고아 객체 정리·연속 cursor·불변 실행 원장과 권한 제한 처리 지연 상태 API
- 최신 캡처 정리 실패를 위험 상태로 유지하는 원인별 경보와 웹 운영 대시보드 처리·정리 시각화
- 사건 사용자 제출 PDF·JPEG·PNG·WebP의 격리 업로드와 실바이트 검증
- 첨부 ClamAV·제한 형식 검사, SHA-256 불변 저장과 증거 manifest 연결
- 검증 완료 첨부의 전체 객체 재검증과 기본 5분 승인 원본 다운로드
- 삭제 요청·출처 표시 요청·라이선스 제안 대응 초안과 불변 리비전
- 승인 주체·시각·정확한 리비전 고정, 승인 뒤 편집 시 자동 승인 무효화
- 승인 리비전만 받는 멱등 발송, 공급자 message ID·전달/반송/실패와 RFC822 원본 증명 수신 응답 원장
- 평문 token 비저장 작업공간 이메일 초대, HTTPS JSON 전달과 실패·성공·멱등 재시도 원장
- 운영 HTTPS JSON 사건 대응 발송 어댑터, Bearer secret 회전과 제한 응답 계약
- 사건 대응 공급자 callback의 canonical HMAC·replay·키 회전·message ID 일치 검증 gateway
- 발송·수신 이력을 포함하는 서명 증거 manifest·CSV·PDF와 재검증 RFC822 원본 ZIP
- Owner 확인·7일 유예·계약/증거 보존 예외를 적용하는 재시도 가능 작업공간 삭제
- 데이터베이스 미설정 시 사용하는 인메모리 저장소
- Outbox claim·지수 백오프·JSON Lines/SQS 발행 워커
- 스케줄러 프로세스 골격
- 공통 API 계약
- 타입 검사, 단위·통합 테스트와 프로덕션 빌드

`DATABASE_URL`을 설정하면 작품·탐지·사건·URL 캡처·사용자 증거 첨부·대응 발송/수신·라이선스·라이선스 문서·클릭랩·외부 전자서명 증적·신청자 활동 사실 공개/철회·청구 export·매칭 행·증거 패키지와 Outbox·Inbox 상태가 PostgreSQL에 보존됩니다. 설정하지 않으면 API는 인메모리 저장소로 실행되며 재시작 시 초기화됩니다. Worker에 `OUTBOX_QUEUE_URL`을 추가하면 SQS publisher가, `INBOX_QUEUE_URL`을 추가하면 멱등 consumer가 활성화됩니다. URL 캡처 Worker는 비공개 `CASE_CAPTURE_BUCKET`을, 사용자 증거 처리는 비공개 `CASE_EVIDENCE_BUCKET`과 ClamAV를 추가로 요구합니다. 외부 대응 발송과 전자서명 공급자는 기본 비활성화 상태입니다. 전자서명은 `generic`의 생성·완료 URL 또는 `docusign`의 account ID·REST base URL, 공급자 ID, access token 또는 AWS/runtime secret 참조, 회전 가능한 webhook secret과 운영용 Object Lock 산출물 bucket을 설정해야 활성화됩니다.

OIDC 변수가 없으면 비운영 환경에서만 로컬 개발 모드로 실행됩니다. `NODE_ENV=production`에서는 OIDC 설정이 없으면 API가 시작되지 않습니다.

운영 환경은 `VAULT_SOURCE_BUCKET`과 `CASE_EVIDENCE_BUCKET`도 필수입니다. 설정하지 않은 개발 환경에서는 재시작 시 초기화되는 인메모리 저장소를 사용합니다.

## 실행

### 요구사항

- Node.js 24 이상
- pnpm 11 이상

### 설치

```bash
pnpm install
```

### 개발 서버

API와 웹을 함께 실행합니다.

```bash
pnpm dev
```

- 웹: `http://127.0.0.1:3000`
- API 상태: `http://127.0.0.1:4000/health`

워커와 스케줄러까지 함께 확인하려면 다음 명령을 사용합니다.

```bash
pnpm dev:all
```

### 검증

```bash
pnpm typecheck
pnpm test
pnpm build
```

### 로컬 PostgreSQL

```bash
docker compose up -d postgres
```

마이그레이션만 별도로 실행할 수 있습니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm db:migrate
```

PostgreSQL 저장소로 API를 실행합니다. API 시작 시 미적용 마이그레이션도 자동 실행됩니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm start:api
```

관리형 OIDC를 연결하려면 issuer, API audience와 JWKS URL을 함께 설정합니다.

> ⚠️ **`OIDC_JWKS_URL`은 발급자 주소에서 유도되지 않는다.** 아래는 `B5`(Identity Platform)
> 확정 뒤의 **실측값**이고, 발급자와 **호스트가 다르다**. `${issuer}/.well-known/jwks.json`
> 형태로 짐작해 적으면 키를 못 찾는다 — society가 정확히 그 가정으로 깨졌다(`IR-11 ①`).
>
> `OIDC_AUDIENCE`도 **프로젝트 ID**다. Firebase ID 토큰의 `aud`는 언제나 프로젝트 ID이므로
> `artist-guild-api` 같은 이름을 적으면 **모든 토큰이 거절된다.**

```bash
DATABASE_URL=postgresql://runtime-user:password@db.example.internal/artist_guild \
OIDC_ISSUER=https://securetoken.google.com/cho-fam \
OIDC_AUDIENCE=cho-fam \
OIDC_JWKS_URL=https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com \
VAULT_SOURCE_BUCKET=prod-artist-guild-source-vault \
VAULT_KMS_KEY_ID=arn:aws:kms:ap-northeast-2:123456789012:key/example \
NODE_ENV=production \
pnpm start:api
```

운영 API·Worker·Scheduler는 자체 마이그레이션을 거부합니다. 배포 단계에서 `MIGRATION_DATABASE_URL`의 별도 계정으로 `pnpm db:migrate`를 실행하세요. 운영 runtime 역할은 SUPERUSER·`BYPASSRLS`·DB/role/schema 생성 권한이 없어야 하며 애플리케이션이 시작 시 검증합니다. 역할 생성과 백업·복구 연습은 [운영 문서](./docs/postgres-backup-restore.md)를 따릅니다.

Outbox 발행 워커를 실행합니다. 현재 발행 어댑터는 JSON Lines 표준 출력입니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm start:worker
```

SQS로 발행하려면 queue URL과 리전을 설정합니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
OUTBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
pnpm start:worker
```

같은 queue를 소비하고 완료 중복을 제거하려면 Inbox 설정을 추가합니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
INBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
INBOX_CONSUMER_NAME=artist-guild-worker \
pnpm start:worker
```

Vault 격리 이벤트를 실제 악성 파일 검사로 처리하려면 S3와 ClamAV 설정을 함께 제공합니다. 같은 Worker에서 `VAULT_SOURCE_BUCKET`이 있으면 PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF 제한 구조 검사도 활성화됩니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
INBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
VAULT_SOURCE_BUCKET=dev-artist-guild-source-vault \
CLAMAV_HOST=127.0.0.1 \
pnpm start:worker
```

검증된 source를 불변 key로 승격하고 raster 파생본을 생성하려면 별도 파생본 bucket을 함께 설정합니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
INBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
VAULT_SOURCE_BUCKET=dev-artist-guild-source-vault \
VAULT_PUBLIC_BUCKET=dev-artist-guild-public-derivatives \
VAULT_KMS_KEY_ID=alias/dev-artist-guild-vault \
pnpm start:worker
```

JPEG·PNG·WebP·TIFF, PDF 첫 페이지와 지원되는 8-bit PSD composite는 최대 2,048px WebP로 재인코딩되어 `available`이 된다. CMYK·Lab·16/32-bit 등 렌더러 정책 밖의 정상 PSD는 source만 승격하고 `validated`를 유지한다.

Google Cloud Vision Web Detection은 비용 발생을 막기 위해 명시적으로 활성화해야 한다. Application Default Credentials는 배포 환경에서 제공하며 credential 파일을 저장소에 커밋하지 않는다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
VAULT_PUBLIC_BUCKET=dev-artist-guild-public-derivatives \
GOOGLE_VISION_WEB_DETECTION_ENABLED=true \
GOOGLE_CLOUD_QUOTA_PROJECT=your-google-cloud-project \
pnpm start:worker
```

활성 작품의 최신 `available` WebP 중 파일 공개 범위가 `monitoring` 또는 `public`인 것만 공급자에게 전송한다. `private`은 외부 모니터링에서 제외한다. `public` 파생본은 API가 저장소 MIME·크기·SHA-256을 다시 확인한 뒤에만 짧은 GET 대상을 발급하며 원본은 공개하지 않는다. `vault.file.available`과 `work.activated` 이벤트가 최초 탐지를 보완하고 원본 key·해시·파일명·작품 메타데이터는 공급자 요청에 포함하지 않는다. 상세 정책은 [Vault 파일별 공개 범위](docs/vault-file-visibility.md)를 참고한다.

작품 등록 시 정기 모니터링 사용 여부와 60~43,200분 주기를 선택할 수 있고 `PATCH /v1/works/{workId}/monitoring`으로 변경한다. PostgreSQL Scheduler는 비활성 작품을 제외하고 작품별 주기가 지난 후보만 발행한다. 상세 정책은 [작품별 모니터링 설정](docs/work-monitoring-configuration.md)을 참고한다.

처음 사용하는 작업공간에는 Free entitlement가 생성되며 작품 3개·1GiB 저장량·월 30회 탐지·최소 일일 탐지 한도를 서비스와 PostgreSQL에서 강제한다. 웹과 `GET /v1/subscription`은 현재 한도·실사용량을 표시하고 작품 생성 폼도 최소 주기와 작품 한도를 반영한다. 공급자 중립 HMAC 또는 선택적 Stripe raw-body `v1` webhook adapter는 유료 플랜·상태·한도를 불변 리비전과 멱등 이벤트 원장으로 동기화한다. Stripe adapter는 test/live mode, workspace metadata와 price별 entitlement mapping을 fail-closed 검증하며 실제 계정 sandbox 계약 검증은 배포 전 별도로 수행한다. 상세 내용은 [구독 플랜·사용량 한도](docs/subscription-usage.md)를 참고한다.

계약 단가를 추정 비용에 반영하려면 `MONITORING_PROVIDER_PRICING_VERSION`, `MONITORING_PROVIDER_PRICE_CURRENCY`, `MONITORING_PROVIDER_UNIT_PRICE_MICROS`를 모두 설정한다. 설정하지 않은 요청 단위는 요약 API의 `unpricedRequestedUnits`에 포함된다. 이 값은 호출 시점 설정에 따른 추정치이며 공급자 청구 확정값이 아니다.

주기 재탐지는 integration event queue와 분리한 SQS 작업 queue를 사용한다. Worker와 Scheduler에 같은 `JOB_QUEUE_URL`을 설정하고 Scheduler를 명시적으로 활성화한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
JOB_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-jobs \
MONITORING_SCHEDULER_ENABLED=true \
MONITORING_INTERVAL_MS=86400000 \
pnpm start:scheduler
```

`MONITORING_INTERVAL_MS`는 작품별 간격을 반환하지 않는 legacy 후보 저장소의 호환 기본값이며, PostgreSQL에서는 작품 설정이 우선한다.

Worker는 동일 queue를 long polling하고 모든 이벤트·예약 작업을 `monitoring_runs` ledger로 멱등 처리한다.

청구 export 자동 fetch는 작업공간별 설정 API와 Scheduler로 활성화한다. 설정에는 사용자 정보·query·fragment가 없는 endpoint와 원문 token 대신 `env:VARIABLE_NAME` secret 참조를 저장하며, 한 작업공간·공급자 조합은 하나만 허용한다. 운영 Scheduler는 HTTPS·Bearer token·endpoint host 허용 목록을 모두 강제한다. 활성 target은 작업공간·설정 cursor로 배치 간 순환한다. 여러 Scheduler가 동시에 실행돼도 설정·기간별 PostgreSQL claim과 lease가 한 실행만 획득하고, attempt fencing으로 만료 실행자의 늦은 쓰기를 차단하며 실패 코드·시각과 재시도 횟수를 영속 보존한다.

Owner·Admin이 먼저 target을 등록한다.

```bash
curl -X POST http://127.0.0.1:4000/v1/monitoring/billing-fetch-configurations \
  -H 'content-type: application/json' \
  -H 'x-development-subject: owner-1' \
  -H 'x-workspace-id: 00000000-0000-4000-8000-000000000001' \
  -d '{
    "provider":"provider-billing-v1",
    "endpointUrl":"https://billing-adapter.example/v1/export",
    "authSecretReference":"env:PROVIDER_BILLING_TOKEN",
    "intervalMs":86400000,
    "lookbackMs":86400000
  }'
```

그다음 Scheduler에 secret 값과 허용 host를 주입한다. token 값은 DB·API 응답·실행 로그에 기록하지 않는다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
MONITORING_BILLING_FETCH_ENABLED=true \
MONITORING_BILLING_FETCH_ALLOWED_HOSTS=billing-adapter.example \
PROVIDER_BILLING_TOKEN=replace-with-secret \
MONITORING_BILLING_SOURCE_BUCKET=dev-artist-guild-billing-sources \
MONITORING_BILLING_SOURCE_KMS_KEY_ID=alias/dev-artist-guild-billing \
pnpm start:scheduler
```

adapter는 요청된 기간의 정규화 행과 실제 원문 byte를 base64로 반환한다. Scheduler는 원문 SHA-256을 직접 계산해 기존 멱등 import를 호출한 뒤 checksum·서버 암호화가 적용된 전용 S3 bucket에 결정적 key로 보관한다. PUT이 완료된 객체는 import와 연결된 불변 source 원장에 기록되어 작업공간 삭제 inventory의 근거가 된다.

adapter 성공 응답은 다음 JSON 경계를 따른다. `periodStartedAt`·`periodEndedAt`은 요청과 정확히 같아야 하고 `rows`는 수동 import와 동일한 최대 1,000행 계약이다.

```json
{
  "periodStartedAt": "2026-08-08T00:00:00.000Z",
  "periodEndedAt": "2026-08-08T23:59:59.999Z",
  "source": {
    "reference": "invoice-2026-08.csv",
    "contentType": "text/csv",
    "contentBase64": "aW52b2ljZSxsaW5lCg=="
  },
  "rows": []
}
```

수락된 라이선스의 만료 예정 알림은 같은 Scheduler에서 별도로 활성화한다. 모니터링 scheduler를 사용하지 않으면 `JOB_QUEUE_URL` 없이 실행할 수 있다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
LICENSE_EXPIRY_NOTIFICATIONS_ENABLED=true \
LICENSE_EXPIRY_NOTIFICATION_BATCH_SIZE=100 \
pnpm start:scheduler
```

라이선스 만료는 기본 14일 전 인앱 알림이며 사용자는 API에서 1~90일과 이메일 채널을 설정한다. 신규 탐지는 `detection.created` 이벤트를 Inbox Worker가 소비해 작업공간 구성원별로 기본 인앱 알림을 만든다. 두 유형의 이메일 채널은 사용자별로 따로 선택하며, 외부 전달은 Worker에 HTTPS JSON 공급자를 명시한 경우에만 실행한다. 탐지 알림 소비에는 Outbox와 연결된 `INBOX_QUEUE_URL`도 필요하다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
NOTIFICATION_EMAIL_PROVIDER_URL=https://mailer.example/v1/send \
NOTIFICATION_EMAIL_PROVIDER_AUTH_TOKEN=replace-with-secret \
pnpm start:worker
```

작업공간 이메일 초대 전달은 API의 별도 HTTPS JSON 공급자 경계다. 운영에서는 인증 token 대신 runtime secret 참조를 사용할 수 있고 수락 URL도 HTTPS여야 한다.

```bash
WORKSPACE_INVITATION_EMAIL_PROVIDER_ID=mail-v1 \
WORKSPACE_INVITATION_EMAIL_PROVIDER_URL=https://mailer.example/v1/invitations \
WORKSPACE_INVITATION_EMAIL_PROVIDER_AUTH_SECRET_REFERENCE=aws-secrets-manager:artist-guild/invitations#token \
WORKSPACE_INVITATION_ACCEPTANCE_BASE_URL=https://app.example/invitations/accept \
pnpm start:api
```

로컬 ClamAV는 loopback에만 노출되는 선택 profile로 실행할 수 있습니다.

```bash
docker compose --profile malware up -d clamav
```

PDF를 Worker와 분리된 kernel 경계에서 검사하려면 전용 profile을 빌드·실행합니다. 파서 자체는 외부 gateway가 없는 internal network에만 연결되고, 제한된 streaming gateway만 loopback `4100`에 게시됩니다.

```bash
PDF_SANDBOX_AUTH_TOKEN=local-pdf-secret \
docker compose --profile pdf-sandbox up -d --build pdf-sandbox pdf-sandbox-gateway
```

Worker에는 gateway URL과 같은 token을 전달합니다. `PDF_SANDBOX_SERVICE_URL`이 없으면 기존 로컬 자식 프로세스를 개발 fallback으로 사용합니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
VAULT_SOURCE_BUCKET=dev-artist-guild-source-vault \
PDF_SANDBOX_SERVICE_URL=http://127.0.0.1:4100 \
PDF_SANDBOX_AUTH_TOKEN=local-pdf-secret \
pnpm start:worker
```

상태 확인:

```bash
curl http://127.0.0.1:4100/health
```

Sharp native decoder와 PDF 첫 페이지 renderer를 Worker와 분리하려면 이미지 샌드박스 profile을 실행합니다. parser·decoder는 internal network에만 연결되고, 제한된 streaming gateway만 loopback `4200`에 게시됩니다.

```bash
IMAGE_SANDBOX_AUTH_TOKEN=local-image-secret \
docker compose --profile image-sandbox up -d --build image-sandbox image-sandbox-gateway
```

Worker에는 gateway URL과 같은 token을 전달합니다. 운영 환경은 `IMAGE_SANDBOX_SERVICE_URL` 또는 `IMAGE_SANDBOX_AUTH_TOKEN`이 없으면 publication handler를 구성하지 않고 fail-closed로 재시도하며, 이미지 서비스 자체도 token 없이 시작되지 않습니다. 비운영 환경만 로컬 Sharp fallback을 사용합니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
VAULT_SOURCE_BUCKET=dev-artist-guild-source-vault \
VAULT_PUBLIC_BUCKET=dev-artist-guild-public-derivatives \
IMAGE_SANDBOX_SERVICE_URL=http://127.0.0.1:4200 \
IMAGE_SANDBOX_AUTH_TOKEN=local-image-secret \
pnpm start:worker
```

상태 확인:

```bash
curl http://127.0.0.1:4200/health
```

공개 URL의 시각 증거는 Worker가 SSRF 검증을 거쳐 먼저 받은 HTML만 별도 Chromium sandbox에 전달합니다. renderer는 대상 URL을 직접 방문하지 않고 JavaScript·service worker·모든 network route를 차단하며, internal network에만 연결됩니다. 인증 gateway만 loopback `4300`에 게시됩니다.

```bash
BROWSER_SANDBOX_AUTH_TOKEN=local-browser-secret \
docker compose --profile browser-sandbox up -d --build browser-sandbox browser-sandbox-gateway
```

Worker에는 gateway의 render endpoint와 같은 token을 전달합니다. URL 캡처 bucket도 구성되어야 하며, 운영에서는 URL 또는 token 누락 시 browser screenshot 처리를 활성화하지 않습니다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
CASE_CAPTURE_BUCKET=dev-artist-guild-case-captures \
BROWSER_SANDBOX_SERVICE_URL=http://127.0.0.1:4300/v1/render \
BROWSER_SANDBOX_AUTH_TOKEN=local-browser-secret \
pnpm start:worker
```

상태 확인:

```bash
curl http://127.0.0.1:4300/health
```

실제 PostgreSQL 통합 테스트:

```bash
TEST_DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm test:postgres
```

## API 예시

작업공간 헤더는 모든 업무 API에서 필수입니다.

```bash
curl -H 'x-workspace-id: local-workspace' \
  http://127.0.0.1:4000/v1/works
```

```bash
curl -X POST \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"title":"봄의 초상","description":"첫 등록 작품"}' \
  http://127.0.0.1:4000/v1/works
```

작품을 활성화한 후 탐지 결과를 기록하고 검토할 수 있습니다.

```bash
curl -X PATCH \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"status":"active"}' \
  http://127.0.0.1:4000/v1/works/{workId}/status
```

```bash
curl -X POST \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"workId":"{workId}","provider":"provider-a","sourceUrl":"https://example.com/use","matchType":"similar"}' \
  http://127.0.0.1:4000/v1/detections
```

모니터링 실행 이력과 같은 기간의 상태·처리량 요약을 조회할 수 있습니다.

```bash
curl \
  -H 'x-workspace-id: local-workspace' \
  'http://127.0.0.1:4000/v1/monitoring/runs?status=completed&limit=50'
```

```bash
curl \
  -H 'x-workspace-id: local-workspace' \
  'http://127.0.0.1:4000/v1/monitoring/runs/summary'
```

OIDC 모드에서는 Bearer 토큰으로 작업공간을 만들고, 이후 업무 요청에 토큰과 작업공간 헤더를 함께 보냅니다.

```bash
curl -X POST \
  -H 'authorization: Bearer {accessToken}' \
  -H 'content-type: application/json' \
  --data '{"name":"나의 스튜디오"}' \
  http://127.0.0.1:4000/v1/workspaces
```

```bash
curl \
  -H 'authorization: Bearer {accessToken}' \
  -H 'x-workspace-id: {workspaceId}' \
  http://127.0.0.1:4000/v1/works
```

파일 업로드 세션은 클라이언트가 계산한 SHA-256, Content-Type과 크기를 고정합니다. 응답의 URL과 헤더로 직접 업로드한 후 완료 API를 호출하면 서버가 저장소의 실제 바이트를 다시 해시합니다.

```bash
curl -X POST \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"clientSha256":"{sha256}","contentType":"image/png","fileKind":"source","fileName":"original.png","sizeBytes":12345}' \
  http://127.0.0.1:4000/v1/works/{workId}/uploads
```

## 저장소 구조

```text
apps/
├── api/          REST API와 모듈 조립
├── browser-sandbox/ 제한된 Chromium screenshot 서비스·gateway
├── image-sandbox/ 제한된 Sharp 변환 서비스·gateway
├── pdf-sandbox/  제한된 PDF.js parsing 서비스·gateway
├── web/          사용자 웹 애플리케이션
├── worker/       비동기 작업 런타임
└── scheduler/    정기 작업 생성

packages/
├── contracts/       API·작업 메시지 계약
├── domain/          작품·탐지·사건 모델, 서비스와 포트
└── infrastructure/  인메모리·PostgreSQL 어댑터와 마이그레이션

docs/
├── artist-guild-product-plan.md
├── solution-proposal.md
├── system-architecture.md
├── work-provenance.md
├── core-rights-workflow.md
├── database-schema.md
├── postgres-persistence.md
├── transactional-outbox.md
├── identity-and-tenant-isolation.md
├── vault-upload.md
├── vault-malware-scanning.md
├── vault-format-validation.md
├── vault-publication.md
├── monitoring-provider.md
├── monitoring-operations.md
└── implementation-skeleton.md

deploy/
├── aws/
│   ├── sqs-jobs.yaml
│   ├── sqs-outbox.yaml
│   └── s3-vault.yaml
├── browser-sandbox/
│   └── Dockerfile
├── image-sandbox/
│   └── Dockerfile
└── pdf-sandbox/
    └── Dockerfile
```

## 다음 구현 순서

1. 실제 DocuSign sandbox 계정의 Connect·OAuth·메일/서명 UX·완료 인증서 계약 테스트와 관할별 법률 검토
2. 실제 Stripe 계정 sandbox 계약 테스트 또는 선택된 타 결제대행사 adapter
3. TSA preflight·과거 증명 재검증 정기 gate와 Prometheus scraper·alert rule 운영 배포

## 문서

- [제품 기획안](./docs/artist-guild-product-plan.md)
- [솔루션 제안서](./docs/solution-proposal.md)
- [시스템 아키텍처](./docs/system-architecture.md)
- [작품 창작 출처와 메타데이터 리비전](./docs/work-provenance.md)
- [신청자 활동 사실 공개와 Directory 경계](./docs/subject-activity-disclosures.md)
- [핵심 권리 관리 흐름](./docs/core-rights-workflow.md)
- [데이터베이스 스키마](./docs/database-schema.md)
- [PostgreSQL 영속화](./docs/postgres-persistence.md)
- [목록 API cursor 페이지네이션](./docs/cursor-pagination.md)
- [감사 이벤트 내보내기](./docs/audit-export.md)
- [작업공간 전체 데이터 내보내기](./docs/workspace-data-export.md)
- [Outbox·Inbox 보존과 지연 관측성](./docs/event-operations.md)
- [SQS DLQ 점검·재처리](./docs/sqs-dlq-redrive.md)
- [PostgreSQL 백업·복구 운영](./docs/postgres-backup-restore.md)
- [TSA 인증서·정책 교체와 과거 증명 재검증](./docs/evidence-tsa-rotation.md)
- [외부 전자서명 봉투와 완료 증명](./docs/license-signatures.md)
- [Transactional Outbox](./docs/transactional-outbox.md)
- [Identity & Tenant Isolation](./docs/identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./docs/vault-upload.md)
- [Vault 악성 파일 검사](./docs/vault-malware-scanning.md)
- [공개 파생본 기반 이미지 탐지 공급자](./docs/monitoring-provider.md)
- [모니터링 실행 이력과 운영 요약](./docs/monitoring-operations.md)
- [구조화 라이선스와 탐지 승인](./docs/licensing.md)
- [라이선스 갱신 체인](./docs/license-renewals.md)
- [라이선스 불변 PDF 문서](./docs/license-documents.md)
- [라이선스 만료 예정 알림](./docs/license-expiration-notifications.md)
- [신규 탐지 알림](./docs/detection-notifications.md)
- [라이선스 구매자 제한 수락 세션](./docs/license-acceptance-sessions.md)
- [작업공간 보존 정책 기반 삭제](./docs/workspace-deletion.md)
- [서명 증거 manifest와 PDF 패키지](./docs/evidence-packages.md)
- [사건 공개 URL 캡처](./docs/case-url-capture.md)
- [사건 사용자 제출 증거 첨부](./docs/case-evidence-attachments.md)
- [사건 대응 문서 초안과 승인](./docs/case-response-drafts.md)
- [승인 대응 문서 발송·수신 원장](./docs/case-response-delivery.md)
- [Vault 이미지 제한 구조 검증](./docs/vault-format-validation.md)
- [Vault 불변 원본·공개 파생본](./docs/vault-publication.md)
- [구현 현황](./docs/implementation-skeleton.md)
