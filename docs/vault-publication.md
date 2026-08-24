# Vault 불변 원본·공개 파생본

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.4 |
| 기준일 | 2026-08-20 |
| 상태 전이 | `validated → available` 또는 `validated` 유지 |
| 원본 저장소 | 비공개 Source Vault의 `source/` prefix |
| 파생본 저장소 | 별도 비공개 Public Derivative bucket |
| 구현 파생본 | JPEG·PNG·WebP·TIFF 첫 이미지, PDF 첫 페이지, 제한 PSD composite의 WebP 재인코딩 |

## 1. 목적

검증된 사용자 원본을 격리 prefix에서 불변 key로 승격하고, 외부 모니터링이나 향후 미리보기에서 원본 대신 사용할 제한된 파생본을 만든다. `public`은 원본과 분리된 배포 목적을 뜻하며 S3 bucket 자체를 익명 공개한다는 의미가 아니다.

클라이언트는 `source`만 업로드할 수 있다. `public` 파생본과 해당 해시·크기·처리기 기록은 서버만 생성한다.

수동 복구 API `POST /v1/vault/files/{fileId}/reprocess`는 현재 상태가 `verified`이면 형식 검사, `validated`이면 publication 작업을 기존 Worker 큐에 요청한다. 이미 `available`이거나 `rejected`인 터미널 파일은 재처리하지 않으며, API 프로세스에는 decoder·원본 처리 권한을 추가하지 않는다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    participant Queue as Inbox event
    participant Worker
    participant DB as PostgreSQL
    participant Source as Source Vault
    participant Codec as Image sandbox
    participant Public as Derivative Vault

    Queue->>Worker: vault.file.validated
    Worker->>DB: validated 파일 조회
    Worker->>Source: quarantine key를 source key로 server-side copy
    Source-->>Worker: SHA-256 checksum
    Worker->>DB: object_key + source_stored_at
    alt JPEG, PNG, WebP, TIFF, PDF 또는 지원 PSD
        Worker->>Source: 불변 source GET stream
        Worker->>Codec: 인증된 stream + Content-Type
        Codec->>Codec: raster·PSD composite decode 또는 PDF 첫 페이지 render
        Codec-->>Worker: 최대 2048px WebP + 치수·processor
        Worker->>Public: checksum·암호화 PUT
        Worker->>DB: derivative metadata + available + outbox event
    else renderer 정책 밖의 정상 PSD
        Worker-->>DB: validated 유지
    end
