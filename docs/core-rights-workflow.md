# 핵심 권리 관리 흐름 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-20 |
| 구현 범위 | 작품 활성화 → 공개 파생본 탐지·정규화·검토 → 사건 전환·진행 → 불변 증거 패키지 |
| 저장 방식 | PostgreSQL 또는 개발용 인메모리 저장소 |

## 구현 목적

제품의 핵심 업무 규칙은 독립된 도메인 계층에 있고, Google Cloud Vision Web Detection을 첫 `DetectionProvider` adapter로 연결했다. 공급자 응답과 API 입력은 공통 계약으로 변환되며, 도메인은 Fastify나 특정 데이터베이스에 의존하지 않는다. 공급자에는 원본 대신 최신 공개 WebP 파생본만 전달한다.

## 처리 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant API as API
    participant Work as Work Service
    participant Monitor as Monitoring Service
    participant Case as Case Service
    participant Capture as Capture Worker
    participant Evidence as Evidence Service
    participant Repo as Repository Ports

    User->>API: 작품 활성화
    API->>Work: Draft → Active
    Work->>Repo: 작품 상태 저장
    API->>Monitor: 공급자 탐지 결과 기록
    Monitor->>Monitor: URL 정규화·중복 키 생성
    Monitor->>Repo: 신규 생성 또는 반복 발견 갱신
    User->>API: 탐지 결과 판정
    API->>Monitor: 무단 사용 의심
    Monitor->>Repo: 판정·메모·시각 저장
    User->>API: 사건 생성
    API->>Case: 판정과 작품 연결 검증
    Case->>Repo: 사건과 최초 타임라인 저장
    User->>API: 사건 상태 변경
    Case->>Repo: 허용 전이와 타임라인 추가
    User->>API: 공개 URL 캡처 요청
    Capture->>Capture: 공개 IP 고정·응답 제한 수집
    opt browser_screenshot
        Capture->>Capture: 선취 HTML을 무외부통신 Chromium PNG로 렌더링
    end
    Capture->>Repo: 성공·실패 종결 버전과 Outbox 저장
    User->>API: 사용자 증거 파일 제출
    API->>Repo: 첨부 버전·격리 상태 저장
    Capture->>Capture: 악성·형식 검사와 불변 복사
    Capture->>Repo: available 또는 rejected 종결
    User->>API: 검증 첨부 원본 다운로드 승인 요청
    API->>Repo: available 메타데이터 조회
    API->>Capture: 전체 객체 무결성 재검증·단기 GET 승인
    User->>API: 대응 초안 작성·편집·승인
    Case->>Repo: 불변 리비전과 승인 이력 저장
    User->>API: 증거 패키지 생성
    Evidence->>Repo: manifest·서명·Outbox 원자 저장
    User->>API: JSON·CSV·PDF 다운로드
    Evidence->>Evidence: 무결성 재검증
    Evidence->>Repo: 다운로드 감사 이벤트
