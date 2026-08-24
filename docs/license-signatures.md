# 외부 전자서명 봉투와 완료 증명

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.6 |
| 기준일 | 2026-08-24 |
| 구현 상태 | 공급자 중립 봉투·선택형 DocuSign REST/Connect JSON SIM adapter·HMAC 키 회전·runtime secret 참조·원본/완료 PDF·인증서 WORM 보관·권한 기반 검증 다운로드·라이선스 원자 수락 완료 |
| 마이그레이션 | `042_license_signature_envelopes`, `043_license_signature_artifact_archive` |

## 1. 범위와 법적 경계

외부 전자서명 흐름은 기존 구매자 제한 클릭랩과 별개다. 클릭랩은 제품 내 동의 증적이고, 이 기능은 외부 공급자가 수행한 서명 절차의 봉투·서명자·완료 증명을 보존한다. 시스템은 특정 국가의 공인전자서명 등급이나 서명자 신원 확인 수준을 자체 보증하지 않는다. 실제 법적 요건, 공급자 인증 정책과 완료 증명 내용은 계약 유형과 관할에 맞게 별도 검토해야 한다.

한 라이선스 리비전에는 하나의 전자서명 봉투만 허용한다. 봉투는 정확한 `license_documents` 행과 PDF SHA-256에 연결되며, 터미널 상태가 된 봉투는 다시 열거나 재발송하지 않는다. 새 절차가 필요하면 새 라이선스 리비전을 발급한다.

## 2. 상태와 원자 전이

```mermaid
stateDiagram-v2
    [*] --> pending
    [*] --> sent
    pending --> sent
    pending --> completed
    pending --> declined
    pending --> failed
    pending --> voided
    sent --> completed
    sent --> declined
    sent --> failed
    sent --> voided
```

`completed`, `declined`, `failed`, `voided`는 터미널 상태다. 공급자 이벤트는 전역 `(provider, provider_event_id)` 유일성으로 중복을 제거한다. 이미 처리한 이벤트, 이전 발생 시각의 이벤트, 같은 상태 이벤트도 불변 이벤트 원장에는 남기되 봉투 상태는 바꾸지 않는다.

완료 이벤트가 다음 조건을 모두 만족하면 봉투 완료, 라이선스 `issued → accepted`, Outbox 이벤트를 한 PostgreSQL 트랜잭션에 저장한다.

- 봉투의 공급자·공급자 봉투 ID와 webhook 값이 일치
- 완료 서명자 이메일이 최초 구매자 이메일과 일치
- 완료 증명 ID가 존재. 공급자가 완료 문서 SHA-256을 보내면 함께 검증하고, 보내지 않는 adapter는 고정 API 경로에서 받은 PDF를 직접 SHA-256 계산
- 공급자에서 다시 받은 완료 PDF의 SHA-256이 webhook 값과 일치하거나 adapter가 계산한 값으로 확정되고 PDF magic bytes가 유효
- 최초 PDF, 완료 PDF와 공급자 인증서가 불변 객체 저장소에 보관됨
- 연결 라이선스가 같은 리비전의 `issued` 상태
- 공급자 완료 시각이 라이선스 `validUntil`보다 빠름

이미 수락·취소됐거나 늦게 완료된 경우에도 완료 증명은 보존하지만 라이선스 상태는 변경하지 않는다. 동시 webhook은 `updatedAt` 낙관적 fencing과 행 잠금으로 재시도하며 봉투·이벤트·라이선스·Outbox 중 일부만 커밋되지 않는다.

## 3. API

| 메서드 | 경로 | 권한·설명 |
| --- | --- | --- |
| `GET` | `/v1/licenses/{licenseId}/signature-envelopes` | `read`, 리비전별 봉투 목록 |
| `POST` | `/v1/licenses/{licenseId}/signature-envelopes` | `write`, 정확한 불변 PDF로 공급자 봉투 생성 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}` | `read`, 봉투·완료 증명 조회 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}/artifacts/{kind}` | `read`, `source_document|completed_document|completion_certificate` 원본 다운로드 |
| `POST` | `/v1/webhooks/license-signatures/{provider}` | HMAC 인증, 공급자 상태 이벤트 수신 |

