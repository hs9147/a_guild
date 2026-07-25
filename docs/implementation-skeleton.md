# Artist Guild 기본 골격 구현 현황

| 항목 | 내용 |
| --- | --- |
| 버전 | v0.1 |
| 기준일 | 2026-07-26 |
| 상태 | 핵심 권리 관리 흐름 구현 |
| 아키텍처 | 모듈형 모놀리스 + 비동기 워커 |

## 구현 범위

| 영역 | 상태 | 구현 내용 |
| --- | --- | --- |
| 모노레포 | 완료 | pnpm workspace, 공통 TypeScript 설정 |
| 웹 | 기본 완료 | 대시보드, 작품 생성·목록, 탐지·사건 현황 |
| API | 핵심 흐름 완료 | 작품 상태, 탐지 기록·검토, 사건 생성·진행 |
| 도메인 | 핵심 흐름 완료 | Work, Detection, RightsCase 모델과 상태 규칙 |
| 저장소 | 완료 | PostgreSQL 어댑터, 마이그레이션, 인메모리 폴백 |
| 워커 | 기본 완료 | 작업 핸들러 등록·라우팅·오류 처리 |
| 스케줄러 | 기본 완료 | 정기 작업 생성 프로세스 |
| 공통 계약 | 기본 완료 | API DTO, 오류, 작업 메시지 |
| PostgreSQL | 핵심 완료 | 작품·탐지·사건·타임라인 영속화와 통합 테스트 |
| Vault | 예정 | 서명 업로드, 격리, 해시, 파생본 |
| Monitoring | 핵심 로직 완료 | URL 정규화, 중복 제거, 일치 유형, 사용자 판정 |
| Case | 핵심 로직 완료 | 의심 결과 전환, 상태 전이, 타임라인 |
| Licensing | 예정 | 구조화된 조건·문서 |
| 인증 | 예정 | 관리형 OIDC와 구성원 권한 |

## 구현된 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant Web as Next.js 웹
    participant API as Fastify API
    participant Domain as Work Service
    participant Repo as In-memory Repository

    User->>Web: 작품명과 설명 입력
    Web->>API: POST /v1/works
    API->>API: 작업공간 헤더·요청 검증
    API->>Domain: 작품 생성
    Domain->>Domain: 제목 정규화·Draft 상태
    Domain->>Repo: 작업공간별 저장
    Repo-->>API: 저장 완료
    API-->>Web: 201 Created
    Web->>API: GET /v1/works
    API-->>Web: 작업공간 작품 목록
```

추가된 핵심 권리 관리 흐름:

```mermaid
flowchart LR
    Draft["Draft 작품"]
    Active["Active 작품"]
    Detection["탐지 결과"]
    Review["사용자 판정"]
    Case["사건"]
    Timeline["상태 타임라인"]

    Draft -->|"활성화"| Active
    Active -->|"정규화·중복 제거"| Detection
    Detection --> Review
    Review -->|"무단 사용 의심"| Case
    Case --> Timeline
```

상세 규칙: [핵심 권리 관리 흐름 구현](./core-rights-workflow.md)

영속화 상세: [PostgreSQL 영속화 구현](./postgres-persistence.md)

## 모듈 경계

```mermaid
flowchart LR
    Web["apps/web"]
    API["apps/api"]
    Worker["apps/worker"]
    Scheduler["apps/scheduler"]
    Contracts["packages/contracts"]
    Domain["packages/domain"]
    Infra["packages/infrastructure"]

    Web --> Contracts
    API --> Contracts
    API --> Domain
    API --> Infra
    Worker --> Contracts
    Scheduler --> Contracts
    Scheduler --> Domain
    Scheduler --> Infra
    Infra --> Domain
    Infra --> Contracts
    Domain --> Contracts
```

## 검증

- 전체 TypeScript 타입 검사
- Work 도메인 단위 테스트
- 작업공간별 저장소 격리 테스트
- 워커 작업 라우팅 테스트
- API 상태·생성·목록·필수 헤더 통합 테스트
- 탐지 URL 정규화·반복 결과 중복 제거 테스트
- 탐지 판정과 사건 멱등 생성 테스트
- 사건 허용 상태 전이·안전하지 않은 건너뛰기 테스트
- 작품부터 사건 검토까지의 API 통합 테스트
- 전체 프로덕션 빌드
- 실행된 API를 대상으로 상태·작품 생성·목록 스모크 테스트
- 실제 PostgreSQL 17에서 마이그레이션·핵심 흐름·재조회 통합 테스트

## 의도적으로 남겨둔 경계

### 저장소

API는 저장소 인터페이스만 사용한다. `DATABASE_URL`이 있으면 PostgreSQL 어댑터를, 없으면 인메모리 어댑터를 조립하므로 도메인 서비스와 API 계약이 유지된다.

### 작업 큐

워커와 스케줄러는 작업 메시지 계약과 런타임 경계를 먼저 정의했다. 현재 인메모리 큐는 프로세스 사이를 연결하지 않으며, 실제 배포에서는 SQS 등의 관리형 큐 어댑터로 교체한다.

### 인증

현재는 `x-workspace-id` 헤더로 테넌트 경계를 명시한다. 이는 개발용 임시 방식이며, 다음 단계에서 OIDC 토큰의 사용자·구성원 정보로 서버가 작업공간 권한을 결정해야 한다.

### 파일

원본 업로드 API는 아직 제공하지 않는다. 인증과 저장 정책이 확정된 후 서명 URL, 격리 저장소, 악성 파일 검사와 서버 기준 SHA-256을 함께 구현한다.

## 다음 마일스톤

`Transactional Messaging & Identity`를 다음 마일스톤으로 권장한다.

1. 트랜잭션 Outbox와 발행 워커
2. 관리형 작업 큐 어댑터
3. OIDC 인증 미들웨어
4. Workspace·Membership 모델
5. PostgreSQL RLS 또는 동등한 방어 계층
6. 저장소 권한·백업·복구 테스트
