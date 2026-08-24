# 목록 API cursor 페이지네이션

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.3 |
| 기준일 | 2026-08-20 |
| 구현 상태 | 모든 `List*Response` endpoint의 공통 limit·HMAC cursor·scope·만료 검증과 서명 키 회전 완료 |

## API 규칙

- 목록 endpoint는 `limit`과 `cursor` query를 받는다.
- `limit` 기본값은 50, 허용 범위는 1~100이다.
- 다음 항목이 있으면 `nextCursor`가 opaque 문자열이고 마지막 페이지는 `null`이다.
- 새 cursor payload(v3)는 키 ID·버전·다음 offset·조회 scope·발급/만료 Unix millisecond를 포함하고 HMAC-SHA-256으로 서명한다. 기존 v1/v2 cursor도 전환 기간에는 검증한다.
- scope에는 endpoint 종류, 작업공간, 부모 resource ID와 필터가 포함된다. 다른 작업공간·endpoint·필터에 cursor를 재사용하면 `400`이다.
- 서명 변조, 형식 오류, 현재 결과보다 큰 offset도 `400`으로 거부한다.
- 운영 API는 32자 이상의 단일 `API_CURSOR_SIGNING_SECRET` 또는 `API_CURSOR_SIGNING_KEYS_JSON` key ring 없이는 시작하지 않는다. 두 설정을 함께 지정하면 시작을 거부한다.

키 회전은 `API_CURSOR_SIGNING_KEYS_JSON`에 최대 10개를 배열로 지정한다. 첫 키가 발급용 active key이고 나머지는 검증 전용 previous key다. 새 키를 첫 항목에 추가해 배포한 후, 최대 client 순회 기간이 지난 뒤 이전 키를 배열에서 제거한다.

`API_CURSOR_TTL_SECONDS`는 기본 86,400초(24시간), 허용 범위 60초~7일이다. `API_CURSOR_MAXIMUM_CLOCK_SKEW_SECONDS`는 기본 60초, 허용 범위 0~300초다. v3 cursor는 만료됐거나 발급 시각이 허용 오차보다 미래이거나 서명된 수명이 현재 서버 정책보다 길면 거부된다.

```json
[
  { "id": "cursor-2026-09", "secret": "new-secret-at-least-32-characters" },
  { "id": "cursor-2026-08", "secret": "previous-secret-at-least-32-characters" }
]
```

응답 예시:

```json
{
  "items": [{ "id": "capture-2" }],
  "nextCursor": "eyJvZmZzZXQiOj...signed"
}
```

## 적용 범위

작업공간·멤버십·삭제 요청, 작품, Vault 파일, 탐지·실행·공급자 호출·청구 import/fetch·allowlist, 사건·캡처·첨부·대응·발송·수신·증거 패키지, 라이선스·갱신·수락·서명·문서, 알림 목록에 같은 규칙을 적용한다.

다음 핵심 대규모 목록은 PostgreSQL native keyset과 `limit + 1` 조회를 사용한다.

- 작품: `(updated_at DESC, id DESC)`
- 탐지: `(last_seen_at DESC, id DESC)`, 선택적 `work_id` scope 포함
- 사건: `(updated_at DESC, id DESC)`
- Vault 파일: `(version_number ASC, id ASC)`, `work_id` scope 포함

v4 cursor가 마지막 항목의 정렬 튜플을 서명하므로 페이지 사이에 새 항목이 추가돼도 offset 밀림이 발생하지 않는다. 배포 전에 발급된 v1~v3 offset cursor는 전환 기간 동안 기존 전체 목록 경로에서 계속 처리한다.

그 밖의 서비스가 이미 조회 상한을 적용하는 운영 목록은 최대 200개 후보를 읽어 cursor window를 만들고, 일반 업무 목록은 현재 정렬된 전체 결과에 offset window를 적용한다. 목록별 정렬 튜플과 query plan을 확인한 뒤 native keyset으로 순차 전환한다.

## 보안

cursor는 조회 위치이지 권한 증명이 아니다. 모든 페이지 요청에서 인증, 작업공간 membership과 RBAC를 다시 확인한 후 cursor를 해석한다. payload는 기밀이 아니지만 서명으로 무결성과 scope를 고정한다. cursor 원문이나 서명 비밀은 로그·Outbox·업무 DB에 저장하지 않는다.

## 다음 확장

1. 모니터링 실행·공급자 호출·라이선스 등 나머지 대규모 목록의 native keyset 전환
2. 핵심 목록의 query plan·지연 SLO 검증
