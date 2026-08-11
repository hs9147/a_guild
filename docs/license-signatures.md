# 외부 전자서명 봉투와 완료 증명

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-11 |
| 구현 상태 | 공급자 중립 봉투 생성·HMAC webhook·완료 증명 원장·라이선스 원자 수락 완료 |
| 마이그레이션 | `042_license_signature_envelopes` |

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
- 완료 증명 ID와 완료 문서 SHA-256이 존재
- 연결 라이선스가 같은 리비전의 `issued` 상태
- 공급자 완료 시각이 라이선스 `validUntil`보다 빠름

이미 수락·취소됐거나 늦게 완료된 경우에도 완료 증명은 보존하지만 라이선스 상태는 변경하지 않는다. 동시 webhook은 `updatedAt` 낙관적 fencing과 행 잠금으로 재시도하며 봉투·이벤트·라이선스·Outbox 중 일부만 커밋되지 않는다.

## 3. API

| 메서드 | 경로 | 권한·설명 |
| --- | --- | --- |
| `GET` | `/v1/licenses/{licenseId}/signature-envelopes` | `read`, 리비전별 봉투 목록 |
| `POST` | `/v1/licenses/{licenseId}/signature-envelopes` | `write`, 정확한 불변 PDF로 공급자 봉투 생성 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}` | `read`, 봉투·완료 증명 조회 |
| `POST` | `/v1/webhooks/license-signatures/{provider}` | HMAC 인증, 공급자 상태 이벤트 수신 |

봉투 생성은 `issued|accepted` 라이선스와 구매자 이메일을 요구한다. 결정적 내부 봉투 ID를 공급자 `Idempotency-Key`에도 사용한다. 재요청은 기존 리비전 봉투를 반환하며 공급자가 다른 ID를 반환하면 충돌로 중단한다.

webhook은 원본 JSON 객체를 먼저 canonical key 순서로 직렬화해 서명을 검증한 다음 strict DTO 검증을 수행한다. 헤더 계약은 다음과 같다.

- `x-license-signature-timestamp`: Unix 초
- `x-license-signature-sha256`: `sha256=<64자리 hex>`
- 서명 입력: `<timestamp>.<canonical JSON>`
- 알고리즘: HMAC-SHA256
- 기본 replay 허용 범위: 과거 300초, 미래 60초

완료 payload는 `completedDocumentSha256`, `completionProofId`, `signerEmail`, `signerName`을 반드시 포함한다. 거절은 선택적 `declineReason`, 실패는 안전한 소문자 `failureCode`를 사용한다.

## 4. 공급자 HTTP 계약

API는 특정 전자서명 제품 SDK 대신 HTTPS JSON 경계를 제공한다. 공급자 endpoint로 PDF base64, 파일명·SHA-256, 내부 봉투 ID, 작업공간·라이선스·문서 식별자와 서명자 정보를 POST한다. 응답은 다음 최소 계약이다.

```json
{
  "providerEnvelopeId": "provider-envelope-id",
  "status": "pending"
}
```

초기 상태는 `pending|sent`만 허용한다. redirect는 거부하고 요청 timeout, PDF 최대 크기, 응답 최대 크기와 JSON content type을 강제한다. 운영에서는 HTTPS와 bearer token이 필수다. endpoint URL의 userinfo, query, fragment는 secret 유출을 막기 위해 거부한다.

## 5. 영속화와 보안

- `license_signature_envelopes`: 정확한 라이선스·리비전·문서, 공급자 봉투, 최초 서명자, 상태와 완료 증명
- `license_signature_envelope_events`: 공급자 이벤트 ID, payload SHA-256, 발생·수신 시각, 상태 적용 여부
- 두 테이블 모두 `ENABLE/FORCE RLS`
- 봉투 식별 정보와 터미널 상태는 trigger로 불변
- 이벤트 행은 모든 UPDATE를 trigger로 차단
- 완료 PDF 바이트 자체는 공급자에 있으며 시스템에는 완료 문서 SHA-256과 증명 ID를 보존
- 오류 응답과 로그에는 공급자 응답 본문·인증 token을 포함하지 않음

운영 환경 변수:

| 변수 | 설명 |
| --- | --- |
| `LICENSE_SIGNATURE_PROVIDER_ID` | URL path·원장에 사용하는 공급자 ID |
| `LICENSE_SIGNATURE_PROVIDER_URL` | 봉투 생성 HTTPS JSON endpoint |
| `LICENSE_SIGNATURE_PROVIDER_AUTH_TOKEN` | 공급자 bearer token, 운영 필수 |
| `LICENSE_SIGNATURE_WEBHOOK_SECRET` | 32바이트 이상 HMAC secret |
| `LICENSE_SIGNATURE_PROVIDER_TIMEOUT_MS` | 공급자 호출 timeout, 기본 30초 |
| `LICENSE_SIGNATURE_PROVIDER_MAX_DOCUMENT_BYTES` | PDF 최대 크기, 기본 20 MiB |
| `LICENSE_SIGNATURE_PROVIDER_MAX_RESPONSE_BYTES` | 응답 최대 크기, 기본 64 KiB |
| `LICENSE_SIGNATURE_WEBHOOK_MAX_AGE_SECONDS` | webhook replay 범위, 기본 300초 |

핵심 네 변수가 모두 없으면 기능은 fail-closed 비활성 상태다. 일부만 설정하면 API 시작을 거부한다.

## 6. 현재 제한

- 공급자별 인증서·감사 PDF 다운로드와 장기 WORM 저장은 아직 포함하지 않는다.
- 한 리비전의 터미널 봉투 재발송은 지원하지 않는다.
- secret manager 참조와 HMAC 키 회전은 후속 운영 범위다.
- 공급자별 계약 테스트와 법률 검토는 실제 공급자 선정 뒤 추가해야 한다.
