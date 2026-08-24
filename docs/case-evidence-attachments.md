# 사건 증거 첨부

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.2 |
| 기준일 | 2026-08-24 |
| 구현 상태 | 사용자 업로드와 공급자 수신 첨부의 격리·실바이트 검증·악성/형식 검사·불변 저장·manifest 연결 완료 |
| 허용 형식 | PDF, JPEG, PNG, WebP |
| 기본 상한 | 파일당 25 MiB |

## 1. 목적

사용자가 제출하거나 공급자 수신 메일에서 추출된 화면 이미지·PDF 등 보조 자료를 검증하고 이후 생성되는 증거 패키지에 포함한다. 첨부는 작품 원본 Vault와 별도 bucket·key 공간에서 격리하며, 선언이나 MIME header만 신뢰하지 않고 실제 바이트의 크기·SHA-256·Content-Type·magic bytes를 다시 확인한다.

원본 첨부 바이트와 내부 S3 key는 기본 API·manifest·JSON·CSV·PDF에 노출하지 않는다. 패키지에는 `available` 상태의 파일명·형식·크기·버전·제출자·메모·SHA-256·증거 저장 시각만 고정한다. 원본이 필요한 읽기 권한 사용자는 무결성을 다시 확인한 뒤 기본 5분 동안만 유효한 승인 URL을 발급받는다.

## 2. 처리 흐름

```mermaid
stateDiagram-v2
    [*] --> pending_upload: 업로드 세션 생성
    pending_upload --> quarantined: 크기·MIME·SHA·magic 일치
    pending_upload --> rejected: 만료·무결성·시그니처 실패
    quarantined --> verified: ClamAV clean
    quarantined --> rejected: malware detected
    verified --> available: 제한 형식 검사 + 불변 복사
    verified --> rejected: 구조 위반·polyglot 의심
    available --> [*]
    rejected --> [*]
```

1. API가 사건 존재와 `write` 권한, 허용 MIME, 크기, 클라이언트 SHA-256을 검증한다.
2. 사건 단위 advisory lock으로 증가하는 `versionNumber`를 할당하고 quarantine PUT target을 발급한다.
   공급자 수신 첨부는 webhook parser가 계산한 SHA-256과 결정적 ID로 서버가 quarantine 객체를 저장하고 같은 `quarantined` 단계에 합류한다.
3. 완료 요청에서 객체 전체를 스트리밍해 실제 크기와 SHA-256을 계산하고 앞부분 signature로 MIME을 판별한다.
4. `case.evidence.attachment.quarantined` 이벤트를 Worker가 받아 ClamAV 검사를 수행한다.
5. clean 결과의 `verified` 이벤트를 형식 검사기가 받아 PDF·JPEG·PNG·WebP 제한 구조를 검사한다.
6. 통과한 바이트를 `case-evidence/{workspace}/{case}/{attachment}/{sha256}`에 checksum 검증과 함께 복사하고 `available`로 종결한다.
7. 다운로드 요청마다 불변 객체 전체의 SHA-256·크기·Content-Type을 저장 메타데이터와 다시 대조하고, 일치할 때만 단기 GET target을 발급한다.

각 상태 변경과 Outbox 이벤트는 PostgreSQL 한 트랜잭션에 저장된다. `available`과 `rejected`는 종결 상태이며 데이터베이스 trigger가 추가 UPDATE를 거부한다.

## 3. API

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `POST` | `/v1/cases/{caseId}/evidence-attachments` | `write` | 버전 레코드와 단기 PUT target 생성 |
| `GET` | `/v1/cases/{caseId}/evidence-attachments` | `read` | 사건별 최신 버전순 첨부 조회 |
| `PUT` | `/v1/case-evidence/uploads/{attachmentId}/content` | `write` | 인메모리 개발 모드 바이너리 업로드 |
| `POST` | `/v1/case-evidence/uploads/{attachmentId}/complete` | `write` | 저장 객체 실바이트 검증과 격리 전이 |
| `POST` | `/v1/case-evidence/attachments/{attachmentId}/download` | `read` | `available` 객체 무결성 재검증과 단기 GET target 생성 |
| `GET` | `/v1/case-evidence/attachments/{attachmentId}/content?token=...` | `read` | 인메모리 개발 모드의 만료 토큰 기반 바이너리 다운로드 |

