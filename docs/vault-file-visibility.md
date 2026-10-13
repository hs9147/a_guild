# Vault 파일별 공개 범위

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-20 |
| 적용 대상 | 사용자 업로드 `source` 파일과 서버 생성 WebP 파생본 |
| API 생략 기본값 | `monitoring` (기존 호환성 유지) |
| 웹 업로드 기본 선택 | `private` (2026-10-03부터 명시적으로 전송) |

## 1. 정책

| 값 | 외부 모니터링 | 익명 파생본 다운로드 | 원본 다운로드 |
| --- | --- | --- | --- |
| `private` | 차단 | 차단 | 제공하지 않음 |
| `monitoring` | 허용 | 차단 | 제공하지 않음 |
| `public` | 허용 | 단기 승인 대상 제공 | 제공하지 않음 |

기존 파일은 동작 호환을 위해 `monitoring`으로 이관한다. 공개 범위는 저장 위치나 파일 종류를 바꾸지 않는다. 클라이언트는 계속 `source`만 업로드하고, 외부로 전달될 수 있는 객체는 서버가 검증된 원본에서 생성한 메타데이터 제거 WebP 파생본뿐이다.

## 2. API

업로드 세션 생성 시 `visibility`를 생략하면 `monitoring`이다.

2026-10-03 독립형 창작 화면은 `visibility: "private"`를 기본 전송한다. 기존 파일의 범위는 바꾸지 않으며, 사용자가 이미지 모니터링 또는 공개 파생본을 명시적으로 선택할 수 있다.

```json
{
  "clientSha256": "<64 hex>",
  "contentType": "image/png",
  "fileKind": "source",
  "fileName": "original.png",
  "sizeBytes": 123456,
  "visibility": "private"
}
```

인증된 쓰기 권한 사용자는 다음 API로 범위를 바꾼다.

```http
PATCH /v1/vault/files/{fileId}/visibility
content-type: application/json

{"visibility":"public"}
```

`public`이며 `available`인 파일만 익명 파생본 대상 발급이 가능하다.

```http
GET /v1/public/vault-files/{workspaceId}/{fileId}/derivative
```

응답은 기본 5분짜리 GET 대상이다. API는 발급 직전에 파생본 저장소의 MIME, 바이트 크기와 SHA-256을 전체 객체에서 다시 계산해 데이터베이스 기록과 모두 일치하는 경우에만 대상을 반환한다. 응답에는 source key, 파생본 key, 원본 파일명 또는 원본 해시가 포함되지 않으며 `Cache-Control: no-store`를 설정한다.

범위를 `private` 또는 `monitoring`으로 되돌리면 이후 대상 발급은 즉시 404로 차단된다. 이미 발급된 저장소 서명 URL은 짧은 만료 시각까지 유효할 수 있다.

## 3. 저장과 감사

`vault_files`는 `visibility`, `visibility_changed_at`, `visibility_changed_by_subject`를 저장한다. 범위가 실제로 바뀔 때만 같은 트랜잭션에서 `vault.file.visibility.changed` Outbox 이벤트를 추가한다. 같은 값의 반복 요청은 멱등이며 감사 시각·주체를 변경하지 않는다.

PostgreSQL trigger는 공개 범위를 바꾸지 않은 채 감사 필드만 수정하는 시도, 감사 시각의 역행, `updated_at`보다 늦은 변경 시각과 비어 있는 변경 주체를 거부한다. 모니터링의 도메인 선택과 PostgreSQL 스케줄 후보 조회는 모두 `private` 파일을 제외한다.

## 4. 운영 경계

- Source Vault와 Public Derivative bucket은 모두 공개 접근 차단 상태를 유지한다.
- `public`은 bucket ACL 공개가 아니라 애플리케이션이 검증 후 단기 읽기 권한을 발급할 수 있다는 뜻이다.
- API에는 Public Derivative 읽기 및 서명 권한만 부여하고 source 원본을 공개 API 경로에 연결하지 않는다.
- 범위 변경 이벤트 payload에는 이전·새 범위와 `workId`만 포함하고 object key는 넣지 않는다.
