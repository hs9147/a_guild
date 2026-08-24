# Artist Guild 구조화 라이선스

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.6 |
| 기준일 | 2026-08-11 |
| 구현 상태 | 템플릿·불변 갱신·클릭랩·외부 전자서명·탐지 연동·불변 PDF·만료 알림 완료 |

## 1. 구현 범위

라이선스는 PDF 파일이 아니라 구조화된 계약 스냅샷으로 저장한다. 현재 한 리비전에는 다음 정보가 포함된다.

- 작품, 구매자 이름·이메일, 외부 계약 참조
- 개인·상업·복합 이용 유형
- 매체와 국가·지역
- 독점, 수정, 재배포, 굿즈, AI 학습, 2차 라이선스 허용 여부
- 크레딧 조건, 발행 수량·노출 한도
- 마이크로 단위 금액, ISO 4217 통화, 결제 상태
- 유효 시작·종료 시각
- exact 또는 명시적 하위 도메인 허용 규칙
- 생성·발급·수락·취소 수행 주체와 시각
- 사용한 템플릿 식별자와 정확한 템플릿 리비전
- 갱신 루트·직전 계약 식별자와 체인 전체에서 연속적인 리비전 번호

템플릿은 이름·설명, 구조화 조건, 허용 도메인과 1~3650일 기본 이용 기간을 저장한다. 변경은 기존 내용을 덮어쓰지 않고 변경 주체·시각이 있는 다음 리비전으로 추가한다. 템플릿으로 Draft를 만들면 현재 리비전의 조건·도메인을 복제하고 종료 시각을 생략한 경우 시작 시각에 기본 기간을 더한다. 이후 템플릿을 바꿔도 기존 라이선스는 변하지 않는다.

수락된 최신 계약은 기존 행을 수정하지 않고 다음 Draft 계약을 만들어 갱신한다. 구매자·조건·도메인은 기본 복제되며 새 값이나 현재 템플릿으로 교체할 수 있다. 구매자 제한 세션은 정확한 `issued` 스냅샷과 클릭랩 동의 증적을 고정한다. 외부 전자서명은 같은 리비전의 불변 PDF로 공급자 봉투를 만들고 HMAC webhook 완료 증명과 라이선스 수락을 원자 저장한다. 공급자의 신원 확인 등급·공인전자서명 효력과 결제 자체 처리는 포함하지 않는다. 수락된 라이선스의 만료 예정 알림은 사용자별 1~90일 설정, 기본 14일 인앱 알림, 선택적 이메일 전달로 제공한다.

## 2. 상태와 유효성

저장 상태는 다음 순서로만 변경된다.

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> issued
    issued --> accepted
    draft --> revoked
    issued --> revoked
    accepted --> revoked
    revoked --> [*]