봉투 생성은 `issued|accepted` 라이선스와 구매자 이메일을 요구한다. 결정적 내부 봉투 ID를 공급자 `Idempotency-Key`에도 사용한다. 재요청은 기존 리비전 봉투를 반환하며 공급자가 다른 ID를 반환하면 충돌로 중단한다.

`generic` webhook은 JSON 객체를 canonical key 순서로 직렬화해 서명을 검증한 다음 strict DTO 검증을 수행한다. 헤더 계약은 다음과 같다.

- `x-license-signature-timestamp`: Unix 초
- `x-license-signature-sha256`: `sha256=<64자리 hex>`
- 서명 입력: `<timestamp>.<canonical JSON>`
- 알고리즘: HMAC-SHA256
- 기본 replay 허용 범위: 과거 300초, 미래 60초

완료 payload는 `completionProofId`, `signerEmail`, `signerName`을 반드시 포함한다. `completedDocumentSha256`은 generic 공급자에는 권장하며, 이를 생략한 실제 공급자 adapter는 완료 PDF를 다시 조회해 해시를 계산한다. 거절은 선택적 `declineReason`, 실패는 안전한 소문자 `failureCode`를 사용한다.

## 4. 공급자 HTTP 계약

API는 특정 전자서명 제품 SDK 대신 HTTPS JSON 경계를 제공한다. 공급자 endpoint로 PDF base64, 파일명·SHA-256, 내부 봉투 ID, 작업공간·라이선스·문서 식별자와 서명자 정보를 POST한다. 응답은 다음 최소 계약이다.

```json
{
  "providerEnvelopeId": "provider-envelope-id",
  "status": "pending"
}
```

초기 상태는 `pending|sent`만 허용한다. redirect는 거부하고 요청 timeout, PDF 최대 크기, 응답 최대 크기와 JSON content type을 강제한다. 운영에서는 HTTPS와 bearer token이 필수다. endpoint URL의 userinfo, query, fragment는 secret 유출을 막기 위해 거부한다.

완료 webhook을 처음 적용할 때 별도 완료 산출물 endpoint로 `providerEnvelopeId`, `completionProofId`를 POST한다. 응답은 다음 계약이며 base64·응답 전체 크기·개별 형식과 SHA-256을 검증한다.

```json
{
  "completedDocument": {
    "contentBase64": "JVBERi0xLjcK...",
    "contentType": "application/pdf"
  },
  "certificate": {
    "contentBase64": "eyJwcm9vZiI6Ii4uLiJ9",
    "contentType": "application/json"
  }
}
```

인증서는 `application/json|application/pdf`, 완료 문서는 최대 20 MiB PDF, 인증서는 최대 5 MiB다. 이미 터미널인 중복 webhook은 공급자 산출물을 다시 조회하지 않는다.

### 4.1 DocuSign adapter

