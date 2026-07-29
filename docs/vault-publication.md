# Vault 불변 원본·공개 파생본

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-07-29 |
| 상태 전이 | `validated → available` 또는 `validated` 유지 |
| 원본 저장소 | 비공개 Source Vault의 `source/` prefix |
| 파생본 저장소 | 별도 비공개 Public Derivative bucket |
| 구현 파생본 | JPEG·PNG·WebP·TIFF 첫 이미지의 WebP 재인코딩 |

## 1. 목적

검증된 사용자 원본을 격리 prefix에서 불변 key로 승격하고, 외부 모니터링이나 향후 미리보기에서 원본 대신 사용할 제한된 파생본을 만든다. `public`은 원본과 분리된 배포 목적을 뜻하며 S3 bucket 자체를 익명 공개한다는 의미가 아니다.

클라이언트는 `source`만 업로드할 수 있다. `public` 파생본과 해당 해시·크기·처리기 기록은 서버만 생성한다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    participant Queue as Inbox event
    participant Worker
    participant DB as PostgreSQL
    participant Source as Source Vault
    participant Codec as Sharp transformer
    participant Public as Derivative Vault

    Queue->>Worker: vault.file.validated
    Worker->>DB: validated 파일 조회
    Worker->>Source: quarantine key를 source key로 server-side copy
    Source-->>Worker: SHA-256 checksum
    Worker->>DB: object_key + source_stored_at
    alt JPEG, PNG, WebP, TIFF
        Worker->>Source: 불변 source GET stream
        Worker->>Codec: 크기 제한 decode + 첫 이미지 + auto-orient
        Codec-->>Worker: 최대 2048px WebP
        Worker->>Public: checksum·암호화 PUT
        Worker->>DB: derivative metadata + available + outbox event
    else PSD 또는 PDF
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

`sharp-webp-v1`의 기본 정책:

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

Sharp의 공식 입력 목록에는 JPEG·PNG·WebP·TIFF가 포함된다. PSD는 포함되지 않고 PDF 입력은 별도 libvips 빌드 조건이 있으므로 현재 Worker는 두 형식을 임의로 디코딩하지 않는다. 자세한 지원 범위는 [Sharp constructor 문서](https://sharp.pixelplumbing.com/api-constructor/)를 기준으로 한다.

재인코딩은 EXIF 방향을 픽셀에 적용한 뒤 크기를 제한한다. Sharp는 기본 출력에서 EXIF·ICC·XMP 등 메타데이터를 제거하므로 원본 위치 정보나 작성 도구 정보가 파생본에 전달되지 않는다. 이 기본 동작은 [Sharp output 문서](https://sharp.pixelplumbing.com/api-output/)에 명시돼 있다.

PSD·PDF도 구조 검증 뒤 source 불변 위치에는 승격된다. 다만 별도 제한 렌더러가 없으므로 `available`로 바꾸지 않고 `validated`에 남는다.

## 5. 상태와 이벤트

| 상태 | 조건 | 이벤트 |
| --- | --- | --- |
| `validated` | 형식 검증 완료, source 승격 전 또는 지원 파생본 처리기 없음 | 기존 `vault.file.validated` |
| `available` | source 승격과 파생본 저장·메타데이터 기록 완료 | `vault.file.available` |

`available` 응답에는 파생본 MIME, SHA-256, 크기, 너비·높이, 처리기와 생성 시각이 포함된다. 내부 source·파생본 object key와 bucket 이름은 API 응답에서 제외한다.

이미 `available`인 파일은 재전달 이벤트에서 객체를 다시 읽거나 쓰지 않는다. 지원하지 않는 PSD·PDF는 source 승격 뒤 `validated`로 멱등 반환한다.

Worker는 새 SQS 메시지뿐 아니라 PostgreSQL에 남은 과거 `vault.file.validated` Outbox 이력도 polling한다. SQS와 backfill은 같은 `(consumer_name, event_id)` Inbox receipt를 claim하므로 동시에 발견해도 publication handler는 한 번만 실행된다.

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
| `DERIVATIVE_TIMEOUT_MS` | `30000` | Sharp 처리 timeout |
| `VAULT_PUBLICATION_BACKFILL_BATCH_SIZE` | `10` | validated 이력 poll 크기 |
| `VAULT_PUBLICATION_BACKFILL_RETRY_DELAY_MS` | `30000` | 실패 이력 재시도 지연 |
| `VAULT_PUBLICATION_BACKFILL_MAX_ATTEMPTS` | `5` | 이력 자동 claim 상한 |

두 bucket 변수가 모두 있어야 publication handler가 활성화된다. 구성이 없는 상태에서 `vault.file.validated` 이벤트가 도착하면 fail-closed로 실패하며 Inbox·SQS 재시도 대상이 된다.

## 7. 배포와 권한

[`deploy/aws/s3-vault.yaml`](../deploy/aws/s3-vault.yaml)은 Source Vault와 Public Derivative bucket을 분리한다. 둘 다 KMS 암호화, versioning, 모든 공개 접근 차단과 HTTPS 강제를 적용한다. 파생본의 이전 object version은 30일 뒤 만료한다.

Worker 역할에 필요한 최소 권한:

- Source Vault `quarantine/`: `s3:GetObject`
- Source Vault `source/`: `s3:GetObject`, `s3:PutObject`
- Public Derivative `public/`: `s3:PutObject`
- 두 bucket에서 사용하는 key의 필요한 KMS encrypt/decrypt 권한

현재 다운로드 URL이나 익명 공개 정책은 제공하지 않는다. 모니터링 공급자 전송은 저장된 파생본을 읽는 별도 최소 권한 adapter로 연결해야 한다.

## 8. 현재 한계와 다음 보강

- Sharp decoder는 Worker 프로세스 안에서 실행한다. 구조 preflight, byte·pixel·timeout 상한은 적용되지만 native decoder를 전용 non-root·read-only container로 격리하는 작업이 남아 있다.
- PSD·PDF용 안전 렌더러가 없어 해당 형식은 `validated`에 머문다.
- `available` 파생본의 다운로드·서명 URL API는 아직 없다.
- 모니터링 공급자 전송과 파생본 보존·재생성 정책은 아직 없다.
