# 사건 공개 URL 캡처

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.6 |
| 기준일 | 2026-08-24 |
| 구현 상태 | 공개 snapshot·격리 screenshot, 승인 live-page screenshot·DOM·응답 헤더·PDF, 버전·승인 원장, 비밀 격리, 비공개 S3 보관, artifact별 무결성 재검증 다운로드·manifest·ZIP, 처리·정리 경보와 운영 대시보드 완료 |

## 1. 범위

사건의 대상 URL 또는 사용자가 지정한 URL을 비동기로 수집한다. 공개 수집은 `http_snapshot`, `browser_screenshot`, 승인된 로그인 뒤 화면은 별도 `authenticated_browser_screenshot` 유형을 사용한다. 실패도 코드·안전한 메시지·완료 시각이 있는 종결 기록으로 남기며 같은 URL 재수집은 기존 행을 수정하지 않고 다음 버전을 만든다.

- `http_snapshot`: 인증 정보 없이 받은 허용 HTTP 응답 바이트와 최종 URL·상태·형식·크기·SHA-256을 보존한다.
- `browser_screenshot`: 같은 SSRF 방어 수집기로 HTML·XHTML을 먼저 고정한 뒤, 그 바이트만 무외부통신 Chromium sandbox에 전달해 전체 페이지 범위의 PNG를 만든다. PNG의 크기·SHA-256·렌더러 ID·가로·세로를 보존한다.
- `authenticated_browser_screenshot`: Owner·Admin이 위험을 명시 승인한 URL을 네트워크·프로세스가 분리된 전용 live-capture 서비스가 사용자 제공 세션으로 방문한다. screenshot PNG, 직렬화 DOM, 민감 필드를 제거한 응답 헤더 JSON, 인쇄 PDF와 승인 origin·만료·사유·승인 주체·비밀 참조 SHA-256을 보존한다.

공개 `browser_screenshot`은 대상 URL을 직접 방문하지 않고 JavaScript·service worker·모든 network request를 차단한다. 로그인 뒤 live page는 이 안전 경계를 완화하지 않고 별도 서비스에만 위임한다. API와 Worker는 세션 쿠키·토큰 원문을 저장하지 않으며 전용 AWS Secrets Manager namespace의 참조만 15분 이하로 보관한다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant API
    participant DB as PostgreSQL + Outbox
    participant Worker
    participant Web as 공개 URL
    participant Browser as 무외부통신 Browser Sandbox
    participant Live as 격리 Live Capture Service
    participant S3 as 비공개 Capture Bucket

    User->>API: POST /v1/cases/{caseId}/captures + captureType
    API->>DB: requested 버전 + case.capture.requested 원자 저장
    Worker->>DB: Inbox 이벤트 claim
    Worker->>Worker: URL·DNS·공개 IP 검증
    Worker->>Web: IP 고정 GET, 무인증·무쿠키
    Web-->>Worker: 제한된 응답 또는 실패
    alt browser_screenshot + HTML/XHTML
        Worker->>Browser: 검증 완료 HTML 바이트만 전달
        Browser->>Browser: JS·service worker·network 차단 렌더링
        Browser-->>Worker: 제한 PNG + renderer·dimensions
    end
    alt authenticated_browser_screenshot
        User->>API: manage_audit + 위험 확인 + 만료·사유·secret reference
        Worker->>Worker: 승인·만료·secret prefix 재검증
        Worker->>Live: 승인 URL·origin + runtime 해석 session material
        Live-->>Worker: 버전 MIME JSON + PNG·DOM·headers·PDF
        Worker->>Worker: base64·PNG·UTF-8·PDF·헤더·크기 검증
        Worker->>Worker: final origin 동일성 검증, secret reference 폐기
    end
    alt 성공
        Worker->>Worker: artifact별 SHA-256 계산
        Worker->>S3: artifact별 SSE/KMS + checksum 저장
        Worker->>DB: captured + artifact 원장 + case.capture.completed 원자 저장
    else 예상된 수집 실패
        Worker->>DB: failed + case.capture.failed 원자 저장
    end