```

## 핵심 업무 규칙

### 작품과 모니터링

- 작품 생성 시 인증 주체와 서버 등록 시각을 변경 불가 출처로 고정하고 사용자 창작일·최초 공개일·공개 URL을 리비전 1에 저장한다.
- 제목·설명·창작/공개 메타데이터 변경은 기존 값을 덮어쓰지 않고 변경 주체·서버 시각을 가진 다음 리비전으로 추가한다.
- `active` 작품에만 탐지 결과를 기록할 수 있다.
- 최신 `available` 파일의 공개 WebP 파생본만 외부 공급자 입력으로 사용한다.
- `vault.file.available`과 `work.activated` 이벤트가 최초 공급자 탐지를 실행한다.
- 작품 상태는 `draft → active → archived` 흐름을 기본으로 한다.
- 보관 작품은 다시 활성화할 수 있지만 활성 작품을 초안으로 되돌릴 수 없다.
- PostgreSQL trigger도 같은 전이만 허용해 직접 SQL로 상태를 역전할 수 없다.
- 모든 조회와 변경은 `workspaceId` 범위에서 수행한다.

### 탐지 결과

- HTTP와 HTTPS URL만 허용한다.
- URL fragment와 `utm_*`, `fbclid`, `gclid` 등 추적 파라미터를 제거한다.
- 공급자·작품·정규화 URL 조합으로 반복 결과를 중복 제거한다.
- 반복 발견 시 기존 결과의 발견 횟수와 마지막 발견 시각을 갱신한다.
- PostgreSQL은 같은 dedupe key를 advisory transaction lock과 행 잠금으로 직렬화한다. 동시 최초 기록도 한 행으로 수렴하며 같은 트랜잭션에 `detection.created` 1건과 이후 `detection.seen` 이벤트를 저장한다.
- 더 강한 일치 유형이 들어오면 `similar → partial → exact` 순으로 갱신한다.
- 공급자 점수는 저장하지만 서로 다른 공급자의 점수를 합치거나 침해 확률로 표현하지 않는다.
- 사용자 판정은 `정상 사용`, `확인 필요`, `무단 사용 의심`, `제외`로 구분한다.

### 허용 목록

- 작업공간 전체 또는 특정 작품에 exact·명시적 하위 도메인 규칙을 적용한다.
- 새 탐지 결과는 일치하는 규칙이 있으면 `pending`에서 `authorized`로 자동 전환한다.
- 규칙의 도메인·하위 도메인 여부·작품 범위·메모를 수정할 수 있다.
- 명시적 소급 판정은 규칙에 일치하는 `pending` 결과만 승인하며 사람의 기존 판정을 덮어쓰지 않는다.
- 규칙 축소·삭제는 이전에 승인된 결과를 자동으로 되돌리지 않는다.

### 사건

- `무단 사용 의심`으로 판정한 탐지 결과만 사건으로 전환할 수 있다.
- 하나의 탐지 결과는 같은 작업공간에서 하나의 사건으로만 전환된다.
- 사건 생성과 상태 변경은 덮어쓰지 않고 타임라인에 추가한다.
- PostgreSQL은 허용 전이 쌍과 이벤트 shape를 CHECK하고, 커밋 시 현재 사건 상태·시각과 연속 타임라인이 일치하는지 검증해 직접 SQL 우회를 차단한다.
- 상대방·플랫폼 이름·이메일·연락 URL을 구조화해 기록하고 상세 변경도 타임라인에 추가한다.
- 외부 연락과 발송을 바로 실행하지 않으며, `검토 → 연락 준비 → 발송 → 응답 대기` 순서를 강제한다.
- `resolved`와 `closed_no_action`만 종료 사유·결과를 확정할 수 있고, 확정 기록은 애플리케이션과 PostgreSQL trigger 양쪽에서 변경을 차단한다.

### 증거 패키지

- 사건의 작품·공개 파일 메타데이터·탐지·URL 캡처·검증된 사용자 첨부·전체 타임라인·관련 라이선스를 한 시점의 manifest로 고정한다.
- 내부 object key와 원본 파일 바이트는 기본 패키지에서 제외한다.
- 사용자가 확장 ZIP을 선택하면 manifest에 고정된 불변 Vault source와 검증 완료 사건 첨부를 현재 원장·객체 SHA-256과 다시 대조해 포함한다.
- canonical JSON의 SHA-256과 Ed25519 또는 레거시 HMAC-SHA-256을 저장하고 모든 조회·다운로드 전에 재검증한다. Ed25519 공개 JWK와 stateless 검증 API로 제3자 독립 검증을 지원한다.
- 기존 패키지는 수정하지 않으며 이후 상태는 새 패키지로 생성한다.
- JSON·CSV·한글 폰트가 임베딩된 A4 PDF를 제공하고 다운로드 요청을 Outbox 이벤트로 기록한다.

### 공개 URL 캡처

- 사건 대상 URL 또는 지정 URL을 비동기로 수집하고 같은 URL의 재수집은 새 버전으로 추가한다.
- HTTP·HTTPS 기본 포트만 허용하며 DNS 결과와 모든 리디렉션을 공개 IP 정책으로 다시 검증한다.
- `http_snapshot`은 응답을 실행하지 않고 허용 형식·10초·10 MiB 기본 상한 안의 원본 바이트와 SHA-256을 비공개 저장한다.
- `browser_screenshot`은 같은 SSRF 방어로 선취한 HTML·XHTML만 JavaScript·service worker·모든 network route가 차단된 별도 Chromium container에 전달하고 제한된 전체 페이지 PNG를 저장한다.
- browser screenshot은 PNG renderer ID·width·height를 유형과 함께 불변 원장과 증거 패키지에 기록한다.
- 예상된 네트워크·HTTP·정책 실패도 `failed` 종결 기록으로 보존한다.
- 공개 browser sandbox의 무외부통신 보장은 유지하고, 로그인 뒤 화면은 Owner·Admin의 15분 이하 승인과 전용 AWS secret namespace를 거쳐 별도 live-capture 서비스에 위임한다.
- 로그인 세션 원문은 저장하지 않고 종결 시 secret reference도 제거하며 승인 원장과 참조 SHA-256만 증거 패키지에 남긴다.

### 사용자 제출 증거

- PDF·JPEG·PNG·WebP를 사건별 새 버전으로 제출하고 기본 25 MiB를 넘는 파일은 거부한다.
- 저장된 실제 바이트의 크기·Content-Type·SHA-256·magic bytes를 검사하고 ClamAV와 제한 형식 검사를 순차 수행한다.
- 검증 완료 바이트만 SHA-256 기반 불변 key로 승격하며 내부 key는 공개 응답과 manifest에서 제거한다.
- `available` 첨부만 새 증거 패키지에 `user_submitted` origin으로 포함한다.
- 읽기 권한 사용자의 원본 요청도 전체 객체 SHA-256·크기·Content-Type을 다시 확인한 뒤 기본 5분, 최대 15분의 승인 URL로만 제공한다.

### 대응 문서와 승인

- 삭제 요청·출처 표시 요청·라이선스 제안 초안을 사건에 연결한다.
- 편집은 이전 내용을 덮어쓰지 않고 다음 번호의 리비전을 추가한다.
- 승인은 승인 주체·시각과 정확한 현재 리비전을 고정한다.
- 승인된 문서를 다시 편집하면 승인을 제거하고 새 리비전의 재승인을 요구한다.
- 새 발송은 `contact_prepared` 사건의 현재 승인 리비전만 허용하고 정확한 승인 스냅샷과 멱등 키를 고정한다.
- 공급자 message ID·제출·전달·반송·실패 결과와 외부 수신 응답을 별도 원장에 기록한다. 수신 webhook은 제한 RFC822/MIME parser로 원본·payload SHA-256과 첨부 연결을 고정하고 첨부를 기존 격리 검사에 넣는다. 기본 공급자는 비활성화되어 실제 운영 어댑터 주입 전에는 외부 호출하지 않는다.

## 사건 상태 전이

```mermaid
stateDiagram-v2
    [*] --> new
    new --> reviewing
    new --> closed_no_action
    reviewing --> contact_prepared
    reviewing --> resolved
    reviewing --> closed_no_action
    contact_prepared --> reviewing
    contact_prepared --> sent
    contact_prepared --> closed_no_action
    sent --> waiting
    sent --> resolved
    waiting --> contact_prepared
    waiting --> resolved
    resolved --> [*]
    closed_no_action --> [*]