```

같은 상태 요청은 멱등 처리한다. 종료 시각이 지난 Draft·Issued 라이선스는 발급하거나 수락할 수 없다. 계약 만료는 저장 상태를 덮어쓰지 않고 조회 시점의 파생값 `effectivityStatus`로 계산한다.

| 파생값 | 조건 |
| --- | --- |
| `inactive` | Draft 또는 Issued |
| `scheduled` | Accepted이고 시작 전 |
| `active` | Accepted이고 `[validFrom, validUntil)` 범위 안 |
| `expired` | Accepted이고 종료 시각 이후 |
| `revoked` | 취소됨 |

## 3. API

발급자 API는 작업공간 권한 검사를 수행한다. 조회는 `read`, 생성과 상태 변경은 `write` 권한이 필요하다. `/v1/public/license-acceptance-sessions/...` 구매자 API만 Workspace 회원 인증 대신 생성 시 한 번 표시한 제한 bearer 토큰을 사용한다.

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `GET`, `POST` | `/v1/license-templates` | 템플릿 목록·생성 |
| `GET`, `PATCH` | `/v1/license-templates/{templateId}` | 현재 템플릿·전체 리비전 조회, 다음 리비전 추가 |
| `GET` | `/v1/licenses` | 작업공간 라이선스 목록 |
| `GET` | `/v1/licenses?workId=...` | 작품별 라이선스 목록 |
| `GET` | `/v1/licenses/{licenseId}` | 조건·상태·유효성 상세 |
| `POST` | `/v1/licenses` | 직접 조건 또는 템플릿으로 Draft 라이선스 생성 |
| `GET` | `/v1/licenses/{licenseId}/renewals` | 루트부터 최신까지 갱신 체인 조회 |
| `POST` | `/v1/licenses/{licenseId}/renewals` | 수락된 최신 계약에서 다음 불변 Draft 리비전 생성 |
| `GET`, `POST` | `/v1/licenses/{licenseId}/acceptance-sessions` | 구매자 제한 수락 세션 이력·생성 |
| `POST` | `/v1/license-acceptance-sessions/{sessionId}/cancel` | 대기 수락 세션 취소·만료 확정 |
| `GET` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}` | 제한 토큰으로 고정 발급본·동의 문구 조회 |
| `POST` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}/accept` | 구매자 이메일 일치·명시적 클릭랩 수락 |
| `POST` | `/v1/licenses/{licenseId}/reclassify` | 계약 유효 시점의 일치하는 pending 탐지를 소급 승인 |
| `PATCH` | `/v1/licenses/{licenseId}/status` | `issued`, `accepted`, `revoked` 전이 |
| `GET` | `/v1/licenses/{licenseId}/documents` | 리비전별 불변 발급 문서 목록 |
| `POST` | `/v1/licenses/{licenseId}/documents` | 현재 발급 가능 리비전의 PDF 스냅샷 생성 |
| `GET` | `/v1/license-documents/{documentId}` | 발급 스냅샷·해시 상세 |
| `GET` | `/v1/license-documents/{documentId}/document.pdf` | SHA-256 재현 검증 뒤 PDF 다운로드 |
| `GET`, `POST` | `/v1/licenses/{licenseId}/signature-envelopes` | 리비전별 외부 전자서명 봉투 목록·생성 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}` | 봉투 상태·완료 증명 조회 |
| `POST` | `/v1/webhooks/license-signatures/{provider}` | HMAC 인증 공급자 상태 webhook 수신 |
| `GET`, `PUT` | `/v1/notification-preferences/me` | 내 만료 알림 채널·이메일·사전 기간 조회·변경 |
| `GET` | `/v1/notifications` | 내 만료 예정 알림과 전달 상태 조회 |
| `POST` | `/v1/notifications/{notificationId}/read` | 내 알림 읽음 처리 |

발급 뒤 조건을 수정하는 API는 의도적으로 제공하지 않는다. 갱신은 각 리비전에 새 라이선스 ID를 부여하므로 이전 상태·기간·문서·알림 이력은 그대로 남는다. 기본 시작 시각은 직전 종료 시각이고 기본 종료 시각은 직전 계약과 같은 기간 뒤다. 시작 시각을 늦춰 공백을 둘 수는 있지만 직전 기간과 겹칠 수 없다. 체인의 최신 항목이면서 `accepted`인 계약만 다음 갱신을 만들 수 있다.

## 4. 탐지 승인 연동

새 탐지를 저장할 때 다음 순서로 정상 사용 근거를 확인한다.

1. 작업공간 또는 작품 허용 목록
2. 해당 작품의 `active` 라이선스 도메인
3. 근거가 없으면 `pending` 유지

라이선스 일치는 hostname exact 비교 또는 `includeSubdomains=true` 규칙의 실제 하위 도메인만 허용한다. `example.com.evil.test` 같은 단순 접미사 위장은 일치하지 않는다. 자동 판정은 `pending` 결과에만 적용하므로 사용자가 이미 내린 판정을 덮어쓰지 않는다. 취소·만료 뒤 새 탐지는 자동 승인하지 않지만 과거 승인 결과도 자동으로 되돌리지 않는다.

