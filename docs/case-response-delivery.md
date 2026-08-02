# 승인 대응 문서 발송·수신 원장

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-01 |
| 구현 상태 | 승인 스냅샷 발송, 재시도, 전달 결과, 수신 응답, 증거 패키지 연결 완료 |
| 기본 공급자 | 비활성화(`disabled`), 운영 어댑터를 명시적으로 주입해야 함 |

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

`case_response_deliveries`는 현재 상태와 승인 스냅샷을 보존한다. 공급자 callback의 `providerEventId`는 `case_response_delivery_provider_events`에 추가 전용으로 기록하여 같은 결과의 재처리를 막는다. 외부 회신은 `case_response_inbound_responses`에 발신자·채널·제목·본문·수신 시각·기록 주체와 별도 멱등 키로 추가한다.

전달 결과 시각은 공급자 제출 시각보다 빠를 수 없다. `delivered`·`bounced`는 종결 상태이며 일반 수정과 재전이를 거부한다. 실패 재시도 시 이전 공급자 message ID와 제출·실패 필드는 지운 뒤 새 시도를 시작하지만, 상태 변경 이력은 Transactional Outbox에 남는다.

## 3. API

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `GET` | `/v1/case-responses/{responseId}/deliveries` | `read` | 대응 문서의 발송 원장 조회 |
| `POST` | `/v1/case-responses/{responseId}/deliveries` | `write` | `Idempotency-Key`로 승인 리비전 발송 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}` | `read` | 발송·승인 스냅샷 상세 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/status` | `write` | 공급자 이벤트 ID로 전달·반송·실패 기록 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | `read` | 수신 응답 원장 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | `write` | 외부 회신을 멱등 기록 |

상태 API는 공개 webhook endpoint가 아니다. 현재는 Workspace `write` 권한을 통과하는 내부 기록 경계다. 운영 공급자 webhook은 서명·재전송 시각을 검증하는 전용 gateway에서 `providerEventId`를 추출해 같은 도메인 서비스를 호출해야 한다.

## 4. 공급자 경계

`CaseResponseDeliveryProvider`는 공급자 ID와 `send` 계약만 노출한다. 입력은 고정된 승인 리비전, 대응·사건·작업공간 ID와 멱등 키이며 공급자는 message ID와 제출 시각을 반환한다.

기본 `DisabledCaseResponseDeliveryProvider`는 외부 네트워크 호출을 하지 않고 `provider_not_configured` 실패 원장을 만든다. 배포 환경은 검증된 이메일·플랫폼 어댑터를 App Context에 주입해야 한다. 공급자 자격증명, webhook 서명 검증과 수신 메일 파싱은 저장소에 포함하지 않는다.

## 5. PostgreSQL

`029_case_response_deliveries`는 다음을 추가한다.

- 승인 리비전 JSON과 승인 메타데이터가 불변인 `case_response_deliveries`
- 공급자 이벤트 ID 중복을 막는 추가 전용 `case_response_delivery_provider_events`
- 발송별 수신 멱등 키와 불변 UPDATE trigger를 적용한 `case_response_inbound_responses`
- 대응 문서·사건 복합 외래 키, 공급자 message ID 부분 유일 인덱스
- 상태별 필수 필드 CHECK와 허용 전이만 통과시키는 trigger
- 세 테이블의 `ENABLE/FORCE ROW LEVEL SECURITY`
- Outbox aggregate의 `case_response_delivery` 확장

업무 상태와 Outbox 이벤트는 같은 작업공간 트랜잭션에 저장한다. 공급자 이벤트 행을 먼저 `ON CONFLICT DO NOTHING`으로 확보하므로 동시 중복 callback은 상태를 두 번 전이하지 않는다.

## 6. 이벤트와 증거 패키지

발송 요청·제출·실패·전달·반송과 수신 응답 기록은 각각 `case.response.delivery.*`, `case.response.inbound.recorded` 이벤트를 남긴다. 이벤트 payload에는 본문과 수신자 주소를 넣지 않고 aggregate ID로 권한 확인 후 원장을 조회하게 한다.

새 증거 패키지는 사건의 모든 발송 승인 스냅샷과 현재 결과, 수신 응답을 manifest·CSV·PDF에 포함한다. 발송은 `system_generated`, 수신 응답은 `user_submitted` origin으로 구분한다. 패키지 생성 뒤 원장이 바뀌어도 기존 HMAC 봉인 manifest는 바뀌지 않는다.

## 7. 운영 후속 과제

1. 이메일 또는 플랫폼별 실제 발송 어댑터와 credential rotation
2. 공급자별 서명 검증 webhook gateway와 허용 IP가 아닌 서명 중심 인증
3. 수신 메일 parser·첨부 격리 검사와 스레드 연결
4. 관리자 승인 UX, 미리보기와 사건 `sent`·`waiting` 전환 UX

