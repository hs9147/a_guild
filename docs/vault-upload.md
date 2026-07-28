# Vault 업로드·무결성 구현

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.9 |
| 기준일 | 2026-07-29 |
| 상태 | 업로드 세션, 격리 저장, SHA-256·시그니처·ClamAV·형식 구조·PDF container 검사 완료 |
| 운영 저장소 | Amazon S3 호환 비공개 bucket |
| 데이터 상태 | `pending_upload → quarantined → verified → validated` 또는 `rejected` |

## 1. 구현 범위

작품의 원본·공개용 파일을 API 서버 메모리를 거치지 않고 객체 저장소에 직접 업로드하고, 완료 시 저장소에서 실제 객체를 다시 읽어 SHA-256과 메타데이터를 검증한다.

구현된 항목:

- 작품별 파일 버전 번호
- `source`, `public` 파일 구분
- 15분 단기 PUT 업로드 권한
- 100 MiB 기본 최대 크기
- 허용 Content-Type 정책
- 필수 클라이언트 SHA-256과 S3 checksum 서명
- 저장소 스트리밍 기반 서버 SHA-256
- PNG·JPEG·WebP·TIFF·PSD·PDF magic bytes 판별
- 크기·Content-Type·checksum·파일 시그니처 불일치 거부
- 검사 전 `quarantined` 상태 유지
- ClamAV INSTREAM 검사와 정상 파일 `verified` 전환
- PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF 구조·자원 상한 검사
- non-root·read-only·무외부통신 PDF parser container와 streaming gateway
- 과거 `vault.file.verified` Outbox 이력 자동 backfill
- 스캐너 장애의 Inbox·SQS 재시도
- PostgreSQL 영속화·RLS
- `vault.file.quarantined`, `vault.file.verified`, `vault.file.validated`, `vault.file.rejected` Outbox 이벤트
- 개발용 인메모리 업로드 경로
- KMS·버전 관리·공개 차단을 포함한 S3 CloudFormation

source 객체의 불변 위치 이동, 파생본 생성과 `available` 전환은 다음 처리 단계다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    actor Client as 클라이언트
    participant API as Fastify API
    participant DB as PostgreSQL
    participant Store as S3 Source Vault
    participant Outbox as Outbox Worker
    participant ClamAV
    participant Parser as Format Parser

    Client->>API: POST 작품 upload session
    API->>API: OIDC·Membership·write 권한
    API->>DB: pending_upload + 무작위 object key
    API-->>Client: 15분 PUT URL + 필수 헤더
    Client->>Store: 파일 직접 PUT + SHA-256 checksum
    Client->>API: POST upload complete
    API->>Store: 객체 GET stream
    API->>API: 실제 bytes SHA-256 + 앞 16 bytes 수집
    API->>API: 크기·MIME·checksum·magic bytes 비교
    alt 일치
        API->>DB: quarantined + 실제 hash + Outbox event
        DB-->>Outbox: vault.file.quarantined
        Outbox->>Store: 객체 GET stream
        Outbox->>ClamAV: zINSTREAM
        alt clean
            Outbox->>DB: verified + vault.file.verified
            alt 지원되는 6개 형식
                Outbox->>Store: 객체 GET stream
                Outbox->>Parser: bounded structure preflight
                alt valid
                    Outbox->>DB: validated + vault.file.validated
                else trailing bytes
                    Outbox->>DB: rejected + polyglot_suspected
                else invalid structure
                    Outbox->>DB: rejected + file_structure_invalid
                end
            end
        else infected
            Outbox->>DB: rejected + malware_detected
        else scanner error
            Outbox->>Outbox: receipt failed, SQS 메시지 유지
        end
    else 불일치 또는 만료
        API->>DB: rejected + failure code
    end
    API-->>Client: 파일 처리 상태