소급 판정은 수락 이력이 있는 계약에 대해 탐지의 `detectedAt`이 `[validFrom, validUntil)` 안인지 확인한다. 계약이 중도 취소됐다면 종료 경계는 더 이른 `revokedAt`이다. 따라서 현재 만료·취소 상태여도 실제 유효 시점에 관측된 pending 탐지는 승인할 수 있지만, 취소 시각 이후 탐지와 다른 도메인, 이미 사용자가 판정한 탐지는 변경하지 않는다. 동시 요청은 저장 시점에도 pending인 행만 조건부 갱신하고 `detection.reviewed` Outbox 이벤트를 같은 트랜잭션에 기록한다.

## 5. 영속화와 이벤트

- `licenses`: 구조화 조건 JSONB, 구매자, 기간, 상태, 수행 주체와 시각
- `license_templates`: 현재 템플릿 스냅샷과 생성 출처
- `license_template_revisions`: 조건·도메인·기본 기간의 추가 전용 전체 이력
- `license_domains`: 정규화 도메인과 하위 도메인 정책
- `license_documents`: 정확한 라이선스 리비전·작품 스냅샷, 렌더러 버전과 PDF SHA-256
- `license_acceptance_sessions`: 해시된 제한 토큰, 정확한 `issued` 스냅샷·해시, 클릭랩 버전·수락 증적
- `license_signature_envelopes`: 정확한 발급 문서·공급자 봉투·서명자·상태·완료 증명
- `license_signature_envelope_events`: 공급자 이벤트 ID·payload 해시·발생/수신 시각·적용 여부
- 작품과 라이선스, 라이선스와 도메인은 `workspace_id`를 포함한 복합 외래 키로 연결
- 라이선스 관련 여덟 테이블 모두 `ENABLE/FORCE ROW LEVEL SECURITY`
- 템플릿 생성·수정은 `license.template.created`, `license.template.revised` Outbox 이벤트와 원자 저장
- 라이선스는 사용한 템플릿 리비전을 복합 외래 키로 고정하며 이 출처의 UPDATE를 trigger로 차단
- 생성과 실제 상태 변경은 업무 행과 같은 트랜잭션에 `license.created`, `license.status.changed` Outbox 이벤트 저장
- 갱신 Draft와 `license.renewal.created` 이벤트를 같은 트랜잭션에 저장
- 수락 세션 생성·취소·만료와 구매자 수락 증적을 전용 Outbox 이벤트로 감사하고, 완료 시 라이선스 상태와 원자 저장
- 루트·직전 계약·리비전·작품 연결은 외래 키, 유일 제약과 insert/update trigger로 보호
- 문서 생성은 `license.document.created`, 검증된 다운로드는 `license.document.downloaded` 감사 이벤트 저장
- 전자서명 원본·완료 PDF·완료 인증서는 인증된 `read` 요청에서 Object Lock·metadata·전체 SHA-256을 재검증한 뒤 전달하고 `license.signature.artifact.downloaded` 감사 이벤트 저장
- 조건·기간·도메인은 최초 INSERT 뒤 상태 저장 경로에서 갱신하지 않음
- 문서 행은 UPDATE trigger로 전체 변경을 거부하고 라이선스 리비전별 하나만 허용

상세 설계와 운영 제약: [라이선스 PDF 문서](./license-documents.md)

만료 알림·이메일 공급자 계약: [라이선스 만료 예정 알림](./license-expiration-notifications.md)

갱신 체인 불변식과 요청 규칙: [라이선스 갱신 체인](./license-renewals.md)

구매자 제한 토큰·클릭랩 증적·법적 경계: [라이선스 구매자 제한 수락 세션](./license-acceptance-sessions.md)

공급자 봉투·HMAC webhook·완료 증명: [외부 전자서명 봉투와 완료 증명](./license-signatures.md)

## 6. 다음 구현

1. 실제 DocuSign sandbox 계정의 Connect·OAuth·메일/서명 UX·완료 인증서 계약 테스트와 관할별 법적 검토
2. Owner 승인 보존 정책 변경에 따른 법적 보존 기간 연장 의사결정
