# 사건 대응 문서 초안과 승인

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-01 |
| 구현 상태 | 초안 생성·편집 리비전·명시적 승인·멱등 발송 원장 연결 완료 |
| 대응 유형 | 삭제 요청, 출처 표기 요청, 라이선스 제안 |

## 1. 원칙

대응 문서는 자동 발송 명령이 아니라 사용자가 검토할 초안이다. 시스템은 외부 연락을 사용자의 명시적 승인 없이 실행하지 않는다. 승인에는 승인 주체·시각과 승인한 정확한 리비전 번호를 기록한다.

승인된 문서를 다시 편집하면 기존 승인은 즉시 무효화되고 상태가 `draft`로 돌아간다. 새 리비전을 다시 승인해야 후속 발송의 입력으로 사용할 수 있다. 이전 리비전은 덮어쓰지 않는다.

## 2. 모델

| 구분 | 값 |
| --- | --- |
| `responseType` | `takedown_request`, `attribution_request`, `license_offer` |
| `channel` | `email`, `platform_form`, `other` |
| `status` | `draft`, `approved` |
| 리비전 필드 | 수신자 이름·주소, 제목, 본문, 생성 주체·시각 |
| 승인 필드 | 승인 리비전 번호, 승인 주체·시각 |

본문은 20,000자, 제목·수신자 정보는 제한 길이를 적용한다. 수신 주소는 이메일뿐 아니라 플랫폼 신고 form URL과 기타 식별자를 지원하므로 현재 단계에서는 문자열로 보존한다.

## 3. API

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `GET` | `/v1/cases/{caseId}/responses` | `read` | 사건의 대응 문서와 전체 리비전 조회 |
| `POST` | `/v1/cases/{caseId}/responses` | `write` | 리비전 1의 대응 초안 생성 |
| `GET` | `/v1/case-responses/{responseId}` | `read` | 대응 문서·리비전·승인 상세 조회 |
| `PATCH` | `/v1/case-responses/{responseId}` | `write` | 내용이 바뀐 경우 다음 리비전 추가 |
| `POST` | `/v1/case-responses/{responseId}/approve` | `write` | 현재 리비전 명시 승인 |

같은 내용의 PATCH와 이미 승인된 같은 문서의 재승인은 멱등 처리한다.

## 4. PostgreSQL

`026_case_responses` 마이그레이션은 다음을 추가한다.

- `case_responses`: 사건 연결, 유형, 현재 리비전, 상태와 승인 원장
- `case_response_revisions`: 수신처·제목·본문의 추가 전용 리비전
- 사건 복합 외래 키와 사건별 최신 문서 인덱스
- 두 테이블의 `ENABLE/FORCE ROW LEVEL SECURITY`
- identity 변경, 리비전 건너뛰기, 승인 없는 상태 전이를 거부하는 trigger
- 리비전 UPDATE를 전부 거부하는 불변성 trigger
- Outbox aggregate의 `case_response` 확장

리비전 insert, 현재 리비전 갱신과 `case.response.revised` 이벤트는 한 트랜잭션에 저장된다. 승인 상태와 `case.response.approved`도 같은 원자성 경계를 사용한다.

## 5. 이벤트

| 이벤트 | 조건 | 최소 payload |
| --- | --- | --- |
| `case.response.created` | 최초 초안 생성 | `caseId`, `responseType`, `revisionNumber` |
| `case.response.revised` | 변경 내용의 새 리비전 추가 | `caseId`, `revisionNumber` |
| `case.response.approved` | 현재 리비전 승인 | `caseId`, `revisionNumber` |

본문·수신 주소는 이벤트 payload에 넣지 않는다. 후속 Worker는 aggregate ID로 승인 상태와 승인 리비전을 다시 읽어야 한다.

## 6. 증거 패키지

새 증거 패키지는 생성 시점의 `approved` 대응 문서만 포함한다. manifest에는 전체 편집 이력 대신 승인된 정확한 리비전, 승인 주체·시각과 문서 유형을 `user_submitted` origin으로 보존한다. CSV에는 승인 메타데이터가, PDF에는 “승인된 대응 문서” 카드가 들어간다.

## 7. 발송 연결

승인된 정확한 리비전만 멱등 발송 요청의 입력이 된다. 공급자 message ID·제출·전달·실패·반송 결과와 외부 수신 응답은 별도 불변 원장에 보존한다. 기본 공급자는 안전하게 비활성화되어 있으며 운영 발송 어댑터를 명시적으로 주입해야 한다. 상세 규칙은 [승인 대응 문서 발송·수신 원장](./case-response-delivery.md)을 따른다.
