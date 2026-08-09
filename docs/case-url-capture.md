# 사건 공개 URL 캡처

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.1 |
| 기준일 | 2026-08-09 |
| 구현 상태 | HTTP snapshot·격리 browser screenshot, 버전 원장, SSRF 방어, 비공개 S3 보관, manifest 연결 완료 |

## 1. 범위

사건의 대상 URL 또는 사용자가 지정한 공개 URL을 비동기로 수집한다. 요청은 `http_snapshot`과 `browser_screenshot` 두 유형을 지원하며, 실패도 코드·안전한 메시지·완료 시각이 있는 종결 기록으로 남긴다. 같은 URL을 다시 수집하면 유형과 관계없이 기존 행을 수정하지 않고 다음 버전을 만든다.

- `http_snapshot`: 인증 정보 없이 받은 허용 HTTP 응답 바이트와 최종 URL·상태·형식·크기·SHA-256을 보존한다.
- `browser_screenshot`: 같은 SSRF 방어 수집기로 HTML·XHTML을 먼저 고정한 뒤, 그 바이트만 무외부통신 Chromium sandbox에 전달해 전체 페이지 범위의 PNG를 만든다. PNG의 크기·SHA-256·렌더러 ID·가로·세로를 보존한다.

브라우저는 대상 URL을 직접 방문하지 않으며 JavaScript, service worker, 모든 network request를 차단한다. 따라서 로그인 뒤 화면, JavaScript 실행 결과, 외부 CSS·font·image가 적용된 live page 재현과 응답 헤더 보존은 현재 범위가 아니다. 이 제한은 재현성보다 네트워크 격리와 사건 증거 수집의 안전성을 우선한 설계다.

## 2. 처리 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant API
    participant DB as PostgreSQL + Outbox
    participant Worker
    participant Web as 공개 URL
    participant Browser as 무외부통신 Browser Sandbox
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
    alt 성공
        Worker->>Worker: 저장 대상 바이트 SHA-256 계산
        Worker->>S3: SSE/KMS + checksum으로 저장
        Worker->>DB: captured + case.capture.completed 원자 저장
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
- `capture_type`은 요청 시 `http_snapshot` 또는 `browser_screenshot`으로 고정되며 이후 변경할 수 없다.
- PostgreSQL advisory lock 안에서 다음 버전을 계산해 동시 재수집 요청도 충돌하지 않는다.
- trigger는 요청 메타데이터 변경, 종결 행의 재변경과 `requested` 이외의 전이를 거부한다.
- 성공 행은 최종 URL·2xx 상태·형식·양의 크기·SHA-256·내부 object key·수집 시각이 모두 필요하다.
- 성공한 browser screenshot은 `image/png`, 1~200자 renderer ID와 양의 width·height가 추가로 필요하고 HTTP snapshot에는 이 browser metadata를 기록할 수 없다.
- 실패 행은 성공 메타데이터를 가질 수 없고 실패 코드·메시지·완료 시각이 필요하다.
- API와 증거 manifest에는 내부 S3 object key를 노출하지 않는다.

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
| `GET` | `/v1/cases/{caseId}/captures` | `read` | 요청 시각, URL, 버전·ID 역순으로 모든 성공·실패·대기 기록 조회 |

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

S3 key에는 작업공간·사건·캡처 ID와 SHA-256을 포함하고 전체 객체 checksum과 capture type metadata를 전송한다. bucket은 공개 접근을 차단하고 수명주기·삭제 정책을 별도로 적용해야 한다. 데이터베이스 커밋 전 S3 저장에는 실패 시 참조되지 않는 객체가 남을 수 있으므로 향후 고아 객체 정리 작업이 필요하다.

로컬 격리 실행은 bearer token을 설정한 뒤 `docker compose --profile browser-sandbox up -d --build browser-sandbox browser-sandbox-gateway`를 사용한다. Worker는 host의 `http://127.0.0.1:4300/v1/render` 또는 배포 환경의 인증 gateway 주소를 사용한다. renderer container에는 외부 경로를 부여하지 않고 gateway만 ingress network와 renderer internal network를 연결한다.

## 7. 증거 패키지 연결

새 증거 패키지는 생성 시점의 모든 캡처 버전을 `captures` 배열에 포함한다. 성공 기록은 capture type·SHA-256·응답 메타데이터를 포함하며 browser screenshot에는 renderer와 dimensions가 추가된다. 실패 기록은 실패 코드와 시각을 함께 보존한다. 원본 응답·PNG 바이트와 object key는 기본 JSON·CSV·PDF 패키지에 넣지 않는다.

## 8. 다음 구현

1. 캡처 원본의 승인된 단기 다운로드와 보존·삭제 작업
2. S3 고아 객체 대조·정리와 처리 지연 운영 지표
3. 별도 위험 승인을 거친 live-page capture, DOM·응답 헤더·PDF 보존
4. 로그인 뒤 화면과 사용자 제공 세션을 위한 분리된 고위험 수집 경계
