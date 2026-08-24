# 승인 대응 문서 발송·수신 원장

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.3 |
| 기준일 | 2026-08-24 |
| 구현 상태 | 승인 스냅샷 발송, HTTPS JSON 어댑터, HMAC 회전 webhook, 전달 결과, RFC822 수신 원본 증명·MIME 첨부 격리, 증거 패키지 연결 완료 |
| 기본 공급자 | 비활성화(`disabled`), 환경 변수로 HTTPS JSON 어댑터 활성화 |

## 1. 안전 원칙

새 발송은 사건 상태가 `contact_prepared`이고 대응 문서의 현재 리비전이 명시적으로 승인된 경우에만 생성한다. 발송 원장에는 승인 리비전 전체, 승인 주체·시각과 대응 유형을 복제해 고정한다. 이후 원문이 편집되어 승인이 무효화돼도 이미 생성된 발송 기록은 바뀌지 않는다.

클라이언트는 발송마다 `Idempotency-Key`를 제공한다. 같은 작업공간·대응 문서·키의 성공 또는 처리 중 발송은 기존 결과를 반환한다. 실패한 발송만 같은 원장 ID와 키로 재시도하며 `attempts`를 증가시킨다. 공급자 호출에도 같은 키를 전달해 네트워크 재시도로 인한 중복 외부 연락을 억제한다.

사건의 `sent`·`waiting` 전이는 자동화하지 않는다. 공급자 제출은 실제 전달을 뜻하지 않으며 사건 상태 변경에는 사용자의 별도 판단이 필요하다.

## 2. 상태와 기록

```mermaid
stateDiagram-v2
    [*] --> sending
    sending --> submitted: 공급자 message ID 수신
    sending --> failed: 공급자 호출 실패
    submitted --> delivered: 전달 결과
    submitted --> bounced: 반송 결과
    submitted --> failed: 공급자 종결 실패
    failed --> sending: 같은 멱등 키 재시도
```

`case_response_deliveries`는 현재 상태와 승인 스냅샷을 보존한다. 공급자 callback의 `providerEventId`는 `case_response_delivery_provider_events`에 추가 전용으로 기록하여 같은 결과의 재처리를 막는다. 수동 외부 회신과 공급자 수신 메일은 `case_response_inbound_responses`에 추가한다. 공급자 레코드는 event ID·canonical payload SHA-256·RFC822 원본 SHA-256/크기/저장 시각·본문 선택 출처·첨부 ID를 함께 고정한다.

전달 결과 시각은 공급자 제출 시각보다 빠를 수 없다. `delivered`·`bounced`는 종결 상태이며 일반 수정과 재전이를 거부한다. 실패 재시도 시 이전 공급자 message ID와 제출·실패 필드는 지운 뒤 새 시도를 시작하지만, 상태 변경 이력은 Transactional Outbox에 남는다.

## 3. API

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `GET` | `/v1/case-responses/{responseId}/deliveries` | `read` | 대응 문서의 발송 원장 조회 |
| `POST` | `/v1/case-responses/{responseId}/deliveries` | `write` | `Idempotency-Key`로 승인 리비전 발송 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}` | `read` | 발송·승인 스냅샷 상세 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/status` | `write` | 공급자 이벤트 ID로 전달·반송·실패 기록 |
| `POST` | `/v1/webhooks/case-response-deliveries/{provider}` | HMAC | 공급자 callback 인증·중복 제거와 결과 기록 |
| `POST` | `/v1/webhooks/case-response-inbound/{provider}` | HMAC | RFC822 원본 회신 검증·불변 증명·첨부 격리 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | `read` | 수신 응답 원장 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | `write` | 외부 회신을 멱등 기록 |

상태 API는 Workspace `write` 권한을 통과하는 내부 기록 경계다. 외부 공급자는 전용 webhook을 사용한다. `x-case-response-timestamp` Unix 초와 `x-case-response-sha256: sha256=<hex>`를 보내며 서명 입력은 `<timestamp>.<canonical JSON>`이다. 기본 과거 300초·미래 60초를 벗어나면 거부한다. 활성 secret과 이전 검증 secret을 모두 timing-safe 비교해 무중단 회전을 지원한다.

webhook payload의 `workspaceId`, `deliveryId`, `providerMessageId`, `eventId`, `occurredAt`, `status`를 strict 검증한다. URL 공급자와 저장된 공급자, 제출 당시 message ID가 모두 일치해야 한다. canonical payload SHA-256은 공급자 이벤트 원장과 Outbox payload에 보존한다.

수신 webhook은 동일 식별자와 함께 canonical base64 `rawMessageBase64`를 받는다. 원본은 최대 30 MiB, MIME part 50개·깊이 4, 첨부 10개·개별 25 MiB·합계 30 MiB로 제한한다. RFC2047 제목·발신자, base64/quoted-printable, multipart를 경계 안에서 해석하고 plain text를 우선하며 HTML만 있으면 태그·script/style을 제거한 텍스트로 고정한다. 본문은 20,000자로 제한하고 선택 출처와 잘림 여부를 증명에 남긴다. 같은 `(workspace, provider, eventId)`가 다른 payload 또는 RFC822 해시로 재사용되면 `409`로 거부한다.