```

## API

| 메서드 | 경로 | 역할 |
| --- | --- | --- |
| `GET` | `/v1/works/{workId}` | 작품 현재 출처와 전체 메타데이터 리비전 조회 |
| `PATCH` | `/v1/works/{workId}` | 작품 메타데이터의 다음 리비전 추가 |
| `PATCH` | `/v1/works/{workId}/status` | 작품 활성·보관 상태 변경 |
| `POST` | `/v1/detections` | 정규화된 공급자 결과 기록 |
| `GET` | `/v1/detections` | 작업공간 또는 작품별 탐지 결과 조회 |
| `GET` | `/v1/detections/{detectionId}` | 단일 탐지·판정 상세 조회 |
| `PATCH` | `/v1/detections/{detectionId}/review` | 사용자 판정과 메모 기록 |
| `GET` | `/v1/monitoring/runs` | 모니터링 실행 이력 조회 |
| `GET` | `/v1/monitoring/runs/summary` | 상태·처리량·실행시간 요약 |
| `GET` | `/v1/monitoring/provider-calls` | 공급자 호출·청구 대조 상태 조회 |
| `PUT` | `/v1/monitoring/provider-calls/{callId}/billing` | Owner·Admin 청구 대조 |
| `GET` | `/v1/monitoring/provider-calls/{callId}/billing` | 청구 대조·정정 리비전 조회 |
| `POST` | `/v1/monitoring/provider-calls/{callId}/billing/corrections` | 멱등 정정 리비전 추가 |
| `PATCH` | `/v1/monitoring/allowlist/{entryId}` | 허용 규칙 수정 |
| `POST` | `/v1/monitoring/allowlist/{entryId}/reclassify` | 일치하는 pending 결과 소급 승인 |
| `POST` | `/v1/cases` | 의심 결과를 사건으로 전환 |
| `GET` | `/v1/cases` | 작업공간 사건 조회 |
| `GET` | `/v1/cases/{caseId}` | 단일 사건과 전체 타임라인 상세 조회 |
| `PATCH` | `/v1/cases/{caseId}/details` | 상대방 연락처와 종료 사유·결과 기록 |
| `PATCH` | `/v1/cases/{caseId}/status` | 사건 상태 변경과 타임라인 추가 |
| `GET`, `POST` | `/v1/cases/{caseId}/captures` | URL 캡처 버전 조회·비동기 요청 |
| `POST` | `/v1/cases/{caseId}/live-captures` | 관리자 승인 로그인 live-page 캡처 요청 |
| `POST`, `GET` | `/v1/case-captures/{captureId}/artifacts/{kind}/{download|content}` | screenshot·DOM·응답 헤더·PDF 재검증 단기 다운로드 |
| `GET`, `POST` | `/v1/cases/{caseId}/evidence-attachments` | 사용자 증거 버전 조회·업로드 생성 |
| `POST` | `/v1/case-evidence/uploads/{attachmentId}/complete` | 실바이트 검증과 격리 전이 |
| `POST` | `/v1/case-evidence/attachments/{attachmentId}/download` | available 원본 무결성 재검증과 단기 다운로드 승인 |
| `GET` | `/v1/case-evidence/attachments/{attachmentId}/content` | 개발 모드 만료 토큰 원본 스트리밍 |
| `GET`, `POST` | `/v1/cases/{caseId}/responses` | 대응 문서 목록·초안 생성 |
| `GET`, `PATCH` | `/v1/case-responses/{responseId}` | 대응 문서 조회·새 리비전 추가 |
| `POST` | `/v1/case-responses/{responseId}/approve` | 현재 리비전 명시 승인 |
| `GET`, `POST` | `/v1/case-responses/{responseId}/deliveries` | 승인 리비전 발송 원장 조회·멱등 실행 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}` | 발송 승인 스냅샷·결과 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/status` | 공급자 이벤트 결과 멱등 기록 |
| `GET`, `POST` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | 외부 수신 응답 조회·기록 |
| `POST` | `/v1/webhooks/case-response-inbound/{provider}` | 공급자 수신 원본 증명·첨부 격리 |
| `GET`, `POST` | `/v1/cases/{caseId}/evidence-packages` | 사건별 증거 패키지 목록·생성 |
| `GET` | `/v1/evidence-packages/{packageId}` | 서명 manifest 상세와 무결성 검증 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.{json,csv}` | 데이터 manifest 다운로드 |
| `GET` | `/v1/evidence-packages/{packageId}/document.pdf` | 사람이 읽는 A4 증거 문서 다운로드 |
| `GET` | `/v1/evidence-packages/{packageId}/archive.zip` | 봉인 manifest와 재검증 원본을 포함한 ZIP 다운로드 |
| `GET` | `/v1/evidence-manifest-verification-keys/{keyId}` | 공개 Ed25519 검증 JWK 조회 |
| `POST` | `/v1/evidence-manifests/verify` | 전달된 manifest·서명의 공개 stateless 검증 |

`POST /v1/detections`는 현재 개발·통합 검증용 수집 경계다. 실제 배포에서는 인증된 워커만 호출하거나 동일한 `MonitoringService`를 영속 저장소와 직접 연결한다.

## 다음 연결 지점

1. 실제 DocuSign sandbox 계정의 Connect·OAuth·메일/서명 UX·완료 인증서 계약 테스트와 관할별 법적 검토
2. 작업공간 이메일 초대의 실제 전달 공급자 adapter와 재시도 원장
3. 관리형 키 배포를 위한 KMS 비대칭 signer adapter

작품 생성 출처와 메타데이터 이력은 [작품 창작 출처와 메타데이터 리비전](./work-provenance.md)을 따른다.
