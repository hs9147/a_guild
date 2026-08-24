# Artist Guild 시스템 아키텍처

> 작품 원본·창작 이력·무단 사용 탐지·사건 대응·라이선스 관리를 위한 MVP 기술 설계

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.5 |
| 작성일 | 2026-08-11 |
| 문서 상태 | MVP 기준안 + Vault·Licensing·Evidence·HTTP Capture 구현 반영 |
| 관련 기획 | [Artist Guild 제품 기획안](./artist-guild-product-plan.md) |
| 기본 배포 지역 | 대한민국 또는 한국 사용자에게 적합한 단일 리전 |
| 초기 구조 | 모듈형 모놀리스 + 비동기 워커 |

관련 제안: [Artist Guild 솔루션 제안서](./solution-proposal.md)

구현 현황: [Artist Guild 구현 현황](./implementation-skeleton.md)

데이터 모델: [Artist Guild 데이터베이스 스키마](./database-schema.md)

Vault publication: [불변 원본·공개 파생본](./vault-publication.md)

---

## 1. 설계 요약

MVP는 독립 마이크로서비스 묶음이 아니라 **모듈형 모놀리스와 비동기 작업자**로 구축한다.

이 구조를 선택하는 이유는 다음과 같다.

- 작품, 버전, 탐지, 사건, 라이선스 사이에 강한 트랜잭션 일관성이 필요하다.
- 초기 팀이 기능 개발과 운영을 동시에 감당해야 한다.
- 사용자 수와 처리량이 검증되기 전에는 분산 시스템의 운영 비용이 더 크다.
- 이미지 탐지, 문서 생성, 악성 파일 검사처럼 오래 걸리는 작업만 비동기로 분리하면 된다.
- 모듈 경계를 지키면 성장 후 필요한 영역만 독립 서비스로 추출할 수 있다.

### 1.1 핵심 구조

- 웹 애플리케이션과 REST API
- 업무 규칙을 담은 모듈형 애플리케이션
- PostgreSQL 기반 업무 데이터와 트랜잭션 Outbox
- 원본·공개본·증거 자료를 분리한 객체 저장소
- 작업 큐와 비동기 워커
- 교체 가능한 외부 이미지 탐지 공급자 어댑터
- 중앙 감사 로그, 메트릭, 로그와 트레이싱

### 1.2 가장 중요한 설계 원칙

1. 원본 파일은 애플리케이션 서버를 통과하지 않고 객체 저장소로 직접 업로드한다.
2. 원본과 공개용 파생 이미지를 물리적 또는 논리적으로 분리한다.
3. 외부 탐지 공급자에는 가능한 한 원본이 아닌 공개용 파생본을 전달한다.
4. 신고·삭제 요청 등 외부 행위는 반드시 사용자 승인 후 실행한다.
5. 모든 비동기 작업은 중복 실행돼도 안전한 멱등성을 갖는다.
6. 자체 기록을 공식 저작권 등록 또는 법적 소유권 증명으로 표현하지 않는다.
7. 외부 API가 종료돼도 핵심 작품·사건·라이선스 데이터는 유지된다.

---

## 2. 아키텍처 목표

### 2.1 기능 목표

- 사용자와 팀 작업공간을 안전하게 분리한다.
- 원본 파일과 버전의 무결성 정보를 기록한다.
- 작품별 웹 이미지 탐지 작업을 예약하고 결과를 정규화한다.
- 탐지 결과를 사건으로 전환해 자료와 대응 상태를 관리한다.
- 구조화된 조건으로 라이선스와 문서를 생성한다.
- 사용자 데이터 내보내기와 삭제를 지원한다.
- 관리자 접근과 주요 변경을 감사할 수 있다.

### 2.2 품질 목표

| 영역 | MVP 목표 |
| --- | --- |
| 보안 | 저장·전송 암호화, 최소 권한, 관리자 접근 감사 |
| 개인정보 | 목적별 최소 수집, 삭제·내보내기 지원 |
| 가용성 | 월 99.5% 이상을 초기 운영 목표로 설정 |
| API 성능 | 일반 조회·변경 요청 p95 500ms 이내 목표 |
| 파일 업로드 | 대용량 파일을 API 서버 부하 없이 직접 업로드 |
| 데이터 복구 | 메타데이터 RPO 15분, RTO 4시간 목표 |
| 비동기 처리 | 적어도 한 번 전달을 전제로 중복 안전성 보장 |
| 추적성 | 사용자 요청부터 워커 작업까지 상관관계 ID 유지 |
| 비용 | 작품·탐지·저장량별 원가 측정 가능 |

수치는 서비스 수준 보장이 아니라 MVP 운영 목표다. 파일럿 결과와 비용을 기반으로 조정한다.

### 2.3 비목표

- 초기부터 멀티 리전 액티브-액티브 운영
- 모든 모듈의 독립 배포
- 블록체인 또는 NFT 기반 증명
- 자체 이미지 검색 인덱스 구축
- 자체 인증·결제·전자서명 시스템 구축
- 실시간 전 세계 웹 크롤러 운영
- AI 생성 여부의 확정 판정

---

## 3. 시스템 컨텍스트

```mermaid
flowchart LR
    Artist["작가·스튜디오 사용자"]
    Operator["Artist Guild 운영자"]
    Buyer["라이선스 구매자"]
    Guild["Artist Guild"]
    Identity["관리형 인증 서비스"]
    Detection["웹 이미지 탐지 공급자"]
    Mail["이메일·알림 제공자"]
    Payment["구독 결제대행사"]
    Expert["저작권·법률 전문가"]

    Artist -->|"작품 등록·결과 검토·라이선스 발급"| Guild
    Operator -->|"운영·품질·고객 지원"| Guild
    Buyer -->|"라이선스 확인·수락"| Guild
    Guild -->|"로그인·토큰 검증"| Identity
    Guild -->|"공개용 이미지 탐지 요청"| Detection
    Guild -->|"알림·승인된 연락 발송"| Mail
    Guild -->|"구독 상태 확인"| Payment
    Guild -->|"사용자 요청 시 사건 연결"| Expert
```

### 3.1 신뢰 경계

| 경계 | 신뢰 수준 | 설계 기준 |
| --- | --- | --- |
| 사용자 브라우저 | 비신뢰 | 모든 입력 재검증, 짧은 수명의 업로드 권한 |
| 애플리케이션 계층 | 제한 신뢰 | 역할 기반 권한, 작업공간 범위 강제 |
| 데이터베이스 | 고신뢰 자산 | 암호화, 비공개 네트워크, 감사와 백업 |
| 원본 저장소 | 최고 민감 자산 | 별도 권한, 비공개, 직접 URL 노출 금지 |
| 워커 | 제한된 시스템 주체 | 작업별 최소 권한, 큐 메시지 검증 |
| 외부 공급자 | 제3자 | 최소 데이터 전달, 계약과 보존 정책 확인 |
| 운영자 | 특권 사용자 | 기본 원본 열람 금지, 예외 승인과 감사 |

---

## 4. 컨테이너 아키텍처

