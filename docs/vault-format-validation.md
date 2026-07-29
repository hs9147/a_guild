# Vault 제한 구조 검증

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.8 |
| 기준일 | 2026-07-29 |
| 구현 형식 | PNG, JPEG, 정적·Animated WebP, Classic TIFF, PSD, PDF |
| 상태 전이 | `verified → validated` 또는 `rejected` |
| 검사 방식 | 메모리 제한 스트리밍 구조 preflight |

## 1. 목적

magic bytes와 ClamAV를 통과한 파일을 곧바로 공개 처리하지 않고, 형식 자체의 구조와 자원 상한을 한 단계 더 확인한다. 현재 허용된 PNG, JPEG, 정적·Animated WebP, Classic TIFF, PSD와 PDF 모두에 적용한다.

Worker는 `vault.file.verified` 이벤트를 소비하고 격리 객체를 다시 스트리밍한다. 성공하면 `validated`와 `vault.file.validated`, 구조 위반이면 `rejected`와 `vault.file.rejected`를 파일 레코드와 같은 PostgreSQL 트랜잭션에 저장한다.

Worker는 새 SQS 전달뿐 아니라 PostgreSQL에 남은 과거 `vault.file.verified` Outbox 이벤트도 polling한다. 두 경로가 동일한 `(consumer_name, event_id)` Inbox receipt를 claim하므로 여러 Worker와 SQS·backfill이 경쟁해도 한 handler만 실행된다. 실패 receipt는 기본 30초 뒤 재시도하며 기본 5회에 도달하면 자동 후보에서 제외한다.

backfill 대상의 기준은 RLS가 적용된 `vault_files` 전역 조회가 아니라 원래 상태 전이와 같은 트랜잭션에서 저장된 Outbox 이벤트다. 따라서 backfill 완료 전에는 `vault.file.verified` 이벤트를 정리하면 안 되며, 이벤트 없이 수동으로 만든 legacy 행은 별도 보정 명령이 필요하다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    participant Queue as SQS Inbox
    participant History as PostgreSQL Outbox History
    participant Inbox as PostgreSQL Inbox Receipt
    participant Worker
    participant DB as PostgreSQL
    participant Store as S3 Source Vault
    participant Parser as Format structure v1

    Queue->>Worker: 새 vault.file.verified
    History->>Worker: 과거 verified 후보
    Worker->>Inbox: 동일 consumer + event claim
    Worker->>DB: Vault 파일 조회
    Worker->>Store: 격리 객체 GET stream
    Worker->>Parser: MIME별 제한 스트림
    alt 구조 통과
        Worker->>DB: validated + vault.file.validated
    else 형식 종결 뒤 후행 데이터
        Worker->>DB: rejected + polyglot_suspected
    else 구조·순서·상한 위반
        Worker->>DB: rejected + file_structure_invalid
    else 저장소·격리 프로세스 시작 오류
        Worker-->>Queue: handler 실패, 메시지 유지
    end