```

업로드 URL은 만료 전 재사용될 수 있으므로 SHA-256 checksum 헤더를 서명에 포함한다. 같은 URL로 다른 바이트를 덮어쓰면 S3가 checksum 불일치로 거부한다. 서버는 클라이언트 값을 최종 기록으로 신뢰하지 않고 저장소에서 읽은 실제 바이트로 다시 계산한다.

## 3. 상태와 실패 코드

| 상태 | 의미 |
| --- | --- |
| `pending_upload` | 세션이 생성되었고 완료 검증 전 |
| `quarantined` | 실제 객체 무결성 확인 완료, 보안 검사 대기 |
| `verified` | ClamAV 검사까지 통과, 후속 안전 파싱 대기 |
| `validated` | 구현된 형식 제한 파서까지 통과, 불변 보관 대기 |
| `rejected` | 무결성·시그니처·악성·구조 검사 실패 |

| 실패 코드 | 조건 |
| --- | --- |
| `upload_expired` | 세션 만료 후 완료 요청 |
| `size_mismatch` | 실제 바이트 수가 선언값과 다름 |
| `content_type_mismatch` | 저장된 Content-Type이 세션과 다름 |
| `checksum_mismatch` | 서버 SHA-256이 클라이언트 선언과 다름 |
| `file_signature_unrecognized` | 지원 형식의 magic bytes를 찾지 못함 |
| `file_signature_mismatch` | magic bytes 형식이 세션의 MIME 선언과 다름 |
| `malware_detected` | ClamAV가 악성 시그니처를 탐지함 |
| `file_structure_invalid` | 이미지 구조·순서·padding·자원 상한 위반 |
| `polyglot_suspected` | 명확한 이미지 종결 또는 PDF `%%EOF` 뒤에 다른 바이트가 존재함 |

`validated`를 포함해 공개 파생본이 완성되기 전에는 다운로드 URL이나 외부 탐지 입력을 제공하지 않는다.

## 4. 지원 정책

기본 최대 크기는 100 MiB다.

지원 Content-Type:

- `image/jpeg`
- `image/png`
- `image/webp`
- `image/tiff`
- `image/vnd.adobe.photoshop`
- `application/pdf`

Content-Type은 업로드 세션과 S3 서명에 고정한다. 완료 검증은 스트림 앞 16바이트에서 PNG·JPEG·WebP·TIFF·PSD·PDF 시그니처를 판별하고 선언값과 비교한다. 확장자나 객체 메타데이터만으로 파일 형식을 신뢰하지 않는다.

magic bytes 검사는 1차 형식 식별이며 ClamAV는 알려진 악성 시그니처를 차단한다. PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD는 이어서 청크·marker·RIFF·frame·IFD·section 구조와 자원 상한을 스트리밍 검사한다. Animated WebP는 `ANIM`·`ANMF`와 frame 내부 subchunk를 검사하고 프레임 수·누적 duration·누적 픽셀을 제한한다. PDF는 heap·timeout·페이지·operator 상한이 적용된 별도 Node 프로세스의 PDF.js로 xref, catalog와 모든 page operator를 파싱한다. JavaScript·첨부·암호화·pure XFA와 위험 annotation은 거부한다. 명확한 종결을 계산할 수 있는 PNG·JPEG·WebP·raw/RLE PSD·PDF는 후행 데이터도 거부한다. 이 검사는 공개 파생본 재인코딩을 대신하지 않는다.

사용자 입력 파일명은 객체 키에 사용하지 않는다. 객체 키는 다음처럼 서버 식별자만 URL 인코딩해 생성한다.

```text
quarantine/{workspaceId}/{workId}/{fileId}
```

API 응답에는 내부 bucket과 object key를 노출하지 않는다.

## 5. API

모든 API는 `x-workspace-id`와 OIDC 모드의 Bearer 토큰을 요구한다.

| 메서드 | 경로 | 권한 | 설명 |
| --- | --- | --- | --- |
| `POST` | `/v1/works/{workId}/uploads` | `write` | 세션·파일 버전 생성 |
| `POST` | `/v1/vault/uploads/{fileId}/complete` | `write` | 실제 객체 검증·상태 전환 |
| `GET` | `/v1/works/{workId}/files` | `read` | 파일 버전·해시·상태 목록 |
| `PUT` | `/v1/vault/uploads/{fileId}/content` | `write` | 인메모리 개발 모드 전용 |

업로드 세션 요청:

```json
{
  "clientSha256": "64자리 16진수",
  "contentType": "image/png",
  "fileKind": "source",
  "fileName": "original.png",
  "sizeBytes": 123456
}
```

응답의 `target.url`, `target.method`, `target.headers`를 그대로 사용해야 한다. 특히 checksum, Content-Type과 서버 측 암호화 헤더를 누락하면 S3 서명이 일치하지 않는다.

## 6. 로컬 개발

S3 설정이 없고 운영 환경이 아니면 인메모리 객체 저장소를 사용한다. 생성 응답의 상대 URL에 바이너리를 전송한다.

```bash
curl -X PUT \
  -H 'content-type: application/octet-stream' \
  -H 'x-workspace-id: local-workspace' \
  --data-binary @original.png \
  http://127.0.0.1:4000/v1/vault/uploads/{fileId}/content