`LICENSE_SIGNATURE_ADAPTER=docusign`이면 [DocuSign eSignature REST v2.1의 envelope 생성 API](https://docusign.github.io/docusign-esign-node-client/module-api_EnvelopesApi.html)를 직접 사용한다. 고정 access token/runtime secret 참조 또는 내장 JWT user grant resolver 중 하나를 선택한다.

생성 요청은 다음 값을 고정한다.

- `POST {REST_BASE}/v2.1/accounts/{accountId}/envelopes`, `status=sent`
- PDF `documentBase64`, 단일 원격 `signer`, 마지막 PDF 페이지 하단의 `signHereTabs` 위치
- 내부 결정적 봉투 ID를 DocuSign `transactionId`로 사용. DocuSign 문서에 명시된 것처럼 이 ID는 생성 결과가 불확실한 재시도를 확인하는 용도이며 공급자 보존 기간은 7일이다.
- `artist_guild_envelope_id`, `artist_guild_workspace_id`를 숨김 envelope text custom field로 저장
- access token, 공급자 오류 본문과 서명 비밀은 원장·로그·응답에 저장하지 않음

Connect는 JSON SIM으로 `envelope-sent`, `envelope-completed`, `envelope-declined`, `envelope-voided`만 보내고 `custom_fields`, `recipients`를 포함하도록 구성해야 한다. DocuSign의 [JSON SIM 구조](https://github.com/docusign/OpenAPI-Specifications/blob/master/connect.schema-v2.json)는 `event`, `generatedDateTime`, `data.envelopeId`, `data.envelopeSummary`를 제공한다. adapter는 account ID, 두 envelope ID, 두 custom field, 완료/거절 signer가 모두 일치해야만 내부 DTO로 정규화한다.

Connect HMAC은 generic 계약과 다르다. DocuSign 설명대로 [각 `X-DocuSign-Signature-N`은 줄바꿈까지 포함한 원문 body 전체의 HMAC-SHA256 Base64](https://www.docusign.com/blog/developers/event-notifications-using-json-sim-and-hmac)다. API는 JSON parser 이전 원문을 최대 1 MiB로 보존하고 최대 100개 서명 헤더와 활성·이전 secret을 timing-safe 비교한다. `x-authorization-digest`가 있으면 `SHA256|HMACSHA256`만 허용한다. 서명된 `generatedDateTime`은 기본 30일 replay 범위와 미래 5분을 적용하고, 정확한 원문 SHA-256으로 만든 event ID와 기존 전역 유일 제약이 재전송을 멱등 처리한다.

완료 시 adapter는 callback URI를 신뢰해 따라가지 않고 account/envelope ID로 다음 고정 경로만 구성한다.

- 완료 문서: `GET .../documents/combined?certificate=false`
- 완료 인증서: `GET .../documents/certificate`

두 응답은 redirect를 거부하고 PDF Content-Type, 크기와 `%PDF-` signature를 검사한다. [DocuSign 공식 SDK 문서](https://docusign.github.io/docusign-esign-node-client/module-api_EnvelopesApi.html)는 `combined` 문서 조회와 `certificate=false` 옵션을 정의한다. 실제 sandbox 활성화 전에는 계정의 Certificate of Completion 경로가 `documents/certificate`를 반환하는지 fixture가 아닌 계정 계약 테스트로 한 번 더 확인해야 한다.

### 4.2 DocuSign JWT user grant

운영에서는 만료되는 access token을 수동 교체하는 대신 JWT grant를 사용할 수 있다. [DocuSign 공식 예제](https://github.com/docusign/code-examples-python)는 integration key, impersonated User ID GUID, RSA key pair와 최초 1회 `signature impersonation` 동의를 요구한다. sandbox OAuth origin은 `https://account-d.docusign.com`, production은 `https://account.docusign.com`이다.

resolver는 RSA PKCS#8 private key를 `env:` 또는 `aws-secrets-manager:` 참조로 token 갱신 시점에만 읽는다. `alg=RS256`, `iss=integration key`, `sub=user ID`, `aud=OAuth host`, `scope="impersonation signature"`, 최대 1시간 `exp` assertion을 만들고 `POST /oauth/token`에 표준 JWT bearer grant form으로 교환한다. 공식 SDK가 사용하는 [grant type과 demo/production OAuth host](https://github.com/docusign/docusign-esign-python-client/blob/master/docusign_esign/client/auth/oauth.py)를 그대로 적용한다.

받은 `Bearer` token은 `expires_in`보다 기본 5분 일찍 만료 처리하며, 같은 프로세스의 동시 갱신은 한 요청으로 결합한다. OAuth redirect, 비 JSON·과대 응답, 비 RSA/과대 private key, 잘못된 token type/lifetime은 fail-closed다. OAuth 오류 본문과 private key·assertion·token은 API 응답이나 로그에 넣지 않는다. JWT 설정은 고정 access token/참조와 상호 배타적이다. 최초 동의가 없으면 DocuSign은 grant를 거부하므로 운영자 동의를 자동화하거나 우회하지 않는다.

## 5. 영속화와 보안

- `license_signature_envelopes`: 정확한 라이선스·리비전·문서, 공급자 봉투, 최초 서명자, 상태와 완료 증명
- `license_signature_envelope_events`: 공급자 이벤트 ID, payload SHA-256, 발생·수신 시각, 상태 적용 여부
- 두 테이블 모두 `ENABLE/FORCE RLS`
- 봉투 식별 정보와 터미널 상태는 trigger로 불변
- 이벤트 행은 모든 UPDATE를 trigger로 차단
- 원본 PDF를 공급자 호출 전에 먼저 보관하고, 완료 PDF·인증서는 webhook 원장 트랜잭션 전에 보관한다.
- S3 adapter는 결정적 키, SHA-256 checksum, `If-None-Match: *`, SSE-S3/KMS와 Object Lock `COMPLIANCE` 보존을 요청한다. 같은 객체 재시도는 HEAD checksum으로만 멱등 인정한다.
- DB에는 공개 해시·크기·Content-Type·보관 시각과 비공개 객체 키를 함께 저장한다. API 응답에는 객체 키를 노출하지 않는다.
- 산출물 다운로드는 공개 URL이나 S3 presigned URL을 발급하지 않는다. 인증된 `read` 요청을 API가 중계하며, 결정적 객체 키·Content-Type·크기·S3 metadata·Object Lock `COMPLIANCE`와 보존 시각을 먼저 검증하고 전체 bytes의 SHA-256을 다시 계산한다. 어느 값이든 DB 스냅샷과 다르면 응답하지 않는다.
- 다운로드 응답은 `Content-Disposition: attachment`, `Content-Length`, `x-content-sha256`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`를 고정한다. 성공할 때마다 원문 주체 대신 SHA-256만 포함한 `license.signature.artifact.downloaded` 감사 이벤트를 기록한다.
- 043 이전 봉투의 호환성을 위해 보관 메타데이터는 nullable이지만 043 이후 생성·완료 흐름은 완전한 메타데이터를 항상 기록한다.
- 오류 응답과 로그에는 공급자 응답 본문·인증 token을 포함하지 않음
- 공급자 bearer token은 고정 값 또는 runtime secret 참조로 요청 시점에 해석한다. webhook은 활성 secret과 최대 20개 이전 검증 secret을 모두 timing-safe 비교해 무중단 회전을 지원한다.
- runtime resolver는 `env:NAME`과 `aws-secrets-manager:secret-id#jsonField`를 지원한다. AWS 호출 오류·없는 필드는 안전한 일반 오류로 변환하며 secret 값은 로그나 API에 노출하지 않는다.

실제 WORM 보장은 대상 bucket에 S3 Object Lock이 활성화되어 있어야 한다. 그렇지 않으면 `COMPLIANCE` Put이 실패하며 봉투 생성·완료 적용도 fail-closed로 중단된다.

운영 환경 변수:

| 변수 | 설명 |
| --- | --- |
| `LICENSE_SIGNATURE_ADAPTER` | `generic|docusign`, 기본 `generic` |
| `LICENSE_SIGNATURE_PROVIDER_ID` | URL path·원장에 사용하는 공급자 ID |
| `LICENSE_SIGNATURE_PROVIDER_URL` | generic 봉투 생성 HTTPS JSON endpoint |
| `LICENSE_SIGNATURE_PROVIDER_COMPLETION_URL` | generic 완료 PDF·인증서 조회 HTTPS JSON endpoint |
| `LICENSE_SIGNATURE_DOCUSIGN_ACCOUNT_ID` | DocuSign account ID |
| `LICENSE_SIGNATURE_DOCUSIGN_REST_BASE_URL` | 예: demo `https://demo.docusign.net/restapi`; OAuth userinfo의 account별 base URI를 배포 설정에 고정 |
| `LICENSE_SIGNATURE_DOCUSIGN_MAX_CERTIFICATE_BYTES` | DocuSign Certificate of Completion 최대 크기, 기본 5 MiB |
| `LICENSE_SIGNATURE_DOCUSIGN_JWT_INTEGRATION_KEY` | JWT grant integration key/client ID |
| `LICENSE_SIGNATURE_DOCUSIGN_JWT_USER_ID` | impersonated User ID GUID |
| `LICENSE_SIGNATURE_DOCUSIGN_OAUTH_BASE_URL` | demo `https://account-d.docusign.com`, production `https://account.docusign.com` |
| `LICENSE_SIGNATURE_DOCUSIGN_PRIVATE_KEY_SECRET_REFERENCE` | RSA PKCS#8 private key의 runtime secret 참조; 원문 env 값은 지원하지 않음 |
| `LICENSE_SIGNATURE_DOCUSIGN_OAUTH_TIMEOUT_MS` | OAuth token 요청 timeout, 기본 15초 |
| `LICENSE_SIGNATURE_DOCUSIGN_OAUTH_MAX_RESPONSE_BYTES` | OAuth JSON 응답 상한, 기본 64 KiB |
| `LICENSE_SIGNATURE_DOCUSIGN_TOKEN_REFRESH_LEEWAY_SECONDS` | access token 조기 갱신 여유, 기본 300초 |
| `LICENSE_SIGNATURE_PROVIDER_AUTH_TOKEN` | 공급자 bearer token, 운영 필수 |
| `LICENSE_SIGNATURE_PROVIDER_AUTH_SECRET_REFERENCE` | token 대신 사용할 `env:` 또는 `aws-secrets-manager:` 참조 |
| `LICENSE_SIGNATURE_WEBHOOK_SECRET` | 32바이트 이상 HMAC secret |
| `LICENSE_SIGNATURE_WEBHOOK_ACTIVE_SECRET_REFERENCE` | 활성 HMAC secret 참조, raw secret과 상호 배타적 |
| `LICENSE_SIGNATURE_WEBHOOK_VERIFICATION_SECRET_REFERENCES_JSON` | 이전 검증 secret 참조 JSON 배열, 최대 20개 |
| `LICENSE_SIGNATURE_SECRET_CACHE_TTL_MS` | runtime secret cache, 기본 30초·최대 5분·0은 매 요청 조회 |
| `LICENSE_SIGNATURE_SECRETS_MANAGER_ENDPOINT` | 선택적 Secrets Manager 호환 endpoint |
| `LICENSE_SIGNATURE_PROVIDER_TIMEOUT_MS` | 공급자 호출 timeout, 기본 30초 |
| `LICENSE_SIGNATURE_PROVIDER_MAX_DOCUMENT_BYTES` | PDF 최대 크기, 기본 20 MiB |
| `LICENSE_SIGNATURE_PROVIDER_MAX_RESPONSE_BYTES` | 응답 최대 크기, 기본 64 KiB |
| `LICENSE_SIGNATURE_PROVIDER_MAX_ARTIFACT_RESPONSE_BYTES` | 완료 산출물 JSON 응답 최대 크기, 기본 35 MiB |
| `LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS` | generic 기본 300초, DocuSign Connect 기본 30일 |
| `LICENSE_SIGNATURE_ARTIFACT_BUCKET` | Object Lock 활성화 비공개 bucket, 운영 전자서명 필수 |
| `LICENSE_SIGNATURE_ARTIFACT_KMS_KEY_ID` | 선택적 SSE-KMS key ID |
| `LICENSE_SIGNATURE_ARTIFACT_RETENTION_DAYS` | COMPLIANCE 보존 기간, 기본 2,555일 |
| `LICENSE_SIGNATURE_ARTIFACT_EXPECTED_BUCKET_OWNER` | 선택적 bucket owner 고정 |
| `LICENSE_SIGNATURE_ARTIFACT_S3_ENDPOINT` | 선택적 S3 호환 endpoint |

전자서명 설정이 전혀 없으면 기능은 fail-closed 비활성 상태다. generic은 공급자 ID·생성 URL·완료 URL·webhook secret, DocuSign은 공급자 ID·account ID·REST base URL·Connect HMAC secret이 완전해야 한다. 일부만 설정하면 API 시작을 거부한다. raw 값과 대응 secret 참조를 동시에 지정할 수도 없다. 운영 활성화에는 bearer/access token 또는 완전한 JWT grant 설정과 산출물 bucket도 필수다. 회전은 새 활성 secret을 먼저 배포하고 이전 secret 참조를 검증 배열에 유지한 뒤 webhook 최대 replay 기간과 cache TTL이 지난 후 제거한다.

## 6. 현재 제한

- 한 리비전의 터미널 봉투 재발송은 지원하지 않는다.
- DocuSign 요청·응답·Connect JSON SIM/HMAC과 RS256 JWT grant·token cache/single-flight는 공식 fixture 계약 테스트까지 완료됐지만, 실제 sandbox 계정의 Connect entitlement·OAuth consent·Certificate of Completion 경로·메일 전달·서명 UX 계약 테스트와 법률 검토는 자격증명 제공 뒤 실행해야 한다.
- 승인된 작업공간 보존 정책에 따른 만료일 계산, Object Lock 종료 뒤 전체 version 파기, 잠금 중 실패 원장·분산 재시도·완료 증명은 구현됐다. 법적 보존 기간 자체의 결정과 연장은 Owner 승인 정책 변경으로 수행한다.