```

원본 승격 기록은 파생본 처리 전에 별도 트랜잭션으로 저장한다. 디코더 장애가 나면 검증된 원본의 불변 key를 잃지 않고 이벤트 재시도 시 그 위치부터 다시 시작한다.

## 3. 객체 key와 무결성

```text
quarantine/{workspaceId}/{workId}/{fileId}
source/{workspaceId}/{workId}/{fileId}/{sourceSha256}
public/{workspaceId}/{workId}/{fileId}/monitoring-v1.webp
```

- key에는 사용자 파일명을 넣지 않는다.
- source copy 응답의 Base64 SHA-256을 검증된 원본 해시와 비교한다.
- 파생본 PUT 전에 실제 출력 바이트의 SHA-256과 크기를 계산한다.
- source·파생본 key는 결정적이므로 같은 이벤트를 재처리해도 같은 논리 객체에 수렴한다.
- `source_stored_at`이 기록된 뒤 원본 key·SHA-256·기록 시각은 PostgreSQL trigger가 변경을 거부한다.
- `derivative_created_at`이 기록된 뒤 파생본 key·MIME·해시·크기·치수·처리기·기록 시각도 변경할 수 없다.
- quarantine 객체는 즉시 삭제하지 않고 bucket lifecycle로 7일 뒤 만료한다. copy와 DB commit 사이의 실패를 안전하게 재시도하기 위한 선택이다.

## 4. 파생본 정책

Sharp 파생본의 공통 정책:

| 항목 | 값 |
| --- | ---: |
| 지원 입력 | `image/jpeg`, `image/png`, `image/webp`, `image/tiff` |
| 출력 | `image/webp` |
| 최대 한 변 | 2,048 px |
| 확대 | 하지 않음 |
| 입력 최대 크기 | 100 MiB |
| 입력 최대 channel | 5 |
| 입력 최대 픽셀 | 100,000,000 |
| 출력 최대 크기 | 16 MiB |
| 처리 timeout | 30초 |
| WebP quality | 82 |
| alpha quality | 90 |
| 다중 이미지 | 첫 frame/page만 사용 |

Sharp의 공식 입력 목록에는 JPEG·PNG·WebP·TIFF가 포함된다. PSD는 포함되지 않고 PDF 입력은 별도 libvips 빌드 조건이 있으므로 PDF는 Sharp에 맡기지 않는다. 자세한 raster 지원 범위는 [Sharp constructor 문서](https://sharp.pixelplumbing.com/api-constructor/)를 기준으로 한다.

재인코딩은 EXIF 방향을 픽셀에 적용한 뒤 크기를 제한한다. Sharp는 기본 출력에서 EXIF·ICC·XMP 등 메타데이터를 제거하므로 원본 위치 정보나 작성 도구 정보가 파생본에 전달되지 않는다. 이 기본 동작은 [Sharp output 문서](https://sharp.pixelplumbing.com/api-output/)에 명시돼 있다.

운영 처리기는 `sharp-container-v1`이다. Worker는 source stream을 인증된 이미지 gateway로 보내고 응답 MIME, byte 상한, 양의 너비·높이와 processor를 검증한 뒤에만 파생본을 저장한다. 서비스 거부·timeout·비정상 응답은 상태를 전환하지 않고 Inbox·SQS 재시도로 돌린다. 비운영 환경의 명시적 fallback만 Worker 안의 `sharp-webp-v1`을 사용한다.

PDF는 같은 container에서 PDF.js로 첫 페이지만 렌더링한다. 기본 2배 scale을 적용하되 최대 한 변 2,048px, 최대 16,777,216 render 픽셀, 입력·embedded image·페이지 수·페이지 크기·출력 크기와 timeout 상한을 둔다. annotation과 pure XFA를 렌더링하지 않고 흰 배경으로 합성한 뒤 Sharp를 거쳐 ICC를 포함한 메타데이터를 제거한다. 운영 processor는 `pdfjs-container-v1`이다. 처리 흐름은 PDF.js의 [`getDocument`](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html)와 [`PDFPageProxy.render`](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib-PDFPageProxy.html) 계약을 따른다.

PSD는 구조 검증을 통과한 version 1 composite image만 별도 decoder로 처리한다. 8-bit RGB·Grayscale·Indexed color, Raw·PackBits RLE·ZIP·ZIP Prediction 압축을 지원하며 layer 개별 데이터는 렌더링하지 않는다. 원본은 최대 25,000,000 pixel, composite 복원 데이터는 최대 128 MiB로 제한하고 RGBA로 합성한 뒤 Sharp로 최대 2,048px WebP를 생성한다. 운영 processor는 `psd-container-v1`이다.

Bitmap·CMYK·Multichannel·Duotone·Lab, 1/16/32-bit, 필수 color channel이 부족한 파일과 PSD renderer 자원 상한을 넘는 정상 파일은 변환 실패로 재시도하지 않는다. Image Sandbox가 `204 No Content`로 정책상 제외를 알리면 source만 불변 위치에 승격된 `validated` 상태를 멱등 유지한다. 구조 오류, decoder 장애, timeout과 비정상 응답은 계속 재시도 가능한 실패다.

## 5. 상태와 이벤트

| 상태 | 조건 | 이벤트 |
| --- | --- | --- |
| `validated` | 형식 검증 완료, source 승격 전 또는 renderer 정책상 파생본 없음 | 기존 `vault.file.validated` |
| `available` | source 승격과 파생본 저장·메타데이터 기록 완료 | `vault.file.available` |

`available` 응답에는 파생본 MIME, SHA-256, 크기, 너비·높이, 처리기와 생성 시각이 포함된다. 내부 source·파생본 object key와 bucket 이름은 API 응답에서 제외한다.

이미 `available`인 파일은 재전달 이벤트에서 객체를 다시 읽거나 쓰지 않는다. renderer 정책 밖의 정상 PSD는 source 승격 뒤 `validated`로 멱등 반환한다.

Worker는 새 SQS 메시지뿐 아니라 PostgreSQL에 남은 과거 `vault.file.validated` Outbox 이력도 polling한다. SQS와 backfill은 같은 `(consumer_name, event_id)` Inbox receipt를 claim하므로 동시에 발견해도 publication handler는 한 번만 실행된다.

선택적 Google Vision 모니터링이 활성화되면 `vault.file.available` 이벤트가 활성 작품의 최신 `monitoring` 또는 `public` WebP를 첫 탐지 입력으로 사용한다. `private` 파일은 도메인 실행과 PostgreSQL 스케줄 후보에서 모두 제외한다. 모니터링 adapter에는 Source Vault 저장소를 주입하지 않는다. 상세 경계는 [공개 파생본 기반 이미지 탐지 공급자](./monitoring-provider.md)를 참고한다.

## 6. Worker 설정

| 변수 | 기본값 | 설명 |
| --- | ---: | --- |
| `VAULT_SOURCE_BUCKET` | 없음 | quarantine·불변 source bucket |
| `VAULT_PUBLIC_BUCKET` | 없음 | 비공개 파생본 bucket |
| `VAULT_KMS_KEY_ID` | 없음 | source bucket PUT·copy KMS key |
| `VAULT_PUBLIC_KMS_KEY_ID` | source key | 파생본 bucket KMS key |
| `DERIVATIVE_MAX_DIMENSION` | `2048` | 출력 한 변 최대 px |
| `DERIVATIVE_MAX_INPUT_BYTES` | `104857600` | 입력 byte 상한 |
| `DERIVATIVE_MAX_INPUT_CHANNELS` | `5` | decoder channel 상한 |
| `DERIVATIVE_MAX_INPUT_PIXELS` | `100000000` | decoder 픽셀 상한 |
| `DERIVATIVE_MAX_OUTPUT_BYTES` | `16777216` | 출력 byte 상한 |
| `DERIVATIVE_TIMEOUT_MS` | `30000` | raster·PDF·PSD 변환 timeout |
| `PDF_DERIVATIVE_RENDER_SCALE` | `2` | PDF 첫 페이지 기본 render 배율 |
| `PDF_DERIVATIVE_MAX_RENDER_PIXELS` | `16777216` | PDF canvas 픽셀 상한 |
| `PDF_MAX_PAGES` | `500` | PDF 문서 page 수 상한 |
| `PDF_MAX_PAGE_DIMENSION` | `20000` | PDF page 한 변 point 상한 |
| `PDF_MAX_IMAGE_PIXELS` | `100000000` | embedded image 픽셀 상한 |
| `PSD_DERIVATIVE_MAX_SOURCE_PIXELS` | `25000000` | PSD renderer 원본 픽셀 상한 |
| `PSD_DERIVATIVE_MAX_DECODED_BYTES` | `134217728` | PSD composite 복원 byte 상한 |
| `IMAGE_SANDBOX_SERVICE_URL` | 없음 | 이미지 container gateway URL |
| `IMAGE_SANDBOX_SERVICE_TIMEOUT_MS` | `60000` | Worker의 전체 service 요청 timeout |
| `IMAGE_SANDBOX_AUTH_TOKEN` | 없음 | Worker와 image service의 공유 Bearer token |
| `VAULT_PUBLICATION_BACKFILL_BATCH_SIZE` | `10` | validated 이력 poll 크기 |
| `VAULT_PUBLICATION_BACKFILL_RETRY_DELAY_MS` | `30000` | 실패 이력 재시도 지연 |
| `VAULT_PUBLICATION_BACKFILL_MAX_ATTEMPTS` | `5` | 이력 자동 claim 상한 |

두 bucket 변수가 모두 있어야 publication handler가 활성화된다. 운영 환경에서는 이미지 서비스 URL과 인증 token도 필요하며, 이미지 서비스 자체도 token 없이 시작되지 않는다. 구성이 없는 상태에서 `vault.file.validated` 이벤트가 도착하면 fail-closed로 실패하며 Inbox·SQS 재시도 대상이 된다. 로컬 Sharp fallback은 비운영 환경에서만 조립된다.

## 7. 배포와 권한

[`deploy/aws/s3-vault.yaml`](../deploy/aws/s3-vault.yaml)은 Source Vault와 Public Derivative bucket을 분리한다. 둘 다 KMS 암호화, versioning, 모든 공개 접근 차단과 HTTPS 강제를 적용한다. 파생본의 이전 object version은 30일 뒤 만료한다.

[`deploy/image-sandbox/Dockerfile`](../deploy/image-sandbox/Dockerfile)과 Compose `image-sandbox` profile은 native decoder와 PDF renderer를 Worker와 다른 kernel·자원 경계에 둔다. parser·decoder는 비루트 사용자, read-only root filesystem, 모든 Linux capability 제거, `no-new-privileges`, PID·메모리·CPU 상한과 16 MiB `noexec` 임시 영역으로 실행된다. 외부 통신이 막힌 internal network에는 parser·decoder만 두고, gateway가 인증·경로·헤더를 제한해 loopback ingress와 연결한다.

Worker 역할에 필요한 최소 권한:

- Source Vault `quarantine/`: `s3:GetObject`
- Source Vault `source/`: `s3:GetObject`, `s3:PutObject`
- Public Derivative `public/`: publication은 `s3:PutObject`, monitoring은 `s3:GetObject`
- 두 bucket에서 사용하는 key의 필요한 KMS encrypt/decrypt 권한

`public` 파일은 익명 API가 파생본의 현재 MIME·크기·SHA-256을 전체 재검증한 뒤 기본 5분 GET 대상을 발급한다. `private`와 `monitoring`은 404로 숨기며 source 원본은 어떤 공개 범위에서도 공개 경로에 연결하지 않는다. 상세 정책은 [Vault 파일별 공개 범위](./vault-file-visibility.md)를 참고한다. Google Vision monitoring adapter는 별도 Public Derivative 읽기 권한으로 저장된 WebP만 전송한다.

## 8. 현재 한계와 다음 보강

- PSD CMYK·Lab·고 bit-depth 등 renderer 정책 밖의 composite는 `validated`에 머문다.
- 이미 발급한 단기 URL을 범위 철회 즉시 강제 만료시키지는 못하므로 기본 5분 TTL 안에서는 유효할 수 있다.
- 모니터링 실행 ledger·주기 scheduler, 허용 목록 자동·소급 승인과 유효 라이선스 도메인 자동 승인은 구현했다. 샌드박스 관측 지표와 파생본 보존·재생성 정책은 아직 없다.
