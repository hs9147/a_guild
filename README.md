# Artist Guild

상업 일러스트레이터의 작품 원본, 창작 이력, 무단 사용 탐지, 사건 대응과 라이선스를 연결하기 위한 MVP 모노레포입니다.

## 현재 구현

- Next.js 기반 웹 대시보드
- Fastify 기반 REST API
- 작업공간별 작품 생성·조회·상태 관리
- OIDC 액세스 토큰 검증과 Workspace Membership 역할 권한
- 탐지 URL 정규화, 반복 결과 중복 제거와 사용자 판정
- 무단 사용 의심 결과의 사건 전환과 상태 타임라인
- 작품·탐지·사건 도메인과 저장소 포트
- PostgreSQL 작품·탐지·사건 저장소와 버전 마이그레이션
- PostgreSQL Workspace·Membership 저장과 업무 테이블 RLS
- 작품 파일 버전, 단기 업로드 URL, 서버 SHA-256과 magic bytes 검증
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
- 공개 WebP 파생본만 전송하는 Google Cloud Vision Web Detection 어댑터
- 탐지 결과의 full·partial·similar 정규화와 PostgreSQL 중복 병합
- 작업공간·작품별 허용 도메인과 pending 탐지 자동 승인
- 허용 도메인 수정과 사용자 요청 기반 pending 탐지 소급 승인
- 최근 24시간 기본 범위의 모니터링 실행 이력·운영 요약 API
- 공급자 요청 시도·결과·요청 단위를 보존하는 사용량 원장
- 호출 시점 단가 버전·통화 스냅샷과 상태별 추정 비용
- 호출별 불변 청구 대조와 통화별 운영자 확정 비용
- 데이터베이스 미설정 시 사용하는 인메모리 저장소
- Outbox claim·지수 백오프·JSON Lines/SQS 발행 워커
- 스케줄러 프로세스 골격
- 공통 API 계약
- 타입 검사, 단위·통합 테스트와 프로덕션 빌드

`DATABASE_URL`을 설정하면 작품·탐지·사건 데이터와 Outbox·Inbox 상태가 PostgreSQL에 보존됩니다. 설정하지 않으면 API는 인메모리 저장소로 실행되며 재시작 시 초기화됩니다. Worker에 `OUTBOX_QUEUE_URL`을 추가하면 SQS publisher가, `INBOX_QUEUE_URL`을 추가하면 멱등 consumer가 활성화됩니다.

OIDC 변수가 없으면 비운영 환경에서만 로컬 개발 모드로 실행됩니다. `NODE_ENV=production`에서는 OIDC 설정이 없으면 API가 시작되지 않습니다.

운영 환경은 `VAULT_SOURCE_BUCKET`도 필수입니다. 설정하지 않은 개발 환경에서는 재시작 시 초기화되는 인메모리 Vault를 사용합니다.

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

```bash
DATABASE_URL=postgresql://runtime-user:password@db.example.internal/artist_guild \
OIDC_ISSUER=https://identity.example.com/ \
OIDC_AUDIENCE=artist-guild-api \
OIDC_JWKS_URL=https://identity.example.com/.well-known/jwks.json \
VAULT_SOURCE_BUCKET=prod-artist-guild-source-vault \
VAULT_KMS_KEY_ID=arn:aws:kms:ap-northeast-2:123456789012:key/example \
NODE_ENV=production \
pnpm start:api
```

운영 모드에서는 기본적으로 API가 마이그레이션을 실행하지 않습니다. 배포 단계에서 별도 마이그레이션 계정으로 `pnpm db:migrate`를 실행하세요. 운영 API의 데이터베이스 역할은 superuser나 `BYPASSRLS`가 아니어야 RLS가 적용됩니다.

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

활성 작품의 최신 `available` WebP만 공급자에게 전송한다. `vault.file.available`과 `work.activated` 이벤트가 최초 탐지를 보완하며 원본 key·해시·파일명·작품 메타데이터는 요청에 포함하지 않는다.

계약 단가를 추정 비용에 반영하려면 `MONITORING_PROVIDER_PRICING_VERSION`, `MONITORING_PROVIDER_PRICE_CURRENCY`, `MONITORING_PROVIDER_UNIT_PRICE_MICROS`를 모두 설정한다. 설정하지 않은 요청 단위는 요약 API의 `unpricedRequestedUnits`에 포함된다. 이 값은 호출 시점 설정에 따른 추정치이며 공급자 청구 확정값이 아니다.

주기 재탐지는 integration event queue와 분리한 SQS 작업 queue를 사용한다. Worker와 Scheduler에 같은 `JOB_QUEUE_URL`을 설정하고 Scheduler를 명시적으로 활성화한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
JOB_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-jobs \
MONITORING_SCHEDULER_ENABLED=true \
MONITORING_INTERVAL_MS=86400000 \
pnpm start:scheduler
```

Worker는 동일 queue를 long polling하고 모든 이벤트·예약 작업을 `monitoring_runs` ledger로 멱등 처리한다.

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
├── image-sandbox/
│   └── Dockerfile
└── pdf-sandbox/
    └── Dockerfile
```

## 다음 구현 순서

1. 공급자 요청 ID·청구서 자동 가져오기와 정정 감사 이력
2. 라이선스 구매자·도메인 연동
3. 증거 패키지와 사건 캡처
4. 추가 업무 handler와 sandbox 운영 지표
5. 데이터베이스 런타임 역할·백업·복구 자동화

## 문서

- [제품 기획안](./docs/artist-guild-product-plan.md)
- [솔루션 제안서](./docs/solution-proposal.md)
- [시스템 아키텍처](./docs/system-architecture.md)
- [핵심 권리 관리 흐름](./docs/core-rights-workflow.md)
- [데이터베이스 스키마](./docs/database-schema.md)
- [PostgreSQL 영속화](./docs/postgres-persistence.md)
- [Transactional Outbox](./docs/transactional-outbox.md)
- [Identity & Tenant Isolation](./docs/identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./docs/vault-upload.md)
- [Vault 악성 파일 검사](./docs/vault-malware-scanning.md)
- [공개 파생본 기반 이미지 탐지 공급자](./docs/monitoring-provider.md)
- [모니터링 실행 이력과 운영 요약](./docs/monitoring-operations.md)
- [Vault 이미지 제한 구조 검증](./docs/vault-format-validation.md)
- [Vault 불변 원본·공개 파생본](./docs/vault-publication.md)
- [구현 현황](./docs/implementation-skeleton.md)