```mermaid
flowchart TB
    subgraph Client["클라이언트"]
        Web["웹 애플리케이션"]
    end

    subgraph Edge["엣지·접근 계층"]
        CDN["CDN·웹 방화벽"]
        Gateway["로드 밸런서·API 게이트웨이"]
    end

    subgraph App["애플리케이션 계층"]
        API["모듈형 API 애플리케이션"]
        Scheduler["스케줄러"]
        Worker["비동기 워커"]
        PdfIngress["PDF streaming ingress"]
        PdfParser["PDF parser sandbox"]
        ImageIngress["Derivative streaming ingress"]
        ImageDecoder["Raster·PDF·PSD derivative sandbox"]
        BrowserIngress["Browser screenshot ingress"]
        BrowserRenderer["No-egress Chromium sandbox"]
    end

    subgraph Data["데이터 계층"]
        DB[("PostgreSQL")]
        Queue[("작업 큐·DLQ")]
        Source[("원본 저장소")]
        Public[("공개용 파생본 저장소")]
        Evidence[("증거·문서 저장소")]
        BillingSource[("청구 원문 저장소")]
        Cache[("선택적 캐시")]
    end

    subgraph External["외부 시스템"]
        OIDC["OIDC 인증"]
        DetectAPI["이미지 탐지 API"]
        Notify["이메일·알림"]
        Billing["결제대행사"]
        BillingAdapter["청구 export adapter"]
    end

    Web --> CDN
    CDN --> Gateway
    Gateway --> API
    API --> OIDC
    API --> DB
    API --> Queue
    API -->|"서명된 업로드·다운로드 권한 발급"| Source
    API --> Public
    API --> Evidence
    API -.-> Cache

    Scheduler --> DB
    Scheduler --> Queue
    Scheduler --> BillingAdapter
    Scheduler --> BillingSource
    Queue --> Worker
    Worker --> DB
    Worker --> Source
    Worker --> PdfIngress
    PdfIngress --> PdfParser
    Worker --> ImageIngress
    ImageIngress --> ImageDecoder
    Worker --> BrowserIngress
    BrowserIngress --> BrowserRenderer
    Worker --> Public
    Worker --> Evidence
    Worker --> DetectAPI
    Worker --> Notify
    API --> Billing
```

### 4.1 컨테이너 책임

| 컨테이너 | 책임 | 저장 상태 |
| --- | --- | --- |
| 웹 애플리케이션 | 온보딩, 작품, 탐지, 사건, 라이선스 UI | 브라우저 세션만 |
| API 애플리케이션 | 인증·인가, 업무 규칙, 트랜잭션, 업로드 권한 | 없음 |
| 스케줄러 | 모니터링·만료 작업 생성, 다중 청구 export claim·fetch·원문 보관 | 재시작 시 초기화되는 배치 순환 cursor, 청구 claim·lease·실패는 PostgreSQL 원장 |
| 비동기 워커 | Vault·사건 첨부 검사, 파생본, 탐지, 캡처, PDF, 알림 | 작업 중 임시 데이터 |
| PDF streaming ingress | Worker의 PDF stream을 internal parser로 전달 | 없음 |
| PDF parser sandbox | non-root·read-only·무외부통신 경계에서 제한 PDF.js 파싱 | `/tmp` 16 MiB |
| Derivative streaming ingress | Worker의 raster·PDF·PSD stream과 인증 헤더를 internal parser로 전달 | 없음 |
| Raster·PDF·PSD derivative sandbox | non-root·read-only·무외부통신 경계에서 제한 WebP 재인코딩 | `/tmp` 16 MiB |
| Browser screenshot ingress | Worker의 검증 완료 HTML과 인증 header만 internal renderer로 전달 | 없음 |
| Chromium screenshot sandbox | non-root·read-only·무외부통신 경계에서 JS·service worker·route를 차단한 PNG 렌더링 | `/tmp` 128 MiB |
| PostgreSQL | 메타데이터, 관계, 상태, Outbox, 감사 인덱스 | 영속 |
| 작업 큐 | 비동기 명령 전달, 재시도, DLQ | 단기 영속 |
| 원본 저장소 | 비공개 원본과 버전 | 영속 |
| 공개용 저장소 | 탐지용 축소본·워터마크본 | 영속 또는 재생성 가능 |
| 증거 저장소 | 캡처, 사용자 첨부 불변본, manifest, PDF와 내보내기 | 정책 기반 영속 |
| 청구 원문 저장소 | 공급자 export 원문을 hash 결정적 key·checksum·암호화로 보존 | 정책 기반 영속 |
| 캐시 | 속도 제한, 짧은 조회 캐시 | 선택적·재생성 가능 |

---

## 5. 애플리케이션 모듈

모든 모듈은 하나의 배포 단위 안에 있지만 코드, 데이터 접근 인터페이스와 이벤트 계약을 분리한다. 다른 모듈의 테이블을 직접 수정하지 않는다.

### 5.1 모듈 구성

```mermaid
flowchart LR
    IAM["Identity & Workspace"]
    Work["Work Registry"]
    Vault["Vault"]
    Monitor["Monitoring"]
    Case["Case Management"]
    License["Licensing"]
    Document["Document"]
    Notify["Notification"]
    Billing["Subscription"]
    Audit["Audit"]
    Admin["Admin"]

    IAM --> Work
    Work --> Vault
    Work --> Monitor
    Work --> License
    Monitor --> Case
    Vault --> Document
    Case --> Document
    License --> Document
    Document --> Notify
    License --> Notify
    Billing --> IAM
    IAM -.-> Audit
    Work -.-> Audit
    Vault -.-> Audit
    Monitor -.-> Audit
    Case -.-> Audit
    License -.-> Audit
    Admin --> IAM
    Admin --> Monitor
    Admin --> Audit
```

### 5.2 Identity & Workspace

- 인증 서비스의 사용자 식별자 연결
- 개인·팀 작업공간
- 역할과 초대
- 구독 상태에 따른 사용량 제한
- 약관·개인정보 동의 버전

#### 역할

| 역할 | 권한 |
| --- | --- |
| Owner | 결제, 삭제, 내보내기, 모든 업무 기능 |
| Admin | 구성원과 작품 관리, 결제수단 제외 |
| Editor | 작품·사건·라이선스 작성과 변경 |
| Viewer | 읽기 전용 |
| Support | 사용자 승인 범위의 제한적 지원 접근 |

### 5.3 Work Registry

- 작품 메타데이터와 상태
- 버전, 공개 위치, 작가 자기신고
- 모니터링·사건·라이선스의 기준 식별자
- 작품 보관과 삭제 상태

### 5.4 Vault

- 업로드 세션
- 파일 해시와 무결성 확인
- 원본·공개본·파생본의 연결
- 악성 파일 검사 상태
- 파일 보관·격리·삭제
- 제한된 다운로드 권한

### 5.5 Monitoring

- 모니터링 정책과 사용량 한도
- 공급자 어댑터
- 작업 예약과 실행 이력
- 작업공간별 실행 이력·운영 요약 조회
- 공급자 요청 시도·단위 원장과 불확실 호출 보존
- 공급자별 응답 정규화
- 결과 중복 제거와 허용 목록
- 사용자 판정과 품질 피드백

### 5.6 Case Management

- 의심 결과의 사건 전환
- 사건 상태와 타임라인
- 상대방·플랫폼 정보
- 자료 수집과 대응 초안
- 사용자 승인과 발송 기록
- 해결 결과

### 5.7 Licensing

- 라이선스 조건과 템플릿
- 계약 당사자
- 발급·수락·만료·취소 상태
- 만료 알림
- 작품·사건·구매자와 연결

### 5.8 Document

- 증거 패키지
- 대응 문서
- 라이선스 PDF
- 템플릿과 렌더링 버전
- manifest 및 파일 해시
- 비동기 문서 생성

### 5.9 Notification

- 이메일·앱 알림
- 템플릿 버전
- 사용자 알림 설정
- 발송 중복 방지
- 반송·실패 처리

### 5.10 Subscription

- 요금제와 사용량 한도
- 결제대행사 고객·구독 식별자
- 웹훅 검증
- 작품 수, 저장량, 탐지 횟수 측정
- 결제정보 자체 저장 금지

### 5.11 Audit & Admin

