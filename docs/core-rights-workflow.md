# 핵심 권리 관리 흐름 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-07-29 |
| 구현 범위 | 작품 활성화 → 공개 파생본 탐지·정규화·검토 → 사건 전환·진행 |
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
```

## 핵심 업무 규칙

### 작품과 모니터링

- `active` 작품에만 탐지 결과를 기록할 수 있다.
- 최신 `available` 파일의 공개 WebP 파생본만 외부 공급자 입력으로 사용한다.
- `vault.file.available`과 `work.activated` 이벤트가 최초 공급자 탐지를 실행한다.
- 작품 상태는 `draft → active → archived` 흐름을 기본으로 한다.
- 보관 작품은 다시 활성화할 수 있지만 활성 작품을 초안으로 되돌릴 수 없다.
- 모든 조회와 변경은 `workspaceId` 범위에서 수행한다.

### 탐지 결과

- HTTP와 HTTPS URL만 허용한다.
- URL fragment와 `utm_*`, `fbclid`, `gclid` 등 추적 파라미터를 제거한다.
- 공급자·작품·정규화 URL 조합으로 반복 결과를 중복 제거한다.
- 반복 발견 시 기존 결과의 발견 횟수와 마지막 발견 시각을 갱신한다.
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
- 외부 연락과 발송을 바로 실행하지 않으며, `검토 → 연락 준비 → 발송 → 응답 대기` 순서를 강제한다.
- `resolved`와 `closed_no_action`은 현재 구현에서 종료 상태다.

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
| `PATCH` | `/v1/works/{workId}/status` | 작품 활성·보관 상태 변경 |
| `POST` | `/v1/detections` | 정규화된 공급자 결과 기록 |
| `GET` | `/v1/detections` | 작업공간 또는 작품별 탐지 결과 조회 |
| `PATCH` | `/v1/detections/{detectionId}/review` | 사용자 판정과 메모 기록 |
| `GET` | `/v1/monitoring/runs` | 모니터링 실행 이력 조회 |
| `GET` | `/v1/monitoring/runs/summary` | 상태·처리량·실행시간 요약 |
| `GET` | `/v1/monitoring/provider-calls` | 공급자 호출·청구 대조 상태 조회 |
| `PUT` | `/v1/monitoring/provider-calls/{callId}/billing` | Owner·Admin 청구 대조 |
| `PATCH` | `/v1/monitoring/allowlist/{entryId}` | 허용 규칙 수정 |
| `POST` | `/v1/monitoring/allowlist/{entryId}/reclassify` | 일치하는 pending 결과 소급 승인 |
| `POST` | `/v1/cases` | 의심 결과를 사건으로 전환 |
| `GET` | `/v1/cases` | 작업공간 사건 조회 |
| `PATCH` | `/v1/cases/{caseId}/status` | 사건 상태 변경과 타임라인 추가 |

`POST /v1/detections`는 현재 개발·통합 검증용 수집 경계다. 실제 배포에서는 인증된 워커만 호출하거나 동일한 `MonitoringService`를 영속 저장소와 직접 연결한다.

## 다음 연결 지점

1. 탐지 중복 기록 경쟁 상황의 원자적 upsert
2. 공급자 요청 ID·청구서 자동 가져오기와 비용·health 지표
3. 구조화된 라이선스 구매자 대조
4. 사건 캡처와 증거 manifest
5. 사용자 승인 기반 대응 문서 발송