```

인메모리 객체는 API 재시작 시 사라지며 테스트·개발 전용이다.

## 7. S3 운영 설정

| 변수 | 필수 | 설명 |
| --- | --- | --- |
| `VAULT_SOURCE_BUCKET` | 운영 필수 | 비공개 Source Vault bucket |
| `AWS_REGION` | 환경에 따라 | SDK 리전 |
| `VAULT_KMS_KEY_ID` | 권장 | PUT에 고정할 KMS key ID/ARN |
| `VAULT_EXPECTED_BUCKET_OWNER` | 권장 | 잘못된 계정 bucket 방지 |
| `VAULT_S3_ENDPOINT` | 선택 | LocalStack 등 S3 호환 endpoint |
| `VAULT_S3_FORCE_PATH_STYLE` | 선택 | `true`이면 path-style 사용 |

`NODE_ENV=production`에서 bucket 설정이 없으면 API는 시작하지 않는다. AWS 장기 키는 저장소나 환경 파일에 넣지 않고 API 실행 역할의 IAM 자격 증명을 사용한다.

[`deploy/aws/s3-vault.yaml`](../deploy/aws/s3-vault.yaml)은 다음을 생성한다.

- 공개 접근이 모두 차단된 S3 bucket
- 자동 회전 KMS key와 bucket key
- bucket versioning
- HTTPS가 아닌 요청 거부
- 지정된 웹 origin의 PUT·HEAD CORS
- 미처리 quarantine 객체 7일 만료
- temporary 객체 1일 만료
- bucket과 KMS key의 삭제 방지

API 역할에는 최소한 격리 prefix의 `s3:PutObject`, `s3:GetObject`와 KMS encrypt/decrypt 권한이 필요하다.

## 8. PostgreSQL

`vault_files`는 파일명·종류·버전, 선언·실제 크기, client/server SHA-256, 선언·판별 MIME, 악성 검사기·완료 시각·탐지명, 내부 object key와 상태를 보존한다.

- `(workspace_id, work_id, version_number)` 유일성
- 같은 작업공간의 작품만 참조하는 복합 외래 키
- 상태·파일 종류·checksum 형식 CHECK
- `FORCE ROW LEVEL SECURITY`
- 파일 상태와 Outbox 이벤트의 동일 트랜잭션 저장

현재 버전 번호는 작품의 기존 최대값 다음 번호를 사용한다. 동시에 여러 업로드 세션을 생성할 때의 버전 충돌 자동 재시도는 후속 보강 대상이다.

## 9. 검증

- 파일명 경로 제거와 object key 비노출
- 정상 업로드의 `quarantined` 전환
- 크기 불일치의 `rejected` 전환
- 6개 지원 형식과 TIFF endian별 magic bytes 판별
- 인식 불가·선언 MIME 불일치의 `rejected` 전환
- clean·infected ClamAV 판정과 스트림 크기 제한
- 스캐너 오류 시 `quarantined` 유지와 메시지 재시도
- PNG CRC·청크 순서·크기 상한과 후행 데이터 거부
- JPEG marker·table·scan·EOI와 WebP RIFF·VP8 계열·padding 검사
- Animated WebP ANIM·ANMF·frame subchunk와 자원 상한
- Classic TIFF endian·IFD·tag·외부 offset·strip/tile 경계 검사
- PSD header·resource·layer/mask·raw/RLE/ZIP composite 경계 검사
- PDF xref·catalog·page operator 격리 파싱과 능동 콘텐츠 거부
- PDF 프로세스 heap·timeout·페이지·operator 상한과 container 자원·권한·network 격리
- 지원 형식 검사 성공의 `validated` 전환과 멱등성
- 과거 verified 이벤트의 실패 지연·최대 시도와 동시 Worker claim
- 파서 스트림 오류 시 `verified` 유지와 메시지 재시도
- API 직접 업로드·완료·목록 흐름
- S3 PUT의 KMS·checksum·만료 헤더
- S3 객체 스트리밍 SHA-256
- S3 404 오류 매핑
- PostgreSQL round trip과 Outbox 원자 저장
- Vault RLS 교차 작업공간 조회·수정 차단

## 10. 다음 단계

1. source 객체의 불변 보관 위치 이동
2. 공개용 파생본 생성과 `available` 전환
3. 공개 파생본만 사용하는 탐지 공급자 어댑터
4. 실패 업로드 정리와 감사 이벤트

## 11. 참고

- [Amazon S3 presigned URL 업로드](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html)
- [Amazon S3 checksum 무결성](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/s3-checksums.html)
- [AWS SDK v3 S3 presigner](https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/Package/-aws-sdk-s3-request-presigner/)
- [시스템 아키텍처](./system-architecture.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 악성 파일 검사](./vault-malware-scanning.md)
- [Vault 이미지 제한 구조 검증](./vault-format-validation.md)