- 특권 접근과 주요 변경 기록
- 외부 공급자 상태와 작업 실패
- 오탐 피드백과 품질 검토
- 삭제·내보내기 작업 추적
- 고객 지원 접근 승인과 만료

---

## 6. 데이터 설계

### 6.1 테넌트 모델

MVP는 하나의 PostgreSQL 클러스터와 공유 스키마를 사용한다.

- 모든 업무 테이블에 `workspace_id`를 둔다.
- 기본 키는 순차 번호 대신 추측하기 어려운 UUID 계열을 사용한다.
- 애플리케이션 계층에서 작업공간 범위를 필수로 전달한다.
- PostgreSQL Row-Level Security를 방어 계층으로 추가한다.
- 관리자 쿼리도 서비스 역할과 감사 사유를 요구한다.
- 객체 저장소 키에는 작업공간과 파일 식별자를 포함하되 사용자 입력 파일명은 직접 사용하지 않는다.

### 6.2 주요 관계

```mermaid
erDiagram
    WORKSPACE ||--o{ MEMBERSHIP : has
    USER ||--o{ MEMBERSHIP : joins
    WORKSPACE ||--o{ WORK : owns
    WORK ||--o{ WORK_VERSION : versions
    WORK_VERSION ||--o{ FILE_OBJECT : contains
    WORK ||--o{ PUBLICATION : published_at
    WORK ||--o{ MONITOR_POLICY : monitored_by
    MONITOR_POLICY ||--o{ MONITOR_RUN : executes
    MONITOR_RUN ||--o{ DETECTION : returns
    DETECTION o|--o| CASE_RECORD : becomes
    WORK ||--o{ CASE_RECORD : relates_to
    CASE_RECORD ||--o{ EVIDENCE : contains
    WORK ||--o{ LICENSE : licensed_by
    LICENSE ||--o{ LICENSE_PARTY : has
    WORK ||--o{ DOCUMENT : generates
    CASE_RECORD ||--o{ DOCUMENT : generates
    LICENSE ||--o{ DOCUMENT : generates
    WORKSPACE ||--o{ AUDIT_EVENT : records
```

### 6.3 상태 변경

상태는 임의 문자열 변경이 아니라 명시적 전이 함수로 처리한다.

#### 파일

`Pending Upload → Uploaded → Quarantined → Scanning → Available`

실패 시 `Rejected`, 삭제 요청 시 `Pending Deletion → Deleted`로 이동한다.

#### 탐지 결과

`New → Reviewed`

사용자 판정은 `Allowed`, `Needs Review`, `Suspected Unauthorized`, `Irrelevant` 중 하나다.

#### 사건

`New → Reviewing → Contact Prepared → Sent → Waiting → Resolved`

행동하지 않기로 결정하면 `Closed – No Action`으로 종료한다.

#### 라이선스

`Draft → Issued → Accepted → Active → Expired`

필요 시 `Declined`, `Cancelled`, `Revoked` 상태를 사용하되 취소와 철회의 법적 의미는 템플릿 정책과 함께 검토한다.

### 6.4 데이터 분류

| 등급 | 예시 | 처리 기준 |
| --- | --- | --- |
| Restricted | 원본 PSD·CLIP, 미공개 작품, 신분확인 자료 | 별도 저장, 최고 수준 접근 통제 |
| Confidential | 계약, 구매자 정보, 사건 자료 | 암호화, 업무 목적 접근 |
| Internal | 운영 메모, 작업 상태, 비용 지표 | 직원 최소 권한 |
| Public | 사용자가 공개한 썸네일, 공개 URL | 공개 범위와 철회 상태 확인 |

---

## 7. 파일 업로드와 원본 보관

### 7.1 업로드 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant Web as 웹 앱
    participant API as API
    participant DB as PostgreSQL
    participant Store as 원본 저장소
    participant Queue as 작업 큐
    participant Worker as 파일 워커
    participant Decoder as 이미지 샌드박스

    User->>Web: 작품과 파일 정보 입력
    Web->>API: 업로드 세션 생성
    API->>DB: Pending Upload 기록
    API-->>Web: 짧은 수명의 서명된 업로드 권한
    Web->>Store: 파일 직접 업로드
    Web->>API: 업로드 완료 통지
    API->>Store: 객체 메타데이터 확인
    API->>DB: quarantined + 실제 해시 기록
    API->>Queue: 파일 검사 작업 발행
    Queue->>Worker: 검사 작업 전달
    Worker->>Store: 격리 객체 읽기
    Worker->>Worker: 악성·형식 제한 검사
    Worker->>Store: SHA-256 기반 불변 source copy
    Worker->>Decoder: raster·PDF·PSD stream + Content-Type
    Decoder-->>Worker: 첫 이미지·첫 페이지 제한 WebP
    Worker->>Store: 별도 bucket에 WebP 파생본 저장
    Worker->>DB: source·파생본 hash와 available 원자 기록
    API-->>Web: 처리 상태 제공
```

### 7.2 업로드 보안

- 업로드 세션에 파일 수, 최대 크기, 허용 확장자와 MIME을 고정한다.
- 브라우저의 MIME 선언을 신뢰하지 않고 실제 파일 시그니처를 확인한다.
- 업로드 권한은 특정 객체 키와 짧은 만료 시간에만 유효하다.
- 새 파일은 격리 영역에 저장한 뒤 검사 완료 전 다운로드와 탐지를 금지한다.
- 해시는 워커가 저장소에서 읽은 실제 객체를 기준으로 계산한다.
- 클라이언트 계산 해시는 전송 오류 확인에 사용할 수 있지만 최종 기록으로 신뢰하지 않는다.
- PDF 첫 페이지 renderer와 PSD composite decoder는 JPEG·PNG·WebP·TIFF Sharp decoder와 같은 비루트·read-only container의 internal network에서 실행한다. Worker는 제한 gateway를 통해서만 인증된 stream을 전달하며 운영 환경에서 서비스가 없으면 fail-closed한다.
- PSD는 8-bit RGB·Gray·Indexed composite와 Raw·RLE·ZIP·ZIP Prediction만 렌더링한다. CMYK·Lab·고 bit-depth 또는 자원 상한 밖의 정상 PSD는 source만 승격하고 `validated`를 유지한다.

### 7.3 저장소 분리

| 저장소 | 내용 | 외부 전달 |
| --- | --- | --- |
| Source Vault | 원본, 레이어 파일, 미공개 버전 | 원칙적으로 금지 |
| Public Derivative | 축소본, 공개본, 탐지용 변환본 | 사용자 동의 범위 내 허용 |
| Evidence Archive | 캡처, 검증된 사용자 첨부, manifest, PDF, 발송 문서 | 사건·내보내기 용도 |
| Temporary | 변환·렌더링 중간 파일 | 짧은 수명 후 자동 삭제 |

---

## 8. 웹 이미지 탐지

### 8.1 처리 흐름

```mermaid
sequenceDiagram
    participant Scheduler as 스케줄러
    participant DB as PostgreSQL
    participant Queue as 작업 큐
    participant Worker as 탐지 워커
    participant Adapter as 공급자 어댑터
    participant Provider as 외부 탐지 API
    participant Notify as 알림

    Scheduler->>DB: 실행 대상 정책 조회
    Scheduler->>Queue: MonitorWork 작업 발행
    Queue->>Worker: 작업 전달
    Worker->>DB: 사용량·동의·작품 상태 확인
    Worker->>Adapter: 공개용 이미지로 탐지 요청
    Adapter->>Provider: 공급자별 API 호출
    Provider-->>Adapter: 원시 결과
    Adapter-->>Worker: 정규화 결과
    Worker->>Worker: URL 정규화·중복 제거·허용 목록 적용
    Worker->>DB: 실행 이력과 신규 결과 저장
    Worker->>Queue: 알림 작업 발행
    Queue->>Notify: 신규 결과 요약 전달