```

네트워크·HTTP·정책 실패는 재수집 가능한 업무 결과로 `failed`에 기록한다. S3·데이터베이스 같은 내부 인프라 실패는 Inbox/SQS 재시도 대상으로 남긴다. 완료된 이벤트가 다시 전달되면 외부 요청을 반복하지 않고 기존 종결 기록을 반환한다.

## 3. 상태와 불변성

```mermaid
stateDiagram-v2
    [*] --> requested
    requested --> captured
    requested --> failed
    captured --> [*]
    failed --> [*]
```

- `(workspace_id, case_id, source_url, version_number)`가 버전을 유일하게 만든다.
- `capture_type`은 요청 시 세 유형 중 하나로 고정되며 이후 변경할 수 없다.
- PostgreSQL advisory lock 안에서 다음 버전을 계산해 동시 재수집 요청도 충돌하지 않는다.
- trigger는 요청 메타데이터 변경, 종결 행의 재변경과 `requested` 이외의 전이를 거부한다.
- 성공 행은 최종 URL·2xx 상태·형식·양의 크기·SHA-256·내부 object key·수집 시각이 모두 필요하다.
- 성공한 browser screenshot은 `image/png`, 1~200자 renderer ID와 양의 width·height가 추가로 필요하고 HTTP snapshot에는 이 browser metadata를 기록할 수 없다.
- 실패 행은 성공 메타데이터를 가질 수 없고 실패 코드·메시지·완료 시각이 필요하다.
- API와 증거 manifest에는 내부 S3 object key를 노출하지 않는다.
- 로그인 캡처의 승인 주체·시각·사유·만료·소비 시각·secret reference hash는 고정하고, 참조 원문은 성공·실패 종결과 동시에 NULL로 전이한다.
- 새 로그인 캡처는 `screenshot`, `dom`, `response_headers`, `pdf` 네 artifact가 모두 있어야 커밋되며 주 screenshot 원장은 기존 캡처의 형식·크기·SHA-256·object key·시각과 정확히 일치해야 한다.
- `case_capture_artifacts`는 종류별 유일성·object key 유일성, 유형별 MIME, RLS와 UPDATE 권한 회수를 적용한다. 캡처 완료와 artifact 집합의 deferred trigger가 직접 SQL로 일부만 저장하는 것을 차단한다.

### 로그인 세션 승인 경계

1. 전용 endpoint는 `manage_audit` 권한과 `riskAcknowledged: true`를 요구한다.
2. 비밀 참조는 설정된 `aws-secrets-manager:.../capture-sessions/` prefix와 일치해야 하며 `env:`와 임의 secret 경로는 거부한다.
3. 승인은 서버 시각 기준 최대 15분이며 Worker가 처리 직전에 다시 만료를 확인한다.
4. runtime resolver가 세션 자료를 읽어 전용 서비스에 직접 전달하고 API·DB·Outbox에는 원문을 넣지 않는다.
5. 서비스 응답은 `application/vnd.artist-guild.live-capture+json`만 허용한다. screenshot PNG signature, DOM UTF-8, PDF `%PDF-`·`%%EOF`, artifact별 상한, renderer·dimensions·HTTP 상태를 검증하며 최종 origin이 승인 origin과 다르면 실패 처리한다.
6. 성공과 예상 실패 모두 승인을 1회 소비하고 DB에서 secret reference 원문을 지운다.
7. `authorization`, `cookie`, `set-cookie`, 인증 challenge 계열 응답 헤더는 저장 전에 제거하고 제거된 이름만 `redactedHeaderNames`에 기록한다. 나머지는 소문자 이름·정렬된 값의 canonical JSON으로 보존한다.

### Live Capture Service 응답 계약

전용 서비스는 다음 JSON을 `application/vnd.artist-guild.live-capture+json`으로 반환한다. base64 값은 줄바꿈 없는 RFC 4648 표준 형식이어야 한다.

```json
{
  "browserRenderer": "playwright-chromium-live-v1",
  "domBase64": "PCFkb2N0eXBlIGh0bWw+Li4u",
  "finalUrl": "https://protected.example.org/account",
  "httpStatus": 200,
  "pdfBase64": "JVBERi0xLjQKLi4uJUVPRgo=",
  "responseHeaders": {
    "content-type": ["text/html; charset=utf-8"],
    "set-cookie": ["gateway가 값은 저장하지 않음"]
  },
  "screenshotBase64": "iVBORw0KGgoAAA...",
  "screenshotHeight": 2400,
  "screenshotWidth": 1440
}
```

해독 뒤 상한은 screenshot 16 MiB, DOM 8 MiB, PDF 32 MiB, canonical 응답 헤더 256 KiB다. 전체 HTTP 응답에도 별도 상한을 적용한다. 네 artifact 중 하나라도 없거나 형식·origin·상한이 맞지 않으면 캡처 전체를 `failed`로 종결하고 일부 artifact를 원장에 연결하지 않는다.

## 4. SSRF와 응답 제한

Worker는 URL을 그대로 범용 HTTP client에 넘기지 않는다.

1. HTTP·HTTPS와 기본 포트만 허용하고 URL 내 사용자명·비밀번호를 거부한다.
2. localhost·단일 label·예약 suffix를 거부한다.
3. DNS의 모든 A·AAAA 결과가 공개 주소인지 확인한다.
4. loopback, 사설망, link-local, CGNAT, 문서·벤치마크·multicast·예약 주소와 IPv4-mapped IPv6를 차단한다.
5. 검증한 첫 IP에 직접 연결하고 원래 hostname을 Host·TLS SNI로 사용해 DNS rebinding 구간을 닫는다.
6. 매 리디렉션마다 URL과 DNS를 다시 검증하며 기본 5회로 제한한다.
7. 쿠키·Authorization을 보내지 않고 `Accept-Encoding: identity`, 전용 User-Agent와 `Connection: close`를 사용한다.
8. 기본 10초·10 MiB 상한을 적용하고 선언 크기와 실제 스트림 크기를 모두 검사한다.
9. HTML·XHTML·text·PDF·JPEG·PNG·WebP만 허용하며 snapshot 모드에서는 응답을 실행하지 않는다.

browser screenshot에서도 외부 URL 수집은 이 단계가 전부다. 검증된 HTML만 별도 sandbox에 복사하고 sandbox 자체는 Docker internal network에만 연결한다. Chromium context는 JavaScript 비활성화, service worker 차단, 모든 route abort를 적용하고 입력·출력·viewport·페이지 높이·시간·동시 실행 수를 제한한다. container는 `pwuser`, read-only root filesystem, 전체 capability 제거, no-new-privileges와 Playwright 1.61.1 공식 seccomp profile을 사용한다. HTML 내부의 subresource는 가져오지 않으므로 페이지가 참조한 사설 주소나 추적 resource가 추가로 호출되지 않는다.

## 5. API

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `POST` | `/v1/cases/{caseId}/captures` | `write` | 선택적 `sourceUrl`, `captureType`의 새 캡처 버전을 `202`로 요청 |
| `POST` | `/v1/cases/{caseId}/live-captures` | `manage_audit` | 위험 확인·승인 사유·15분 이하 만료·전용 session secret reference로 로그인 캡처를 `202` 요청 |
| `GET` | `/v1/cases/{caseId}/captures` | `read` | 요청 시각, URL, 버전·ID 역순으로 모든 성공·실패·대기 기록 조회 |
| `POST` | `/v1/case-captures/{captureId}/download` | `write` | 원본 무결성을 다시 확인하고 기본 5분 다운로드 대상 발급 |
| `GET` | `/v1/case-captures/{captureId}/content` | `read` + token | 개발 저장소의 승인 원본 스트리밍; S3는 서명 URL 사용 |
| `POST` | `/v1/case-captures/{captureId}/artifacts/{kind}/download` | `write` | artifact 전체 무결성 재검증 뒤 기본 5분 다운로드 대상 발급 |
| `GET` | `/v1/case-captures/{captureId}/artifacts/{kind}/content` | `read` + token | 개발 저장소의 artifact 스트리밍; S3는 서명 URL 사용 |
| `GET` | `/v1/operations/captures/status` | `manage_audit` | 대기 건수·최장 지연과 최근 24시간 성공·실패, 최신 고아 정리 결과와 안정적 경보 원인 조회 |

`sourceUrl`을 생략하면 사건의 `subjectUrl`을 사용한다. `captureType`을 생략하면 `http_snapshot`이다. fragment는 서버 요청에 의미가 없어 제거하지만 query는 증거 대상의 일부로 보존한다. browser screenshot을 요청했지만 Worker에 sandbox가 구성되지 않았으면 `browser_capture_unavailable` 실패 버전으로 종결한다.

## 6. 저장과 설정

| 환경 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `CASE_CAPTURE_BUCKET` | 없음 | Worker 캡처 처리를 활성화하는 비공개 S3 bucket |
| `CASE_CAPTURE_KMS_KEY_ID` | S3 AES-256 | 선택적 KMS key |
| `CASE_CAPTURE_EXPECTED_BUCKET_OWNER` | 없음 | 교차 계정 bucket 오지정 방지 |
| `CASE_CAPTURE_S3_ENDPOINT` | AWS 기본 | 로컬 S3 호환 endpoint |
| `CASE_CAPTURE_S3_FORCE_PATH_STYLE` | `false` | 로컬 endpoint path-style |
| `CASE_CAPTURE_MAX_BYTES` | `10485760` | 응답 최대 바이트 |
| `CASE_CAPTURE_MAX_REDIRECTS` | `5` | 리디렉션 최대 횟수 |
| `CASE_CAPTURE_TIMEOUT_MS` | `10000` | 요청별 timeout |
| `CASE_CAPTURE_DOWNLOAD_TTL_MS` | `300000` | 원본 다운로드 승인 TTL, 최대 15분 |
| `CASE_CAPTURE_ORPHAN_CLEANUP_ENABLED` | `true` | bucket·DB가 있을 때 Worker의 고아 객체 정리 활성화 |
| `CASE_CAPTURE_ORPHAN_GRACE_MS` | `86400000` | DB 커밋 전 S3 저장 경쟁 조건을 보호하는 객체 나이, 최소 1시간 |
| `CASE_CAPTURE_ORPHAN_CLEANUP_INTERVAL_MS` | `86400000` | 정리 실행 주기 |
| `CASE_CAPTURE_ORPHAN_CLEANUP_BATCH_SIZE` | `1000` | S3 목록 페이지당 최대 후보 수, 상한 1,000 |
| `CASE_CAPTURE_WARNING_DELAY_MS` | `300000` | 최장 대기 캡처의 경고 임계값 |
| `CASE_CAPTURE_CRITICAL_DELAY_MS` | `900000` | 최장 대기 캡처의 위험 임계값 |
| `CASE_CAPTURE_RECENT_WINDOW_MS` | `86400000` | 운영 API 성공·실패 집계 기간 |
| `BROWSER_SANDBOX_SERVICE_URL` | 없음 | 인증 gateway의 `/v1/render`; 없으면 browser screenshot 비활성화 |
| `BROWSER_SANDBOX_AUTH_TOKEN` | 없음 | Worker↔gateway bearer token; 운영에서 필수 |
| `BROWSER_SANDBOX_SERVICE_TIMEOUT_MS` | `45000` | Worker의 sandbox 호출 timeout |
| `BROWSER_SANDBOX_MAX_INPUT_BYTES` | `2097152` | sandbox HTML 입력 상한 |
| `BROWSER_SANDBOX_MAX_OUTPUT_BYTES` | `16777216` | PNG 출력과 Worker 응답 상한 |
| `BROWSER_SANDBOX_MAX_CONCURRENCY` | `1` | renderer 동시 실행 상한 |
| `BROWSER_SANDBOX_MAX_PAGE_HEIGHT` | `10000` | PNG 최대 CSS pixel 높이 |
| `BROWSER_SANDBOX_RENDER_TIMEOUT_MS` | `20000` | Chromium 렌더·screenshot timeout |
| `BROWSER_SANDBOX_VIEWPORT_WIDTH` | `1440` | PNG CSS pixel 너비 |
| `BROWSER_SANDBOX_VIEWPORT_HEIGHT` | `900` | 최소 캡처 높이 |
| `LIVE_PAGE_CAPTURE_SERVICE_URL` | 없음 | 격리 live-capture HTTPS endpoint; 없으면 로그인 캡처 비활성화 |
| `LIVE_PAGE_CAPTURE_SERVICE_AUTH_TOKEN` | 없음 | Worker와 전용 서비스 사이 bearer token |
| `LIVE_PAGE_CAPTURE_SESSION_SECRET_PREFIX` | 없음 | 허용할 전용 AWS Secrets Manager namespace prefix |
| `LIVE_PAGE_CAPTURE_MAX_APPROVAL_TTL_MS` | `900000` | 승인 유효기간 상한 |
| `LIVE_PAGE_CAPTURE_SERVICE_TIMEOUT_MS` | `60000` | 전용 서비스 호출 timeout |
| `LIVE_PAGE_CAPTURE_MAX_OUTPUT_BYTES` | `83886080` | base64 artifact bundle 전체 응답 상한 |

S3 key에는 작업공간·사건·캡처 ID, artifact 종류와 SHA-256을 포함하고 전체 객체 checksum, capture/artifact type metadata를 전송한다. bucket은 공개 접근을 차단하고 수명주기·삭제 정책을 별도로 적용해야 한다. 다운로드 발급 직전에 S3 전체 바이트의 Content-Type·크기·SHA-256을 artifact 원장과 다시 대조한다. 성공한 발급은 요청 주체 원문 대신 SHA-256, 만료 시각과 종류를 `case.capture.artifact.downloaded` Outbox 감사 이벤트로 기록한다. 응답은 `private, no-store`, `nosniff`, attachment 경계를 사용한다. 작업공간 삭제 inventory는 모든 artifact object key를 포함한다.

Worker의 고아 정리는 `case-captures/` prefix를 S3 continuation token으로 한 페이지씩 순회한다. 정확한 key 형식과 작업공간을 해석할 수 있고 유예 시각보다 오래된 객체만 PostgreSQL의 주 원본·artifact 원장과 RLS 범위에서 대조한다. 참조가 없는 객체만 모든 S3 version과 delete marker를 제거하며, 최근 객체와 형식이 다른 key는 보수적으로 건너뛴다. 각 실행의 cutoff·cursor·분류 건수·성공/실패는 `case_capture_cleanup_runs`에 추가 전용으로 저장해 다음 실행이 중단 지점부터 재개한다.

운영 상태는 최신 정리 실행이 실패한 동안 `critical`을 유지하고 다음 성공 실행에서 해소한다. 응답의 `alerts.reasons`는 `case_capture_cleanup_failed`, `case_capture_processing_critical`, `case_capture_processing_delayed`, `case_capture_recent_failures` 중 해당 원인을 반환한다. 오류 원문과 객체 key는 노출하지 않는다. 웹 운영 작업대는 이 상태와 대기·최근 성공/실패·최고 지연·최신 정리 결과를 같은 경보 색상과 한국어 설명으로 표시한다.

로컬 격리 실행은 bearer token을 설정한 뒤 `docker compose --profile browser-sandbox up -d --build browser-sandbox browser-sandbox-gateway`를 사용한다. Worker는 host의 `http://127.0.0.1:4300/v1/render` 또는 배포 환경의 인증 gateway 주소를 사용한다. renderer container에는 외부 경로를 부여하지 않고 gateway만 ingress network와 renderer internal network를 연결한다.

## 7. 증거 패키지 연결

새 증거 패키지는 생성 시점의 모든 캡처 버전과 artifact 종류·MIME·크기·SHA-256·수집 시각을 `captures` 배열에 포함한다. 로그인 캡처는 승인 주체·시각·사유·만료·소비 시각과 비밀 참조 hash를 JSON·CSV·PDF에 함께 고정한다. 확장 ZIP은 현재 원장과 객체 전체 무결성을 다시 확인한 뒤 `originals/case-captures`에 screenshot·DOM·응답 헤더·PDF 원본을 포함한다. 세션 자료, 비밀 참조 원문과 object key는 manifest에 넣지 않는다.

## 8. 운영 완료 기준

- 최신 정리 실패가 API와 운영 작업대에서 위험 상태로 보인다.
- 처리 지연과 최근 실패가 서로 다른 안정적 원인 코드로 구분된다.
- 다음 성공 정리 실행이 이전 실패 경보를 해소한다.
- 운영 응답에는 내부 객체 key나 저장된 안전 오류 메시지도 포함하지 않는다.
