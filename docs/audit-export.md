# 감사 이벤트 내보내기

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-13 |
| API | `GET /v1/audit-events/export.ndjson` |
| 권한 | Workspace Owner 또는 Admin의 `manage_audit` |
| 형식 | canonical NDJSON v1 |
| 최대 범위 | 요청당 이벤트 10,000개 |

## 동작

`from`과 `to`는 offset이 포함된 ISO 8601 시각이며 양 끝을 포함한다. 서버는 Workspace의 Transactional Outbox 이벤트를 `(occurred_at, id)` 오름차순으로 읽는다. 10,000개를 초과하면 파일을 일부만 반환하지 않고 `400`으로 거부하므로 기간을 나누어 다시 요청해야 한다.

```bash
curl -sS \
  -H 'x-development-subject: owner-1' \
  -H 'x-workspace-id: workspace-1' \
  'http://127.0.0.1:4000/v1/audit-events/export.ndjson?from=2026-08-01T00%3A00%3A00.000Z&to=2026-08-13T23%3A59%3A59.999Z' \
  --output audit.ndjson
```

응답은 `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, attachment 파일명, `X-Audit-Export-Id`, `X-Content-Sha256`를 포함한다. 본문 마지막에도 newline이 있다.

첫 줄은 manifest다.

```json
{"createdAt":"2026-08-13T00:00:00.000Z","eventCount":1,"exportId":"export-1","format":"artist-guild-audit-ndjson-v1","from":"2026-08-01T00:00:00.000Z","kind":"manifest","to":"2026-08-13T23:59:59.999Z","workspaceId":"workspace-1"}
```

이후 각 줄은 이벤트다. 객체 key를 재귀적으로 정렬한 canonical JSON을 사용하며 각 이벤트에는 canonical payload의 `payloadSha256`이 포함된다. 파일 전체 SHA-256은 응답 헤더와 `audit_exports.content_sha256`에 동일하게 고정된다.

## 감사 원장과 불변성

내보내기 성공 시 다음 두 기록을 한 PostgreSQL 트랜잭션에 저장한다.

- `audit_exports`: 범위, 건수, 형식, 파일 SHA-256, 생성 시각, 요청 주체 SHA-256
- `audit.export.created`: export ID와 범위·건수·digest를 가진 Outbox 이벤트

OIDC subject 원문은 export 원장과 응답에 저장하지 않는다. `audit_exports`는 RLS로 Workspace를 격리하며 UPDATE·DELETE를 trigger가 거부한다. migration 048부터 Outbox의 ID, Workspace, aggregate, event type/version, payload, 발생·생성 시각도 변경할 수 없다. 발행 처리에 필요한 claim, attempts, available/published 시각과 마지막 오류만 운영 상태로 갱신할 수 있다.

export 생성 이벤트는 원본 이벤트를 조회한 뒤 기록되므로 자신이 만든 `audit.export.created`는 같은 파일에 재귀적으로 포함되지 않는다.

## 검증

```bash
shasum -a 256 audit.ndjson
```

출력 digest가 `X-Content-Sha256`과 일치해야 한다. 각 event 줄에서 `payload`만 같은 canonical 규칙으로 직렬화해 SHA-256을 계산하면 `payloadSha256`을 독립적으로 확인할 수 있다.

## 운영 경계

- export 파일에는 도메인 이벤트 payload가 포함되므로 일반 애플리케이션 로그나 공개 객체 저장소에 올리지 않는다.
- 다운로드 권한과 보존 기한은 조직의 개인정보·감사 정책에 맞춰 별도로 적용한다.
- 대량 기간은 UTC 일·월 단위로 분할하고 각 파일의 manifest와 digest를 함께 보존한다.
- CSV/PDF 변환본보다 NDJSON 원본을 검증 기준으로 사용한다.