```

### 8.2 탐지 공급자 어댑터

애플리케이션은 공급자 응답을 직접 업무 모델로 사용하지 않는다.

```text
DetectionProvider
└── search(publicDerivative)
```

현재 `google-cloud-vision-web-v1` adapter가 Google ADC OAuth와 `WEB_DETECTION` REST 요청을 구현한다. Worker는 활성 작품의 최신 `available` 파일을 고르고 Public Derivative bucket에서 `image/webp`만 읽는다. 공급자 요청에는 원본 key·SHA-256, 파일명, 작품·작업공간 메타데이터를 포함하지 않는다.

`vault.file.available`과 `work.activated` 이벤트가 최초 탐지를 실행하고, scheduler는 최근 완료·제외 시각이 설정 주기를 지난 활성 작품을 별도 SQS 작업 queue에 넣는다. Worker는 모든 경로에서 `(workspace, work, provider, idempotency key)` 실행 ledger를 claim해 완료 중복과 동시 실행을 차단하고 실패·만료 claim만 회수한다. 공급자 요청 원장은 시도 상태·내부 요청 단위·선택적 외부 요청 ID와 단가 스냅샷을 보존하고 상태별 추정 비용을 집계한다. Google Vision은 내부 호출 ID를 공식 audit correlation header로 받는다. Owner·Admin은 최초 청구 결과와 잘못된 값을 바로잡는 추가 전용 정정 리비전을 기록한다. 정규화 청구 export는 원본·canonical hash와 행을 불변 저장하고 같은 작업공간·공급자의 request ID가 정확히 1:1일 때만 검토용 대조 payload를 추천한다. 중복·다중·누락은 자동 확정하지 않으며 요약은 추정치와 최신 운영자 확정액을 분리한다. Scheduler는 DB의 다중 작업공간·공급자 설정을 기간별로 분산 claim하고, secret 참조·HTTPS·endpoint hostname 정책을 통과한 JSON adapter를 호출한다. 응답에 포함된 실제 원문의 SHA-256을 서버에서 계산해 checksum·암호화 S3 key로 보관하며 attempt와 마지막 실패를 영속 기록한다. 상세 계약과 설정은 [공개 파생본 기반 이미지 탐지 공급자](./monitoring-provider.md)와 [모니터링 실행 이력과 운영 요약](./monitoring-operations.md)을 참고한다.

정규화된 탐지 hostname은 작업공간 전체·작품별 허용 목록과 해당 작품의 수락·유효 라이선스 도메인에 차례로 대조한다. exact 규칙과 명시적 하위 도메인 포함 규칙만 사용하며, 일치한 `pending` 결과는 자동 `authorized`로 전환한다. 허용 규칙을 수정한 뒤 사용자가 소급 판정을 요청할 수 있으며 이때도 저장 시점의 `pending`만 조건부 승인하고 Outbox 이벤트를 원자적으로 기록한다. 사용자가 이미 검토한 상태는 자동·소급 판정이 덮어쓰지 않으며 규칙 축소·삭제, 라이선스 만료·취소도 과거 승인을 자동 취소하지 않는다.

정규화 결과에는 다음 필드를 사용한다.

- 공급자와 외부 결과 ID
- 발견 URL과 이미지 URL
- 도메인
- 정확·부분·유사 일치 유형
- 공급자 점수와 점수 의미
- 발견 시각과 수집 시각
- 원시 결과 보존 위치와 만료일
- 결과 생성에 사용한 작품 버전

### 8.3 중복과 오탐 처리

- URL의 추적 파라미터 제거 후 정규화한다.
- 이미지 URL만 다른 동일 페이지를 페이지 단위로 묶는다.
- 같은 작품·도메인·이미지 지문의 반복 결과를 갱신 처리한다.
- 사용자가 허용한 도메인과 라이선스 구매자를 우선 제외한다.
- 공급자 점수를 서로 직접 비교하지 않는다.
- 사용자 판정을 공급자별 정밀도 측정에 사용한다.

### 8.4 비용 통제

- 요금제별 활성 작품과 탐지 주기를 제한한다.
- 변경되지 않은 작품의 파생본을 재사용한다.
- 최근 실행과 동일한 요청을 짧은 기간 중복 호출하지 않는다.
- 사용자 활동이 없는 무료 계정은 탐지 빈도를 낮춘다.
- 공급자 호출량과 결과당 유효 판정 비용을 측정한다.
- 예산 임계치 도달 시 신규 작업을 지연하고 운영자에게 알린다.

---

## 9. 사건과 증거 패키지

### 9.1 증거 수집 원칙

- 발견 시각, 수집 시각과 원본 URL을 구분한다.
- 시스템 수집 자료와 사용자 제출 자료를 구분한다.
- 캡처 실패를 성공으로 표시하지 않는다.
- 재수집 시 이전 자료를 덮어쓰지 않고 새 버전으로 저장한다.
- 자료별 SHA-256과 manifest를 생성한다.
- manifest는 서버 서명 키로 서명해 변경 탐지를 가능하게 한다.
- 서명은 자료 무결성 보조 수단이며 권리 귀속의 법적 보증이 아니다.

현재 구현은 공개 URL의 제한된 HTTP 응답을 URL별 새 버전으로 수집하고 성공 바이트의 SHA-256 또는 실패 결과를 종결 기록으로 남긴다. 선택적 browser screenshot은 동일한 SSRF 방어로 선취한 HTML만 JavaScript·service worker·network가 차단된 no-egress Chromium container에서 제한 PNG로 렌더링하고 capture type·renderer·dimensions를 불변 기록한다. 사용자가 제출한 PDF·JPEG·PNG·WebP는 별도 quarantine에서 실바이트 무결성·ClamAV·제한 형식 검사를 거쳐 content-addressed 불변 증거로 승격한다. 삭제·출처 표시·라이선스 제안 대응 문서는 추가 전용 리비전으로 보존하고 명시적 승인 주체·시각과 승인 리비전을 고정한다. 새 발송은 승인 리비전을 복제한 불변 스냅샷과 멱등 키를 사용하며 공급자 message ID·전달/반송/실패와 외부 수신 응답을 별도 원장에 기록한다. 이 기록과 작품·공개 파일 메타데이터·탐지·사건 타임라인·관련 라이선스를 `schemaVersion: 1` manifest로 고정하고 canonical JSON SHA-256과 AWS KMS/로컬 Ed25519 또는 레거시 HMAC-SHA-256으로 봉인한다. KMS는 4KiB RAW 상한을 넘는 manifest를 위해 도메인 분리 SHA-256 커밋을 서명하고 `ed25519-sha256` 알고리즘으로 직접 manifest 서명과 구분한다. 선택적 RFC 3161 TSA는 nonce가 있는 요청과 응답의 imprint·정책·인증서 체인·서명·신뢰 시각을 검증해 DER 원문과 SHA-256을 서명 envelope에 결합한다. 인증서 상태 모드를 켜면 실제 CMS signer·직계 issuer를 고정하고 서명 CRL의 유효 기간·폐기 여부 또는 nonce OCSP 응답의 서명·responder 권한·`good` 상태를 검증해 인증서와 원문을 같은 불변 증거에 보존한다. Ed25519 공개키는 인증 없는 OKP JWK endpoint로 제공하고 전달된 manifest의 stateless 검증 endpoint도 별도 업무 조회 없이 노출한다. PostgreSQL 행은 전이·UPDATE trigger와 RLS로 보호하며 조회와 JSON·CSV·A4 PDF 다운로드 전에 서명과 TSA 원문 연결을 다시 검증한다. 기본 외부 발송 공급자는 비활성화되어 있으며 운영에서는 HTTPS·Bearer 인증·회전 secret·멱등 키를 강제하는 JSON 어댑터를 명시적으로 활성화한다.

S3에 먼저 저장됐지만 DB 원장 커밋에 실패한 캡처 객체는 기본 24시간 유예 뒤 key 형식과 workspace-scoped 주 원본·artifact 참조를 대조해 정리한다. Worker는 S3 continuation cursor와 분류·삭제 건수, 실패를 추가 전용 원장에 기록하고, `manage_audit` 운영 API는 대기 건수·최근 종결 결과·최장 처리 지연을 임계값 상태로 제공한다.

공급자 수신 메일은 제한 RFC822/MIME parser로 본문과 최대 10개 첨부를 분리한다. event ID·canonical payload SHA-256·원본 SHA-256/크기/저장 시각을 불변 원장에 고정하고 첨부는 사용자 제출과 같은 quarantine·ClamAV·형식 검사 파이프라인에 합류한다. 확장 증거 ZIP은 비공개 원본 `.eml`을 다시 해시한 뒤에만 포함한다.

### 9.2 외부 연락 안전장치

외부 이메일 또는 신고는 일반 알림 작업과 분리한다.

1. 사용자가 사건과 권리 정보를 확인한다.
2. 시스템이 문서 초안을 생성한다.
3. 사용자가 수신자, URL, 주장과 요구사항을 편집한다.
4. 확인 체크리스트와 최종 미리보기를 제공한다.
5. 명시적 승인 이벤트를 기록한다.
6. 승인된 문서 버전만 발송한다.
7. 수신자, 발송 시각, 제공자 ID와 결과를 기록한다.

재시도 시 동일 승인 이벤트와 메시지 키를 사용해 중복 발송을 방지한다.

### 9.3 문서 생성

- 템플릿은 코드와 분리해 버전 관리한다.
- 생성 문서에 템플릿 버전과 생성 시각을 기록한다.
- 현재 라이선스 문서는 PDF drawing API와 로컬 임베딩 한글 폰트로 렌더링한다.
- 사용자 입력을 HTML로 해석하지 않는다.
- 원격 이미지·스크립트·폰트를 로드하지 않는다.
- 문서 생성 실패는 재시도 후 DLQ로 이동한다.

---

## 10. 라이선스 아키텍처

### 10.1 구조화된 조건

라이선스를 PDF 파일만으로 저장하지 않는다. 이용 조건을 구조화된 데이터로 관리하고 PDF는 그 시점의 표현물로 생성한다.

- 작품과 버전
- 허가자와 이용자
- 개인·상업 이용
- 매체, 지역, 기간
- 독점 여부
- 수정·재배포·굿즈 조건
- AI 학습 관련 조건
- 크레딧 표기
- 금액과 통화
- 발급·수락·만료 상태

### 10.2 상태와 문서 불변성

- 발급 후 조건 변경은 기존 라이선스를 덮어쓰지 않고 새 리비전을 만든다.
- 발급 가능한 리비전의 라이선스·작품 전체 스냅샷, 렌더러 버전과 최초 PDF SHA-256을 보존한다.
- 동일 리비전의 중복 생성은 최초 문서를 반환하고 문서 행 UPDATE는 데이터베이스 trigger로 거부한다.
- 다운로드는 저장 스냅샷을 동일 렌더러로 재현해 최초 SHA-256과 다르면 차단한다.
- 라이선스 만료와 취소는 사건 이력에 기록한다.
- 결제 상태와 법적 수락 상태를 별도 필드로 관리한다.

현재 API는 라이선스별 문서 생성·목록, 문서 메타데이터와 검증된 PDF 다운로드를 제공한다. PostgreSQL `license_documents`는 작업공간 RLS와 라이선스·작품 복합 외래 키를 사용하며 생성·다운로드를 Outbox 감사 이벤트로 남긴다. 상세 구현은 [라이선스 PDF 문서](./license-documents.md)를 따른다.

### 10.3 B2B 확장 준비

기업 검색 API를 초기부터 공개하지는 않지만 다음 조건은 데이터 모델에 반영한다.

- 검색 가능한 상업 이용 조건
- 공개 가능 작품과 비공개 작품 구분
- 라이선스 검증용 불투명 식별자
- 구매자 조직과 담당자
- 다수 작품을 포함하는 계약
- 국가·기간·매체별 이용 범위

### 10.4 신청자 활동 사실과 Directory 경계

ANS 심사용 공개는 작업공간 업무 조회 API가 아니다. 신청자가 명시적으로 동의하면 서비스가 신청자의 활성 작업공간을 찾고 각 작업공간에서 별도 FORCE RLS 트랜잭션으로 신청자 자신이 만든 서버 사실만 수집한다. 이후 작품·작업공간 원본 식별자와 사용자 주장 필드를 제거한 동결 스냅샷을 만든다. 지정 심사자는 자신의 OIDC `(issuer, subject)`와 별도 access token을 모두 증명해야 이 스냅샷을 읽을 수 있다.

공개 대상은 변경 불가 작품 생성 주체·서버 등록 시각, 신청자가 남긴 추가 전용 리비전, 라이선스 수락과 외부 전자서명 완료 사실이다. `authoredAt`, `firstPublishedAt`, `publicationUrls`는 사용자 주장이라 내보내지 않는다. 이 공개는 서버 기록 활동을 뜻할 뿐 저작권 등록·저작자성·권리 귀속을 보증하지 않는다.

| 영역 | 소유자 | 계약 |
| --- | --- | --- |
| Directory 색인 | society | `name`, `orgRef`, `profileRef`만 보존 |
| 프로필 본문 | a_guild | society에는 불투명 `profileRef`만 제공 |
| 사용자 인증 | 독립 OIDC 발급자 | a_guild는 소비자이며 신원 발급을 하지 않음 |
| 심사 공개 | a_guild 신청자 | 동의·지정 심사자·최소 동결 스냅샷 |

따라서 society용 길드 회원 검색 표면이나 심사자용 RLS 횡단 조회를 추가하지 않는다. 기계 판독 경계는 `/v1/system/capabilities`의 `directoryProfileBoundary`에 있고 상세 계약은 [신청자 활동 사실 공개](./subject-activity-disclosures.md)를 따른다.

---

## 11. API 설계

### 11.1 기본 원칙

- 외부 클라이언트에는 버전이 포함된 REST API를 제공한다.
- 인증은 OIDC 액세스 토큰으로 처리한다.
- 모든 업무 요청에서 `workspace_id`를 서버가 권한으로 검증한다.
- 생성·발송·결제 관련 요청은 멱등성 키를 지원한다.
- 목록은 커서 기반 페이지네이션을 사용한다.
- 오류 응답에는 사용자 메시지, 안정적인 오류 코드와 상관관계 ID를 포함한다.
- 파일 업로드와 다운로드는 서명된 단기 URL을 사용한다.
- 공급자 원시 오류와 비밀정보를 클라이언트에 노출하지 않는다.

### 11.2 주요 API 그룹

```text
/v1/workspaces
/v1/memberships
/v1/works
/v1/works/{workId}/versions
/v1/uploads
/v1/monitoring/allowlist
/v1/monitoring/runs
/v1/detections
/v1/cases
/v1/cases/{caseId}/approvals
/v1/licenses
/v1/documents
/v1/exports
/v1/activity-disclosures
/v1/deletion-requests
/v1/subscription
/v1/subscription/revisions
/v1/webhooks/subscriptions/{provider}
/v1/admin
```

### 11.3 비동기 작업 응답

시간이 오래 걸리는 요청은 동기 완료를 기다리지 않는다.

```json
{
  "jobId": "opaque-job-id",
  "status": "queued",
  "resourceId": "opaque-resource-id"
}
```

클라이언트는 작업 조회 API 또는 서버 이벤트 기반 알림으로 상태를 확인한다. 초기에는 단순 조회를 우선하고 실시간 채널은 필요성이 검증된 후 추가한다.

---

## 12. 이벤트와 비동기 처리

### 12.1 트랜잭션 Outbox

업무 데이터 변경과 이벤트 발행 사이의 유실을 막기 위해 같은 데이터베이스 트랜잭션에 Outbox 레코드를 기록한다.

1. API가 업무 상태와 Outbox 이벤트를 함께 커밋한다.
2. 게시 작업자가 미발행 이벤트를 큐로 전달한다.
3. 성공 시 발행 시각을 기록한다.
4. 소비자는 이벤트 ID를 기준으로 중복을 무시한다.

### 12.2 주요 이벤트

```text
work.created
work.archived
file.uploaded
file.scan.completed
file.derivative.created
monitor.run.requested
monitor.run.completed
detection.created
case.created
case.contact.approved
case.contact.sent
license.issued
license.accepted
license.expiring
document.requested
document.generated
export.requested
workspace.deletion.requested
subscription.changed
```

### 12.3 재시도 정책

- 네트워크·공급자 일시 오류만 지수 백오프로 재시도한다.
- 검증 실패와 권한 오류는 재시도하지 않는다.
- 최대 횟수 초과 작업은 DLQ로 이동한다.
- 운영자는 원인과 원본 작업 ID를 확인한 후 재처리한다.
- 외부 발송은 공급자 ID와 멱등성 키로 중복 여부를 확인한다.
- 작업 상태와 사용자 화면 상태를 분리해 일시 실패를 명확히 표시한다.

---

## 13. 인증과 권한

### 13.1 인증

- 비밀번호, 다중 인증과 계정 복구는 관리형 OIDC 서비스에 위임한다.
- 애플리케이션은 공급자 사용자 ID와 내부 사용자 ID를 연결한다.
- 관리자와 고위험 작업은 강화 인증을 요구한다.
- 토큰은 브라우저에 장기 보관하지 않고 보안 쿠키 또는 검증된 세션 패턴을 사용한다.

### 13.2 권한 검사

권한 검사는 다음 순서로 수행한다.

1. 요청 주체 인증
2. 작업공간 구성원 여부
3. 역할 권한
4. 대상 리소스의 작업공간 소속
5. 구독 및 사용량 한도
6. 리소스 상태에 따른 작업 허용 여부

객체 식별자를 알고 있다는 사실은 권한을 의미하지 않는다.

### 13.3 관리자 접근

- 기본적으로 사용자 원본을 열람할 수 없다.
- 고객 지원 접근은 티켓, 사유, 범위와 만료 시간을 요구한다.
- 고위험 접근은 두 번째 승인자를 요구하도록 확장할 수 있다.
- 다운로드, 내보내기와 삭제는 별도 감사 이벤트로 기록한다.

---

## 14. 보안 아키텍처

### 14.1 기본 통제

- TLS 기반 전송 암호화
- 관리형 키를 이용한 저장 암호화
- 데이터베이스와 저장소의 비공개 네트워크 접근
- 애플리케이션·워커·운영자별 서비스 계정
- 비밀정보 저장소와 정기 키 교체
- 웹 방화벽, 속도 제한과 봇 방어
- 종속성·컨테이너·저장 이미지 취약점 검사
- 보안 헤더와 콘텐츠 보안 정책
- 백업 암호화와 복구 테스트

### 14.2 위협과 대응

| 위협 | 대응 |
| --- | --- |
| 다른 작업공간 파일 조회 | 서버 권한 확인, RLS, 불투명 ID, 저장소 직접 공개 금지 |
| 서명 URL 탈취 | 짧은 만료, 객체 단위 권한, 민감 로그 제거 |
| 악성 원본 업로드 | 격리, 형식 검증, 악성 파일 검사, 변환 샌드박스 |
| 관리자 오남용 | 기본 접근 금지, JIT 접근, 감사와 알림 |
| 외부 API로 원본 유출 | 공개용 파생본 사용, 동의 기록, 공급자별 전달 정책 |
| 문서 템플릿 주입 | 입력 이스케이프, 스크립트·원격 리소스 차단 |
| 중복 신고 발송 | 승인 버전 고정, 멱등성 키, 공급자 응답 저장 |
| 감사 로그 변조 | 추가 전용 저장, 제한된 쓰기 주체, 보존 정책 |
| 대량 탐지 비용 공격 | 요금제 한도, 속도 제한, 예산 경보 |

### 14.3 감사 이벤트

다음 작업은 최소 감사 대상이다.

- 로그인과 강화 인증
- 작업공간 구성원·역할 변경
- 원본 업로드·다운로드·삭제
- 증거 패키지 생성·다운로드
- 사건 대응 승인·발송
- 라이선스 발급·수락·취소
- 데이터 내보내기와 계정 삭제
- 운영자 지원 접근
- 보안·보존 정책 변경

감사 로그에는 민감한 원문이나 서명 URL을 저장하지 않는다.

---

## 15. 개인정보와 데이터 수명주기

### 15.1 수집 최소화

- 작품 관리에 필요하지 않은 신원 정보는 수집하지 않는다.
- 국가 등록이나 전문가 연결에 추가 정보가 필요하면 별도 동의를 받는다.
- 원본 파일을 모델 학습이나 일반 제품 분석에 사용하지 않는다.
- 분석 이벤트에는 파일명, 작품 내용과 상대방 개인정보를 넣지 않는다.

### 15.2 삭제 흐름

1. 사용자가 삭제를 요청한다.
2. API가 삭제 대상과 법적·계약상 보존 예외를 계산한다.
3. 계정 접근을 제한하고 `Pending Deletion` 상태로 전환한다.
4. 비동기 작업이 파일, 파생본, 문서와 검색 인덱스를 삭제한다.
5. 업무 데이터는 정책에 따라 삭제 또는 비식별화한다.
6. 백업 만료 시점을 사용자에게 고지한다.
7. 완료 결과와 예외 항목을 기록한다.

삭제 작업은 재시작 가능하고 멱등해야 한다.

현재 구현은 Owner의 작업공간 ID 재입력, 7일 유예와 취소, 정책 버전·객체별 결정 원장을 제공한다. 증거 패키지, 라이선스 문서, Issued/Accepted 라이선스와 연결된 작품·객체는 예외로 명시 보존하고 나머지 S3 객체와 업무 행을 제거한다. 실행 직전 정책 변경을 탐지하며 저장소 실패는 DB 정리 전에 중단하고 항목별 완료 지점부터 재개한다. 완료 시 Membership을 제거하고 Workspace를 tombstone 처리한다. 자세한 경계와 백업 한계는 [작업공간 보존 정책 기반 삭제](./workspace-deletion.md)를 따른다.

### 15.3 보존 정책 초안

| 데이터 | 기본 정책 |
| --- | --- |
| 활성 작품 원본 | 구독과 사용자 설정에 따라 보관 |
| 임시 변환 파일 | 작업 완료 후 24시간 이내 삭제 |
| 실패한 업로드 | 7일 이내 삭제 |
| 탐지 원시 응답 | 공급자 조건과 품질 분석 목적에 맞춰 단기 보관 |
| 사건 자료 | 사용자 삭제 또는 계약상 보관 기간까지 |
| 발급 라이선스 | 사용자 계약과 관련 법률을 검토해 보존 |
| 감사 로그 | 보안·분쟁 대응 목적의 제한 기간 |
| 백업 | 복구 목표에 필요한 순환 보관 후 자동 만료 |

구체적인 기간은 법률 검토와 파일럿 운영 정책을 거쳐 확정한다.

---

## 16. 가용성·복구·관측성

### 16.1 장애 격리

- 탐지 공급자 장애가 작품 등록과 라이선스 기능을 막지 않는다.
- 문서 생성 장애가 사건 기록 자체를 막지 않는다.
- 알림 실패가 업무 상태 변경을 롤백하지 않는다.
- 결제 웹훅 지연 시 마지막 확인 상태와 유예 정책을 사용한다.
- 워커 처리량을 API와 독립적으로 확장한다.

### 16.2 백업과 복구

- PostgreSQL 연속 백업과 시점 복구
- 객체 저장소 버전 관리 또는 삭제 보호
- 별도 계정 또는 격리 위치의 백업
- 분기별 복구 연습
- 데이터베이스와 객체 저장소의 참조 무결성 점검
- 복구 후 Outbox와 큐 중복 처리 검증

### 16.3 관측성

OpenTelemetry 호환 방식으로 로그, 메트릭과 트레이스를 연결한다.

#### 공통 필드

- `trace_id`
- `request_id`
- `job_id`
- `workspace_id`의 비식별 표현
- `module`
- `operation`
- `result_code`
- `provider`

#### 핵심 메트릭

- API 지연, 오류율과 요청량
- 업로드 성공률과 검사 시간
- 큐 지연과 DLQ 크기
- 공급자별 탐지 성공률·지연·비용
- 신규 결과와 사용자 유효 판정 비율
- 문서 생성 시간과 실패율
- KMS 공개키 조회·서명, TSA query 생성·제출·로컬 검증의 성공/실패·평균/최대 지연과 연속 실패
- 이메일 발송·반송률
- 데이터 삭제 완료 시간
- 저장량과 전송량

API 프로세스는 KMS·TSA 관측을 최대 1,000건 ring buffer와 누적 집계로 유지한다. `manage_audit` 상태 API와 운영 화면에는 고정 allowlist 오류 코드만 노출하며 key ARN·TSA URL·token·인증서 경로·오류 원문은 제외한다. 최근 15분 실패는 warning, 기본 3회 연속 실패는 critical이다. observer 자체 오류는 서명·타임스탬프 제어 흐름을 바꾸지 않는다. 별도 Prometheus endpoint는 프로세스 시작 시각, 서비스별 단조 counter, duration sum/count·최대값, 연속 실패와 alert one-hot gauge를 `no-store` text exposition으로 제공한다. 중앙 scraper는 인증된 각 replica target을 수집·합산하며 service discovery와 alert rule 배포는 운영 인프라 책임이다.

TSA 교체 CLI는 새 CA·policy·CRL/OCSP 설정으로 임의 commitment를 실제 timestamp해 배포 전 fail-closed 검증한다. 별도 archive verifier는 내보낸 패키지의 request/response, CMS signer와 저장 signer/issuer, CRL 또는 OCSP 원문을 원 `checkedAt` 기준으로 재검증한다. stdout에는 식별 가능한 원문·경로·token 없이 policy·serial·SHA-256·시각·상태 방식만 남기며, 새 설정과 과거 표본이 모두 통과해야 canary 배포를 진행한다.

파일명, 원본 URL 토큰, 계약 본문과 개인정보는 로그에 기록하지 않는다.

---

## 17. 배포 아키텍처

### 17.1 권장 MVP 배포

- 웹·API·워커는 컨테이너 이미지로 배포한다.
- API와 워커는 별도 프로세스와 확장 정책을 갖는다.
- 관리형 PostgreSQL, 객체 저장소, 큐와 키 관리 서비스를 사용한다.
- 공개 진입점은 CDN·웹 방화벽과 로드 밸런서로 제한한다.
- 데이터 계층은 사설 네트워크에 둔다.
- 개발, 스테이징, 운영 환경을 계정 또는 프로젝트 단위로 분리한다.
- 운영 데이터는 개발 환경으로 복사하지 않는다.

### 17.2 AWS 예시 매핑

클라우드 사업자는 확정 전이며, 아래는 구성 요소를 구체화하기 위한 예시다.

| 논리 구성 | AWS 예시 |
| --- | --- |
| 컨테이너 실행 | ECS Fargate |
| 컨테이너 이미지 | ECR |
| 로드 밸런서 | ALB |
| CDN·방화벽 | CloudFront·WAF |
| 관계형 데이터베이스 | RDS for PostgreSQL |
| 객체 저장소 | S3 |
| 작업 큐 | SQS·DLQ |
| 키 관리 | KMS |
| 비밀정보 | Secrets Manager |
| 메트릭·로그 | CloudWatch 및 OpenTelemetry 수집기 |
| DNS·인증서 | Route 53·ACM |

서버리스 함수는 짧고 독립적인 작업에만 선택적으로 사용한다. 대용량 파일 변환과 브라우저 기반 PDF 생성은 실행 시간과 메모리를 예측할 수 있는 컨테이너 워커가 적합하다.

### 17.3 CI/CD

1. 코드 정적 검사와 테스트
2. 종속성·비밀정보·컨테이너 취약점 검사
3. 이미지 빌드와 서명
4. 스테이징 배포
5. 데이터베이스 마이그레이션 호환성 검증
6. 스모크 테스트
7. 운영 점진 배포
8. 지표와 오류율 확인
9. 자동 또는 수동 롤백

마이그레이션은 구버전과 신버전 애플리케이션이 동시에 동작할 수 있는 확장 후 축소 방식으로 작성한다.

---

## 18. 개발 구조 권장안

구현 언어는 팀 역량에 따라 결정하되, MVP는 프론트엔드와 백엔드의 타입 공유가 가능한 TypeScript 기반을 우선 검토한다.

```text
apps/
├── web/
├── api/
├── image-sandbox/
├── pdf-sandbox/
├── worker/
└── scheduler/

