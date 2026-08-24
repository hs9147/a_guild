# 신청자 활동 사실 공개

| 항목 | 내용 |
| --- | --- |
| 계약 버전 | `artist-guild-ans-activity-disclosure-v1` |
| 목적 | `ans_certification` |
| 법적 의미 | `server_recorded_activity_not_rights_ownership` |
| 저장소 | 인메모리 또는 PostgreSQL migration `072_subject_activity_disclosures` |

## 1. 목적과 경계

신청자는 자신의 a_guild 활동 중 서버가 기록한 사실만 지정한 ANS 심사자에게 공개할 수 있다. 이 응답은 활동 기록이며 저작권 등록, 저작자성 또는 권리 귀속을 보증하지 않는다. 판단은 심사자가 수행한다.

공개되는 사실은 다음과 같다.

- 신청자의 OIDC `(issuer, subject)`와 지정 심사자의 `(issuer, subject)`
- 신청자가 생성한 작품의 서버 등록 시각과 변경 불가 생성 주체
- 신청자가 남긴 추가 전용 메타데이터 리비전 번호·서버 변경 시각·변경 주체
- 신청자가 만든 라이선스의 수락 시각과 `clickwrap`, `external_signature`, `recorded` 방식
- 완료된 외부 전자서명의 완료 시각과 공급자 완료 증명 ID의 SHA-256

다음 정보는 공개하지 않는다.

- 사용자 주장인 `authoredAt`, `firstPublishedAt`, `publicationUrls`
- 작품 제목·설명·AI 자기신고, 작업공간 이름과 원본 내부 ID
- 다른 구성원의 subject, 라이선스 조건·구매자 정보, 공급자 완료 증명 원문
- Vault 원본·파생본, 사건·탐지·증거 패키지 업무 데이터

작품·라이선스·서명 연결에는 원본 ID 대신 공개 스냅샷마다 안정적인 SHA-256 `factId`를 사용한다. PostgreSQL CHECK도 금지된 사용자 주장 키가 스냅샷 JSON에 들어가는 것을 거부한다.

## 2. 동의·대상 제한

발급 요청은 `consentAcknowledged: true`, 목적, 지정 심사자의 issuer와 subject를 요구한다. 현재 기술 계약의 동의 버전은 `artist-guild-ans-activity-disclosure-v1`이다. 실제 신청 화면에 표시할 법률 문안은 주관자·chofam·ethos 승인 대상이며, 승인 문안이 달라지면 계약 버전을 올려야 한다.

발급 결과의 access token은 한 번만 반환하고 데이터베이스에는 SHA-256만 저장한다. 심사자 조회는 다음 조건을 모두 만족해야 한다.

1. 요청자의 OIDC `(issuer, subject)`가 발급 시 지정한 심사자와 정확히 일치한다.
2. `x-activity-disclosure-token`이 저장된 해시와 일치한다.
3. 공개 기록이 만료되거나 철회되지 않았다.

기본 유효기간은 24시간, 서버 최대값은 7일이며 `SUBJECT_ACTIVITY_DISCLOSURE_MAX_TTL_MS`로 조정할 수 있다. 허용 가능한 최대 설정은 30일이다. 신청자와 심사자가 같은 신원인 self-review는 거부한다.

## 3. API

이 API들은 사용자 범위 API라 `x-workspace-id`를 받지 않는다. OIDC 설정이 없을 때만 비운영 개발용 `x-development-subject`를 사용한다.

| 메서드 | 경로 | 권한과 결과 |
| --- | --- | --- |
| `POST` | `/v1/activity-disclosures` | 신청자가 명시적 동의로 동결 스냅샷 발급, access token 1회 반환 |
| `GET` | `/v1/activity-disclosures` | 신청자 자신의 발급 목록과 `active`, `expired`, `revoked` 상태 |
| `GET` | `/v1/activity-disclosures/{disclosureId}` | 지정 심사자 신원과 access token으로 동결 스냅샷 조회 |
| `DELETE` | `/v1/activity-disclosures/{disclosureId}` | 신청자가 추가 전용 철회 기록 생성 |

모든 응답은 `Cache-Control: private, no-store`를 사용한다.

발급 예시:

```http
POST /v1/activity-disclosures HTTP/1.1
Authorization: Bearer <applicant-access-token>
Content-Type: application/json

{
  "consentAcknowledged": true,
  "purpose": "ans_certification",
  "reviewerIssuer": "https://identity.example.org",
  "reviewerSubject": "ethos-reviewer-subject",
  "expiresInSeconds": 86400
}
```

심사자 조회 예시:

```http
GET /v1/activity-disclosures/<disclosure-id> HTTP/1.1
Authorization: Bearer <reviewer-access-token>
x-activity-disclosure-token: <one-time-returned-token>
```

## 4. 테넌트와 디렉터리 경계

공개 생성 시 신청자가 속한 활성 작업공간을 먼저 찾고, 각 작업공간마다 별도 RLS 트랜잭션으로 사실을 수집한다. 심사자에게 작업공간을 가로지르는 업무 조회 권한을 주지 않으며, 심사자는 전역의 동결 스냅샷만 대상 신원과 별도 token으로 읽는다.

society Directory 색인은 `name`, `orgRef`, `profileRef`만 소유한다. 프로필 본문은 a_guild가 소유하고 society는 불투명 참조만 보관한다. a_guild는 OIDC 소비자이며 society용 길드 회원 검색 API나 별도 신원 발급 표면을 만들지 않는다. 기존 `/v1/workspaces/{workspaceId}/memberships`는 작업공간 관리자가 자신의 테넌트 권한을 관리하는 내부 제품 표면이지 society Directory 표면이 아니다.

이 경계는 `GET /v1/system/capabilities`의 `directoryProfileBoundary`로 기계 판독할 수 있다.

## 5. PostgreSQL 불변성

`subject_activity_disclosures`는 발급 시점의 전체 JSON 스냅샷, 신청자·심사자 신원, 목적·동의 버전, token hash와 유효기간을 저장한다. `subject_activity_disclosure_revocations`는 신청자 신원과 철회 시각만 추가한다.

- 두 테이블 모두 UPDATE·DELETE trigger가 모든 변경을 거부한다.
- 철회 trigger는 공개 기록의 신청자 issuer·subject와 철회자가 정확히 같은지 검증한다.
- API runtime 역할에는 SELECT·INSERT만 부여하고 UPDATE·DELETE는 회수한다.
- 공개 원장은 여러 작업공간에서 생성한 최소 사실의 동결 결과이므로 `workspace_id`를 갖지 않는다. 원본 업무 데이터 수집만 기존 FORCE RLS 안에서 수행한다.

## 6. 자동 검증

- 도메인: 금지 필드·원본 ID·다른 주체 리비전 배제, reviewer/token/self-review 규칙
- API: 발급·신청자 목록·지정 심사자 조회·철회 전체 흐름과 `no-store`
- PostgreSQL: migration 072 새 DB, 금지 JSON key CHECK, 공개·철회 불변 trigger, 잘못된 철회자 거부, runtime 최소 권한