```

## 3. PNG 구조 규칙

`png-structure-v1`은 다음 항목을 검사한다.

- 8바이트 PNG signature
- 첫 청크 `IHDR`, 마지막 청크 `IEND`
- `IHDR` 길이, 너비·높이, color type과 bit depth 조합
- compression method, filter method, interlace method
- 청크 이름의 ASCII·reserved bit 규칙
- 모든 청크의 CRC-32
- 알 수 없는 critical 청크 거부
- `PLTE` 크기·위치와 indexed-color 필수 조건
- 하나 이상의 `IDAT`와 `IDAT` 청크 연속성
- `IEND` 길이 0
- `IEND` 뒤 데이터 부재

W3C PNG 3판은 PNG datastream이 signature로 시작하고 `IHDR` 뒤 청크들로 구성되며 `IEND`로 끝나야 하고, `IEND` 뒤에는 다른 내용이 없어야 한다고 정의한다. 구현은 이 종결 규칙을 polyglot 위험 분류에 사용한다.

## 4. JPEG 구조 규칙

`jpeg-structure-v1`은 일반적인 8-bit Huffman baseline·extended sequential·progressive JPEG를 대상으로 다음 항목을 검사한다.

- `SOI` 시작과 `EOI` 종결
- marker prefix, fill byte와 segment 길이
- `DQT` table precision·식별자·0이 아닌 quantization 값
- `DHT` table class·식별자·code length별 symbol 수
- 지원 `SOF0`, `SOF1`, `SOF2`와 frame component
- 너비·높이·sampling factor·quantization table selector
- `SOS` component, Huffman table selector와 spectral 범위
- entropy 구간의 stuffed `FF00`과 restart marker
- 하나 이상의 entropy byte
- `EOI` 뒤 데이터 부재

산술 부호화, lossless, differential·hierarchical JPEG coding process는 이번 정책에서 거부한다. APPn과 COM payload는 크기 제한 안에서 통과시키되 내부 메타데이터 의미는 해석하지 않는다.

## 5. WebP 구조 규칙

`webp-structure-v2`는 정적·Animated WebP를 대상으로 다음 항목을 검사한다.

- `RIFF`와 `WEBP` FourCC
- RIFF 선언 크기와 실제 스트림 종결 일치
- chunk 경계, 짝수 정렬과 0 padding
- simple `VP8 `·`VP8L` 또는 extended `VP8X` 첫 chunk
- VP8 key-frame signature와 14-bit 크기
- VP8L signature, 크기, alpha flag와 version
- VP8X reserved field, canvas 크기와 feature flag
- `ICCP`, `ALPH`, image data, `EXIF`, `XMP ` 순서·중복
- ALPH header와 VP8 직접 인접성
- RIFF 선언 경계 뒤 데이터 부재
- Animation flag와 단일 `ANIM`, 하나 이상의 연속 `ANMF`
- `ANIM`의 6바이트 global parameter
- `ANMF`의 짝수 좌표, 크기·duration·reserved flag와 canvas 포함 관계
- frame 내부 선택적 `ALPH` 뒤 단일 `VP8 `·`VP8L` bitstream 순서
- frame header 크기와 bitstream 자체 너비·높이 일치
- raw frame alpha의 `width × height` byte 길이
- 프레임 수·한 loop의 누적 duration·누적 decoded pixel 상한

알 수 없는 top-level extended chunk는 image data 뒤에서만 허용한다. frame 내부의 알 수 없는 subchunk도 bitstream 뒤에서만 허용하며, 이후 공개 파생본 단계에서 원본 메타데이터와 함께 제거한다.

## 6. TIFF 구조 규칙

`tiff-structure-v1`은 Classic TIFF 6.0의 제한된 이미지 디렉터리 표현을 기준으로 다음 항목을 검사한다.

- `II`·`MM` byte order와 magic number 42
- 짝수 정렬된 전방 IFD chain과 IFD 수 상한
- IFD entry tag 오름차순·중복 금지
- TIFF 6.0 type, count, value byte 수와 외부 value offset의 파일 경계
- IFD 영역과 외부 value·단일 strip 또는 tile 데이터 영역의 비중첩
- 너비·높이·픽셀 수와 baseline image tag
- `BitsPerSample` type·sample 수, orientation과 planar configuration
- strip 또는 tile offset/count 쌍의 배타성·개수 일치
- tile 크기와 0이 아닌 `RowsPerStrip`
- 지원 compression 1, 5, 6, 7, 8, 32773

BigTIFF magic 43, 역방향 IFD, 중복·미정렬 tag는 fail-closed로 거부한다. 현재 다중 strip·tile 배열 자체의 파일 경계는 검사하지만 배열 원소별 데이터 범위와 압축 payload 의미는 해석하지 않는다. TIFF에는 단일 형식 종결 marker가 없으므로 파일 내 모든 참조 밖의 바이트를 `polyglot_suspected`로 단정하지 않는다.

## 7. PSD 구조 규칙

`psd-structure-v1`은 PSD version 1을 대상으로 다음 항목을 검사한다.

- `8BPS` signature, version 1, 0 reserved field
- 채널 1~56, 30,000 이하 크기, depth·color mode 조합
- 픽셀 수와 예상 decoded composite byte 상한
- indexed·duotone·기타 color mode data 길이
- `8BIM` image resource block, Pascal name와 짝수 정렬
- layer/mask section 외곽 길이, layer info·global mask·additional info 경계
- `8BIM`·`8B64` additional layer info와 4바이트 0 padding
- raw composite의 정확한 byte 수
- RLE row table과 각 PackBits row의 정확한 복원 길이
- ZIP·ZIP prediction의 기본 zlib header와 스트림 상한
- raw·RLE composite 종결 뒤 데이터 부재

PSB version 2는 거부한다. ZIP payload는 아직 inflate하지 않고 zlib header와 전체 크기만 검사하며, layer record·channel image data의 내부 의미도 완전히 파싱하지 않는다. 따라서 해당 의미 검증은 제한 디코딩·재인코딩 파생본 sandbox의 책임으로 남는다.

## 8. PDF 격리 검증

`pdfjs-sandbox-v1`은 ISO 32000 계열 PDF를 Mozilla PDF.js 6.1.200으로 파싱한다. 원본 스트림은 전체를 Worker 메모리에 모으지 않고 별도 Node 프로세스의 표준 입력으로 전달한다.

- 첫 줄 `%PDF-1.0`~`%PDF-1.7` 또는 `%PDF-2.0`
- 마지막 `startxref`가 가리키는 xref table·`/Type /XRef` stream과 `%%EOF` 종결
- `%%EOF` 뒤 PDF whitespace 외 데이터 거부
- PDF.js의 xref table·xref stream, trailer, catalog와 page tree 해석
- 모든 page의 annotation과 operator list 파싱
- 페이지 수·크기, 전체 operator 수와 image decoder 픽셀 상한
- JavaScript document·field·page action 거부
- embedded file과 file attachment·sound·movie·screen·3D·RichMedia annotation 거부
- 암호화·password 보호 PDF와 pure XFA 거부

격리 프로세스는 입력 크기, V8 heap과 처리 timeout을 제한하고 AWS 자격 증명을 포함한 부모 환경을 전달하지 않는다. PDF.js의 font face, system font, XFA, WASM, worker fetch와 image decoder 경로도 비활성화한다. timeout·signal 종료는 결정적 자원 상한 위반으로 거부하고, 프로세스 시작·응답 계약 오류는 인프라 장애로 재시도한다.

운영 경로는 이 자식 프로세스를 전용 `apps/pdf-sandbox` 컨테이너 안에서 한 번 더 격리한다.

```mermaid
flowchart LR
    Worker["Worker"]
    Gateway["제한된 streaming gateway"]
    Container["PDF sandbox container"]
    Child["heap 제한 PDF.js child"]

    Worker -->|"application/pdf stream + optional Bearer"| Gateway
    Gateway -->|"buffering 없는 전달"| Container
    Container --> Child