## 4. 공급자 경계

`CaseResponseDeliveryProvider`는 공급자 ID와 `send` 계약만 노출한다. 입력은 고정된 승인 리비전, 대응·사건·작업공간 ID와 멱등 키이며 공급자는 message ID와 제출 시각을 반환한다.

기본 `DisabledCaseResponseDeliveryProvider`는 외부 네트워크 호출을 하지 않고 `provider_not_configured` 실패 원장을 만든다. `HttpJsonCaseResponseDeliveryProvider`는 승인 리비전 전체와 내부 식별자·멱등 키를 JSON으로 POST하며 같은 멱등 키를 HTTP `Idempotency-Key`에도 전송한다. 응답은 `providerMessageId`, `submittedAt`만 허용하는 제한 경계이며 JSON 형식·최대 크기·UTF-8·식별자와 시각을 검증한다. 공급자 오류 본문은 내부 원장이나 API 오류에 복사하지 않는다.

운영에서는 HTTPS와 Bearer 인증을 강제한다. 고정 token 대신 `env:VARIABLE_NAME` 또는 `aws-secrets-manager:secret-id#field` 참조를 사용할 수 있으며 짧은 TTL 뒤 다시 조회해 credential rotation을 반영한다.

```bash
CASE_RESPONSE_DELIVERY_PROVIDER_ID=mail-adapter-v1 \
CASE_RESPONSE_DELIVERY_PROVIDER_URL=https://delivery.example/v1/send \
CASE_RESPONSE_DELIVERY_PROVIDER_AUTH_SECRET_REFERENCE=aws-secrets-manager:artist-guild/case-delivery#token \
CASE_RESPONSE_DELIVERY_WEBHOOK_ACTIVE_SECRET_REFERENCE=aws-secrets-manager:artist-guild/case-delivery#webhook \
pnpm start:api
```

요청 body는 `approvedRevision`, `approvedRevisionNumber`, `caseId`, `deliveryId`, `idempotencyKey`, `responseId`, `responseType`, `workspaceId`다. 성공 응답 계약은 다음과 같다.

```json
{
  "providerMessageId": "provider-message-1",
  "submittedAt": "2026-08-13T01:00:00.000Z"
}
```

## 5. PostgreSQL

`029_case_response_deliveries`, `051_case_response_delivery_webhook`, `074_case_response_inbound_email`은 다음을 추가한다.

- 승인 리비전 JSON과 승인 메타데이터가 불변인 `case_response_deliveries`
- 공급자·이벤트 ID 전역 중복을 막고 canonical payload SHA-256을 보존하는 추가 전용 `case_response_delivery_provider_events`
- 발송별 수신 멱등 키, 공급자 이벤트 부분 유일 인덱스와 불변 UPDATE trigger를 적용한 `case_response_inbound_responses`
- 공급자 원본 객체 key·SHA-256·크기·저장 시각과 본문 parser 증명
- 공급자 첨부의 `origin=provider_inbound`, 수신 응답 복합 FK와 불변 연결
- 대응 문서·사건 복합 외래 키, 공급자 message ID 부분 유일 인덱스
- 상태별 필수 필드 CHECK와 허용 전이만 통과시키는 trigger
- 세 테이블의 `ENABLE/FORCE ROW LEVEL SECURITY`
- Outbox aggregate의 `case_response_delivery` 확장

업무 상태와 Outbox 이벤트는 같은 작업공간 트랜잭션에 저장한다. 공급자 이벤트 행을 먼저 `ON CONFLICT DO NOTHING`으로 확보하므로 동시 중복 callback은 상태를 두 번 전이하지 않는다.

## 6. 이벤트와 증거 패키지

발송 요청·제출·실패·전달·반송과 수신 응답 기록은 각각 `case.response.delivery.*`, `case.response.inbound.recorded` 이벤트를 남긴다. 이벤트 payload에는 본문과 수신자 주소를 넣지 않고 aggregate ID로 권한 확인 후 원장을 조회하게 한다.

새 증거 패키지는 사건의 모든 발송 승인 스냅샷과 현재 결과, 수신 응답을 manifest·CSV·PDF에 포함한다. 수동 수신은 `user_submitted`, 공급자 수신은 `provider_recorded`로 구분하고 공급자 증명 SHA-256을 함께 봉인한다. 확장 ZIP은 현재 비공개 RFC822 객체를 다시 해시한 뒤 `originals/case-response-inbound`에 포함한다. 패키지 생성 뒤 원장이 바뀌어도 기존 Ed25519 또는 HMAC 봉인 manifest는 바뀌지 않는다.

## 7. 운영 후속 과제

1. 실제 메일 공급자별 inbound payload 변환 adapter와 sandbox 계약 테스트
2. 관리자 승인 미리보기와 사건 `sent`·`waiting` 전환 UX 고도화