직접 PUT과 GET content API는 개발용 인메모리 저장소에서만 사용한다. S3 구성에서는 업로드 응답의 서명 URL과 필수 checksum·암호화 header로 bucket에 직접 업로드하고, 다운로드 응답의 서명 GET URL로 비공개 객체를 가져온다. 승인 응답에는 내부 object key가 포함되지 않는다.

## 4. PostgreSQL과 보안

`025_case_evidence_attachments`는 기본 테이블과 전이 정책을, `074_case_response_inbound_email`은 `origin`, `inbound_response_id`, 공급자 수신 응답 FK와 연결 인덱스를 추가한다.

- 요청 메타데이터와 업로드 key는 생성 뒤 불변이다.
- 실바이트 검사 결과는 `pending_upload`를 벗어난 뒤 불변이다.
- 악성 검사 결과는 `verified` 또는 `rejected` 이후 불변이다.
- 허용 전이는 `pending_upload → quarantined|rejected → verified|rejected → available|rejected`뿐이다.
- `ENABLE/FORCE ROW LEVEL SECURITY`가 다른 작업공간 조회·변경을 차단한다.
- 공개 응답은 quarantine key와 evidence key를 모두 제거한다.
- S3는 private access와 SSE-S3 또는 KMS, 전체 객체 SHA-256 checksum을 사용한다.
- 다운로드는 `available` 상태와 `read` 권한을 모두 요구하고 발급 직전 전체 객체 무결성을 재검증한다.
- 다운로드 TTL 기본값은 5분이고 서비스가 허용하는 최댓값은 15분이다.
- S3는 응답 Content-Type과 attachment 파일명을 고정한 서명 GET을 발급한다.
- 인메모리 개발 모드는 인증된 API에 불투명 승인 토큰을 함께 보내며 만료 시각부터 재사용을 거부한다.
- API 바이너리 응답은 `Cache-Control: private, no-store`와 `X-Content-Type-Options: nosniff`를 설정한다.

## 5. 환경 변수

| 변수 | 기본값 | 역할 |
| --- | --- | --- |
| `CASE_EVIDENCE_BUCKET` | 없음 | 운영 필수 비공개 격리·증거 S3 bucket |
| `CASE_EVIDENCE_KMS_KEY_ID` | 없음 | 설정 시 SSE-KMS key |
| `CASE_EVIDENCE_EXPECTED_BUCKET_OWNER` | 없음 | bucket owner pinning |
| `CASE_EVIDENCE_S3_ENDPOINT` | AWS 기본 | 호환 S3·LocalStack endpoint |
| `CASE_EVIDENCE_S3_FORCE_PATH_STYLE` | `false` | path-style 주소 사용 |
| `CASE_EVIDENCE_DOWNLOAD_TTL_MS` | `300000` | 승인 다운로드 유효 시간, 최대 `900000` |
| `CASE_EVIDENCE_MAX_FILE_SIZE_BYTES` | `26214400` | API와 ClamAV 입력 상한 |
| `CLAMAV_HOST`, `CLAMAV_PORT` | 없음, `3310` | Worker 악성 파일 검사 |

운영 API는 `CASE_EVIDENCE_BUCKET`이 없으면 fail-closed로 종료된다. Worker는 bucket과 ClamAV가 모두 구성되어야 격리 이벤트를 처리한다.

## 6. 증거 패키지 연결

패키지 생성 시점에 해당 사건의 `available` 첨부만 `manifest.attachments`에 포함한다. `pending_upload`, `quarantined`, `verified`, `rejected`는 제외한다. 사용자 제출은 `user_submitted`, 수신 메일 첨부는 `provider_inbound`와 연결된 inbound response ID로 기록되며 CSV와 PDF에도 같은 출처가 들어간다.

검증 완료 첨부는 사용자가 선택한 확장 증거 ZIP에 현재 객체 SHA-256·크기·Content-Type을 다시 확인한 뒤 포함된다. 향후 과제는 제출 자료의 개별 사용자 삭제 정책이다. 시스템 browser screenshot은 별도 URL 캡처 버전으로 manifest에 연결한다.