packages/
├── identity/
├── work-registry/
├── vault/
├── monitoring/
├── case-management/
├── licensing/
├── document/
├── notification/
├── subscription/
├── audit/
├── database/
├── contracts/
└── observability/

infra/
├── environments/
├── modules/
└── policies/
```

### 18.1 의존성 규칙

- 도메인 모듈은 웹 프레임워크와 외부 공급자 SDK를 직접 참조하지 않는다.
- 공급자 SDK는 어댑터 계층에 둔다.
- 데이터베이스 모델을 API 응답으로 직접 노출하지 않는다.
- 공통 패키지에는 업무 규칙을 넣지 않는다.
- 이벤트 계약은 버전과 소유 모듈을 명확히 한다.
- 워커도 API와 같은 애플리케이션 서비스를 사용한다.

### 18.2 테스트 전략

| 테스트 | 대상 |
| --- | --- |
| 단위 테스트 | 상태 전이, 라이선스 조건, 중복 제거, 권한 규칙 |
| 모듈 통합 테스트 | PostgreSQL 저장소, Outbox, RLS |
| 계약 테스트 | 탐지·이메일·결제 공급자 어댑터 |
| E2E 테스트 | 가입, 업로드, 탐지 결과 검토, 사건, 라이선스 |
| 보안 테스트 | 테넌트 탈출, 서명 URL, 파일 업로드, 관리자 접근 |
| 복구 테스트 | 백업 복원, 큐 재처리, 공급자 장애 |
| 부하 테스트 | 대용량 업로드, 탐지 스케줄 집중, PDF 작업 |

---

## 19. 마이크로서비스 전환 기준

초기에는 모듈을 분리 배포하지 않는다. 다음 조건이 실제로 발생하면 해당 모듈의 서비스 분리를 검토한다.

| 신호 | 분리 후보 |
| --- | --- |
| 탐지 호출량이 API보다 훨씬 빠르게 증가 | Monitoring |
| 파일 변환이 독립된 보안·자원 경계를 요구 | Vault Processing |
| 문서 생성이 배포와 장애를 반복적으로 방해 | Document |
| 기업 API에 별도 SLA와 확장 정책이 필요 | Licensing API |
| 결제·구독 규칙이 국가별로 복잡해짐 | Subscription |
| 팀별 독립 배포가 개발 속도를 실질적으로 높임 | 해당 도메인 모듈 |

분리 전에는 다음을 확인한다.

- 모듈 데이터의 소유권이 명확한가?
- 동기 호출 없이 이벤트로 연결할 수 있는가?
- 별도 서비스의 장애와 데이터 정합성을 운영할 역량이 있는가?
- 분리로 얻는 이익이 관측·배포·보안 비용보다 큰가?

---

## 20. 주요 아키텍처 결정

### ADR-001: 모듈형 모놀리스로 시작

- **결정:** API 업무 기능을 하나의 배포 단위로 유지한다.
- **이유:** 강한 데이터 관계, 작은 팀, 빠른 변경.
- **결과:** 모듈 데이터 접근과 의존성 규칙을 코드 검사와 리뷰로 강제해야 한다.

### ADR-002: 객체 저장소 직접 업로드

- **결정:** 브라우저가 제한된 서명 권한으로 파일을 직접 업로드한다.
- **이유:** 대용량 원본이 API 서버의 메모리와 네트워크를 소모하지 않게 한다.
- **결과:** 업로드 세션, 완료 검증과 격리 검사가 필수다.

### ADR-003: 원본과 탐지용 파생본 분리

- **결정:** 외부 탐지에는 기본적으로 공개용 파생본을 사용한다.
- **이유:** 미공개 원본의 제3자 노출을 최소화한다.
- **결과:** 공급자 정확도와 개인정보 사이의 균형을 파일럿에서 측정해야 한다.

### ADR-004: PostgreSQL Outbox와 작업 큐 사용

- **결정:** 상태 변경과 이벤트를 같은 트랜잭션에 기록하고 큐로 전달한다.
- **이유:** 외부 작업 유실 방지와 재시도.
- **결과:** 소비자 멱등성과 Outbox 정리가 필요하다.

### ADR-005: 탐지 공급자 어댑터

- **결정:** 외부 탐지 응답을 내부 표준 모델로 변환한다.
- **이유:** 공급자 변경·종료와 다중 공급자 비교에 대비한다.
- **결과:** 공급자 고유 기능은 capabilities로 노출한다.

### ADR-006: 관리형 인증과 결제

- **결정:** 인증과 결제정보 처리를 검증된 외부 서비스에 위임한다.
- **이유:** 보안·규제 범위와 초기 운영 부담을 줄인다.
- **결과:** 공급자 웹훅 검증과 장애 시 유예 정책이 필요하다.

---

## 21. 구현 순서

### Stage 1: 기반

- 저장소와 배포 파이프라인
- 관리형 인증
- 작업공간과 권한
- PostgreSQL과 마이그레이션
- 객체 저장소와 업로드 세션
- 감사·로그·메트릭

### Stage 2: 작품과 Vault

- 작품·버전 모델
- 격리 업로드와 파일 검사
- SHA-256과 공개용 파생본
- 다운로드 권한
- 보관·삭제 상태

### Stage 3: 탐지

- 작업 큐와 스케줄러
- 공급자 어댑터 1종
- 결과 정규화와 중복 제거
- 허용 목록과 사용자 판정
- 비용·품질 메트릭

### Stage 4: 사건과 문서

- 사건 상태와 타임라인
- 캡처와 증거 자료
- manifest와 문서 생성
- 승인 이벤트
- 사용자 승인 후 외부 연락

### Stage 5: 라이선스와 구독

- 구조화된 라이선스 조건
- PDF 발급과 리비전
- 만료 알림
- 요금제와 사용량
- 결제대행사 연동

### Stage 6: 파일럿 강화

- 내보내기와 삭제
- 운영자 지원 접근
- 백업 복구 연습
- 침투·테넌트 격리 테스트
- 비용 한도와 장애 대응

---

## 22. 출시 승인 체크리스트

### 보안

- [ ] 다른 작업공간의 리소스에 접근할 수 없는지 자동 테스트했다.
- [ ] 원본 저장소가 공개 접근을 허용하지 않는다.
- [ ] 업로드 파일 격리와 검사가 동작한다.
- [ ] 서명 URL이 짧게 만료되고 로그에 남지 않는다.
- [ ] 관리자 원본 접근이 기본 차단된다.
- [ ] 비밀정보와 암호화 키가 코드·이미지와 분리되어 있다.

### 데이터

- [ ] 작품과 파일의 삭제 흐름을 끝까지 검증했다.
- [ ] PostgreSQL 시점 복구를 시험했다.
- [ ] 객체 저장소 복구와 참조 점검을 시험했다.
- [ ] 내보내기 파일에 다른 사용자의 데이터가 섞이지 않는다.
- [ ] 외부 공급자 전달 데이터가 동의 화면과 일치한다.

### 비동기 처리

- [ ] 모든 작업이 중복 실행에 안전하다.
- [ ] 재시도 불가능 오류가 DLQ로 이동한다.
- [ ] 외부 연락이 중복 발송되지 않는다.
- [ ] 공급자 장애가 핵심 API를 막지 않는다.
- [ ] 작업 상태가 사용자에게 이해 가능한 형태로 표시된다.

### 법률·신뢰

- [ ] 해시·타임스탬프를 공식 권리 등록으로 표현하지 않는다.
- [ ] 탐지 결과를 침해 확정 판정으로 표현하지 않는다.
- [ ] 외부 신고는 사용자 승인 없이 발송되지 않는다.
- [ ] 문서 템플릿의 적용 범위와 버전을 표시한다.
- [ ] 개인정보·파일 보존·삭제 정책을 공개했다.

### 운영

- [ ] API·큐·DB·저장소·공급자 지표 대시보드가 있다.
- [ ] 비용과 탐지 호출량 경보가 있다.
- [ ] 보안 사고와 공급자 장애 대응 절차가 있다.
- [ ] 고객 지원 접근 절차가 있다.
- [ ] 온콜 담당자와 복구 의사결정권자가 정해져 있다.

---

## 23. 착수 전 결정 사항

1. 사용할 클라우드와 기본 데이터 리전을 확정한다.
2. 지원할 최대 파일 크기와 PSD·CLIP 등 파일 형식을 정한다.
3. 원본을 직접 저장할지 외부 클라우드 연결 옵션을 병행할지 결정한다.
4. 첫 이미지 탐지 공급자의 품질·비용·데이터 보존 조건을 검증한다.
5. 외부 공급자에 전달할 파생 이미지 규격을 정한다.
6. 운영 증거 서명은 비반출 AWS KMS Ed25519 key를 기본으로 하고 로컬 개인키는 전환·개발 용도로만 허용한다.
7. 기본 파일·사건·감사 로그 보존 기간을 확정한다.
8. 대응 문서의 첫 지원 국가와 플랫폼을 정한다.
9. 구독 요금제별 저장량과 탐지 한도를 정한다.
10. 가용성·복구 목표를 운영 예산과 함께 승인한다.