```

- `PDF_SANDBOX_SERVICE_URL`이 있으면 Worker는 원본 스트림을 HTTP request body로 전달하고 결과를 `pdfjs-container-v1`로 기록한다.
- URL이 없으면 개발 호환성을 위해 기존 로컬 자식 프로세스인 `pdfjs-sandbox-v1`을 사용한다.
- gateway만 loopback `127.0.0.1:4100`에 게시한다. 파서 컨테이너는 외부 gateway가 없는 Docker `internal` 네트워크에만 연결한다.
- 파서 컨테이너는 non-root `node`, read-only root filesystem, 모든 Linux capability 제거, `no-new-privileges`, 기본 seccomp, PID 64, 메모리 512 MiB, CPU 1개 상한으로 실행한다.
- `/tmp`만 16 MiB `tmpfs`로 제공하고 `noexec,nosuid`를 적용한다.
- gateway도 non-root·read-only로 실행하며 PDF 내용을 해석하거나 저장하지 않고 허용된 두 경로만 스트리밍한다.
- parser 동시 실행은 기본 1개다. 초과 요청은 `503`과 `Retry-After`로 거부되어 Worker 이벤트 재시도로 돌아간다.
- Bearer token은 선택 설정이지만 공유 호스트나 운영 배포에서는 Worker와 서비스에 같은 secret을 주입해야 한다.

Compose는 로컬 검증 가능한 기본 배포 예시다. 운영 오케스트레이터에서도 parser task에 외부 egress를 부여하지 않고 ingress를 gateway로 제한해야 하며 Docker socket이나 클라우드 자격 증명을 마운트하면 안 된다.

## 9. 자원 상한

기본값:

| 환경 변수 | 기본값 | 의미 |
| --- | ---: | --- |
| `PNG_MAX_STREAM_BYTES` | 100 MiB | 한 객체에서 읽는 최대 바이트 |
| `PNG_MAX_CHUNK_BYTES` | 64 MiB | 단일 청크 data 최대 크기 |
| `PNG_MAX_CHUNKS` | 10,000 | 최대 청크 수 |
| `PNG_MAX_WIDTH` | 32,768 | 최대 너비 |
| `PNG_MAX_HEIGHT` | 32,768 | 최대 높이 |
| `PNG_MAX_PIXELS` | 100,000,000 | 최대 `width × height` |
| `JPEG_MAX_STREAM_BYTES` | 100 MiB | JPEG 객체 읽기 상한 |
| `JPEG_MAX_SEGMENT_BYTES` | 16 MiB | 단일 marker segment 상한 |
| `JPEG_MAX_MARKERS` | 10,000 | marker 수 상한 |
| `JPEG_MAX_WIDTH`, `JPEG_MAX_HEIGHT` | 각 32,768 | JPEG 크기 상한 |
| `JPEG_MAX_PIXELS` | 100,000,000 | JPEG 전체 픽셀 상한 |
| `WEBP_MAX_STREAM_BYTES` | 100 MiB | WebP 객체 읽기 상한 |
| `WEBP_MAX_CHUNK_BYTES` | 64 MiB | 단일 RIFF chunk 상한 |
| `WEBP_MAX_CHUNKS` | 10,000 | RIFF chunk 수 상한 |
| `WEBP_MAX_WIDTH`, `WEBP_MAX_HEIGHT` | 각 32,768 | WebP 크기 상한 |
| `WEBP_MAX_PIXELS` | 100,000,000 | WebP 전체 픽셀 상한 |
| `WEBP_MAX_ANIMATION_FRAMES` | 500 | Animated WebP 최대 프레임 수 |
| `WEBP_MAX_ANIMATION_DURATION_MS` | 300,000 ms | 한 loop의 frame duration 합계 |
| `WEBP_MAX_ANIMATION_DECODED_PIXELS` | 500,000,000 | 모든 frame의 `width × height` 합계 |
| `TIFF_MAX_STREAM_BYTES` | 100 MiB | TIFF 객체 읽기 상한 |
| `TIFF_MAX_ENTRY_VALUE_BYTES` | 64 MiB | IFD entry value 상한 |
| `TIFF_MAX_IFD_ENTRIES` | 4,096 | IFD당 entry 수 상한 |
| `TIFF_MAX_IFDS` | 64 | IFD chain 길이 상한 |
| `TIFF_MAX_WIDTH`, `TIFF_MAX_HEIGHT` | 각 32,768 | TIFF 크기 상한 |
| `TIFF_MAX_PIXELS` | 100,000,000 | TIFF 전체 픽셀 상한 |
| `PSD_MAX_STREAM_BYTES` | 100 MiB | PSD 객체 읽기 상한 |
| `PSD_MAX_COLOR_MODE_BYTES` | 16 MiB | color mode data 상한 |
| `PSD_MAX_RESOURCE_BYTES` | 64 MiB | image resources section 상한 |
| `PSD_MAX_RESOURCE_BLOCKS` | 10,000 | image resource block 수 상한 |
| `PSD_MAX_LAYER_MASK_BYTES` | 64 MiB | layer/mask section 상한 |
| `PSD_MAX_RLE_ROWS` | 1,000,000 | composite RLE row 수 상한 |
| `PSD_MAX_DECODED_BYTES` | 512 MiB | 예상 composite 복원 크기 상한 |
| `PSD_MAX_WIDTH`, `PSD_MAX_HEIGHT` | 각 30,000 | PSD 크기 상한 |
| `PSD_MAX_PIXELS` | 100,000,000 | PSD 전체 픽셀 상한 |
| `PDF_MAX_STREAM_BYTES` | 100 MiB | PDF 격리 프로세스 입력 상한 |
| `PDF_MAX_HEAP_MB` | 256 MiB | PDF parser 자식 V8 heap 상한 |
| `PDF_SANDBOX_TIMEOUT_MS` | 30,000 ms | 입력 전달 후 parser 처리 상한 |
| `PDF_MAX_PAGES` | 500 | PDF page 수 상한 |
| `PDF_MAX_PAGE_DIMENSION` | 20,000 pt | page 한 변의 상한 |
| `PDF_MAX_OPERATORS` | 1,000,000 | 전체 page operator 수 상한 |
| `PDF_MAX_IMAGE_PIXELS` | 100,000,000 | PDF.js image decoder 픽셀 상한 |
| `PDF_SANDBOX_SERVICE_URL` | 없음 | 설정 시 전용 container endpoint 사용 |
| `PDF_SANDBOX_SERVICE_TIMEOUT_MS` | 60,000 ms | Worker의 전체 HTTP 요청 상한 |
| `PDF_SANDBOX_AUTH_TOKEN` | 없음 | Worker·service 공유 Bearer token |
| `PDF_SANDBOX_MAX_CONCURRENCY` | 1 | container의 동시 parser 수 |
| `PDF_SANDBOX_REQUEST_TIMEOUT_MS` | 45,000 ms | service HTTP request 상한 |
| `VAULT_FORMAT_BACKFILL_BATCH_SIZE` | 10 | poll당 verified 이벤트 후보 수 |
| `VAULT_FORMAT_BACKFILL_RETRY_DELAY_MS` | 30,000 ms | 실패 receipt 재조회 지연 |
| `VAULT_FORMAT_BACKFILL_MAX_ATTEMPTS` | 5 | backfill 자동 처리 최대 claim 횟수 |

이미지 파서는 전체 파일이나 큰 payload를 한 번에 버퍼링하지 않는다. 고정 길이 헤더와 최대 64 KiB 조각을 순차 처리하고, PNG CRC는 증분 계산하며 PSD RLE은 한 row씩 검사한다. PDF 원본은 메인 Worker에 버퍼링하지 않지만 격리 자식 프로세스에서는 입력 상한 안에서 전체 파일을 모아 PDF.js에 전달한다.

## 10. 상태와 실패 코드

| 결과 | 상태 | 실패 코드 | 이벤트 |
| --- | --- | --- | --- |
| 구조 preflight 통과 | `validated` | 없음 | `vault.file.validated` |
| 일반 구조·순서·상한 위반 | `rejected` | `file_structure_invalid` | `vault.file.rejected` |
| 명확한 형식 종결 뒤 후행 바이트 | `rejected` | `polyglot_suspected` | `vault.file.rejected` |
| S3 읽기 또는 스트림 장애 | `verified` 유지 | 없음 | 이벤트 처리 실패·재시도 |

성공 또는 거부 시 `format_validation_completed_at`과 `format_validator`를 기록한다. 동일 이벤트가 다시 전달되어도 이미 `validated` 또는 `rejected`인 파일은 객체를 다시 읽지 않는다.

명확한 형식 종결은 PNG `IEND`, JPEG `EOI`, WebP RIFF 선언 경계, raw·RLE PSD의 계산된 composite 종결과 PDF의 마지막 `%%EOF`를 뜻한다. TIFF와 ZIP PSD는 현재 이 분류를 적용하지 않는다.

## 11. 보안 경계

이 검사는 전체 렌더러가 아니라 공개 처리 전 구조 preflight다.

- `IDAT`의 zlib datastream을 inflate하거나 픽셀 scanline을 디코딩하지 않는다.
- 모든 ancillary 청크의 내부 의미와 APNG 프레임 관계를 검증하지 않는다.
- JPEG entropy를 실제 DCT coefficient로 디코딩하거나 APPn metadata를 해석하지 않는다.
- VP8·VP8L bitstream 전체와 ICC·Exif·XMP payload 의미를 디코딩하지 않는다.
- Animated WebP도 구조 preflight만 수행하며 frame bitstream을 실제 렌더링하지 않는다.
- TIFF 압축 payload와 다중 strip·tile 배열 원소를 해석하지 않는다.
- PSD ZIP payload, layer record와 channel image data를 완전히 디코딩하지 않는다.
- PDF는 page operator까지 파싱하지만 실제 canvas로 렌더링하지 않는다.
- 로컬 fallback의 PDF 격리 프로세스는 kernel·container 수준 권한 분리가 아니다.
- container 경계도 host kernel과 Docker daemon 설정에 의존하므로 단독 보안 보증은 아니다.
- 통과 결과는 파일이 무해하다는 단독 보증이 아니다.
- `validated` 파일은 아직 외부 URL이나 탐지 공급자 입력으로 제공하지 않는다. 별도 publication 단계를 완료한 `available` 파생본만 후속 adapter 입력 대상이다.

공개 파생본 단계는 JPEG·PNG·WebP·TIFF의 제한된 첫 이미지 디코딩, PDF 첫 페이지 렌더링과 8-bit RGB·Gray·Indexed PSD composite 디코딩 후 메타데이터 제거 WebP 재인코딩으로 구현됐다. PSD renderer는 Raw·PackBits RLE·ZIP·ZIP Prediction을 지원하지만 layer 개별 데이터는 렌더링하지 않는다. 원본 바이트를 공개 파일로 그대로 복사하지 않는다. decoder와 renderer는 인증 gateway 뒤의 non-root·read-only·무외부통신 container에서 실행하고, 운영 환경은 이 서비스가 없으면 fail-closed한다. PSD renderer 정책 밖의 정상 파일은 source만 승격하고 `validated`를 유지한다.

## 12. 검증

- 1바이트 단위로 분할된 정상 PNG 스트림
- CRC 불일치
- 크기·픽셀·청크 수 상한
- 알 수 없는 critical 청크
- 비연속 `IDAT`
- `IEND` 뒤 PDF signature 후행 데이터
- 1바이트 단위 JPEG와 SOI·DQT·DHT·SOF·SOS·EOI 흐름
- JPEG stuffed byte·restart marker와 빈 entropy·후행 데이터
- JPEG segment·marker·픽셀·스트림 상한
- simple lossy·lossless, extended static과 Animated WebP
- WebP RIFF 크기·padding·feature flag·canvas 일치
- Animated WebP frame 좌표·크기·duration·subchunk 순서
- WebP chunk·프레임·누적 duration·누적 픽셀·스트림 상한
- little·big endian Classic TIFF와 필수 baseline tag
- BigTIFF, 미정렬 tag, 역방향 IFD와 잘못된 strip/tile 구성 거부
- TIFF 외부 value·IFD 중첩과 파일 경계, 픽셀·IFD·스트림 상한
- raw·RLE·ZIP PSD와 indexed color·image resource
- PSD header·section 경계·padding·additional layer info
- PSD PackBits row 복원 길이와 raw·RLE 후행 데이터
- PSD decoded byte·RLE row·stream 상한
- PSD composite Raw·RLE·ZIP·ZIP Prediction 파생본과 Indexed palette·Gray alpha
- PSD renderer 자원·color mode·depth 정책 제외 시 `validated` 유지
- 1바이트 단위 정상 PDF, 여러 page와 xref table·stream
- PDF header·`startxref`·`%%EOF`와 후행 polyglot 데이터
- PDF JavaScript action과 embedded file 거부
- PDF page·dimension·operator·stream·timeout 상한
- PDF 격리 프로세스 응답과 객체 스트림 오류 전파
- 원격 validator의 streaming body, Bearer token, 응답 크기·timeout 계약
- 전용 HTTP service의 content type·인증·동시 실행 제한과 오류 은닉
- container image build, loopback gateway, read-only·non-root·capability·PID·메모리·CPU 제한
- parser 전용 internal network의 외부 egress 차단
- 객체 스트림 오류 전파와 상태 유지
- 지원 형식 성공·거부 상태 전이와 멱등성
- Worker 이벤트 라우팅과 구성 누락 fail-safe
- PostgreSQL 메타데이터 round trip과 Outbox 원자 저장
- 과거 verified 이벤트 조회와 실패 지연·최대 시도 제한
- SQS와 backfill이 공유하는 Inbox claim의 동시 처리 차단

## 13. 다음 단계

1. 운영 오케스트레이터용 network policy·AppArmor 프로필과 이미지 취약점 검사
2. parser·decoder 자원 사용량과 실패 유형 메트릭

## 14. 참고

- [W3C PNG Specification, Third Edition](https://www.w3.org/TR/png-3/)
- [ITU-T T.81 JPEG Recommendation](https://www.itu.int/rec/T-REC-T.81/en)
- [Google WebP Container Specification](https://developers.google.com/speed/webp/docs/riff_container)
- [RFC 9649 WebP Image Format](https://www.rfc-editor.org/rfc/rfc9649)
- [Adobe Photoshop File Formats Specification](https://www.adobe.com/devnet-apps/photoshop/fileformatashtml/)
- [Library of Congress: TIFF Revision 6.0](https://www.loc.gov/preservation/digital/formats/fdd/fdd000022.shtml)
- [Adobe ISO 32000-1 PDF 1.7](https://developer.adobe.com/document-services/docs/assets/35e4369068f86065372c18787171a17e/PDF_ISO_32000-1.pdf)
- [PDF.js API](https://mozilla.github.io/pdf.js/api/draft/module-pdfjsLib.html)
- [Mozilla PDF.js](https://github.com/mozilla/pdf.js)
- [Docker Compose service 제한](https://docs.docker.com/reference/compose-file/services/)
- [Docker Compose networking](https://docs.docker.com/compose/how-tos/networking/)
- [Docker seccomp 기본 프로필](https://docs.docker.com/engine/security/seccomp/)
- [Vault 업로드·무결성](./vault-upload.md)
- [Vault 악성 파일 검사](./vault-malware-scanning.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Vault 불변 원본·공개 파생본](./vault-publication.md)
