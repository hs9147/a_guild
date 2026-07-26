# Artist Guild 구현 현황

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.2 |
| 기준일 | 2026-07-26 |
| 제품 단계 | Core MVP 1차 구현 |
| 구현 상태 | 작품 등록부터 탐지 검토·사건 전환·영속화까지 동작 |
| 아키텍처 | 모듈형 모놀리스 + 비동기 워커 |

## 1. 요약

현재 구현은 다음 흐름을 실행 가능한 코드와 API로 제공한다.

> 작품 생성 → 작품 활성화 → 탐지 결과 정규화·중복 제거 → 사용자 판정 → 사건 생성 → 사건 상태·타임라인 관리

`DATABASE_URL`을 설정하면 PostgreSQL에 데이터가 보존되고, 설정하지 않으면 인메모리 저장소로 실행된다. 원본 파일 Vault, 실제 탐지 공급자, 인증·권한, 외부 발송과 라이선스는 아직 구현되지 않았다.

### 1.1 구현 규모

| 항목 | 현재 수량 |
| --- | ---: |
| 실행 애플리케이션 | 4개: Web, API, Worker, Scheduler |
| 공통 패키지 | 3개: Contracts, Domain, Infrastructure |
| HTTP API | 11개: 시스템 2개, 업무 9개 |
| 핵심 도메인 모델 | 3개: Work, Detection, RightsCase |
| PostgreSQL 테이블 | 업무 4개 + 마이그레이션 이력 1개 |
| 마이그레이션 | 2개 |
| 기본 자동 테스트 | 14개 통과 |
| PostgreSQL 통합 테스트 | 1개 통과 |

## 2. 구현 범위

상태 기준:

- **완료:** 현재 범위에서 실행·검증됨
- **부분 구현:** 핵심 일부는 동작하지만 사용자 흐름 또는 외부 연동이 남음
- **골격:** 프로세스와 확장 경계만 존재
- **예정:** 아직 코드가 없음

| 영역 | 상태 | 구현 내용 |
| --- | --- | --- |
| 모노레포 | 완료 | pnpm workspace, 공통 TypeScript 설정 |
| 웹 | 부분 구현 | 대시보드, 작품 생성·목록, 탐지·사건 현황 |
| API | 완료 | 작품 상태, 탐지 기록·검토, 사건 생성·진행 |
| 도메인 | 완료 | Work, Detection, RightsCase 모델과 상태 규칙 |
| 저장소 | 완료 | PostgreSQL 어댑터, 마이그레이션, 인메모리 폴백 |
| 워커 | 골격 | 작업 핸들러 등록·라우팅·오류 처리 |
| 스케줄러 | 골격 | 정기 작업 메시지 생성 |
| 공통 계약 | 완료 | API DTO, 상태값, 오류, 작업 메시지 |
| PostgreSQL | 완료 | 작품·탐지·사건·타임라인 영속화와 통합 테스트 |
| Vault | 예정 | 서명 업로드, 격리, 해시, 파생본 |
| Monitoring | 부분 구현 | 정규화·중복 제거·판정 완료, 실제 공급자 연동 예정 |
| Case | 부분 구현 | 전환·상태·타임라인 완료, 증거·승인·발송 예정 |
| Licensing | 예정 | 구조화된 조건·문서 |
| 인증 | 예정 | 관리형 OIDC와 구성원 권한 |
| 감사·알림 | 예정 | 감사 이벤트, 앱·이메일 알림 |

## 3. 구현된 흐름

```mermaid
sequenceDiagram
    actor User as 사용자
    participant Web as Next.js 웹
    participant API as Fastify API
    participant Domain as Domain Services
    participant Repo as Repository Port
    participant Store as Memory or PostgreSQL

    User->>Web: 작품명과 설명 입력
    Web->>API: POST /v1/works
    API->>API: 작업공간 헤더·요청 검증
    API->>Domain: 작품 생성
    Domain->>Domain: 제목 정규화·Draft 상태
    Domain->>Repo: 작업공간별 저장
    Repo->>Store: 선택된 어댑터로 저장
    Store-->>API: 저장 완료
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

스키마 상세: [데이터베이스 스키마](./database-schema.md)

## 4. API 구현 현황

모든 `/v1` 업무 API는 `x-workspace-id` 헤더가 필요하다. `/health`와 `/v1/system/capabilities`는 시스템 API이므로 작업공간 헤더를 요구하지 않는다.

| 메서드 | 경로 | 상태 | 역할 |
| --- | --- | --- | --- |
| `GET` | `/health` | 완료 | API 상태와 버전 |
| `GET` | `/v1/system/capabilities` | 완료 | 모듈 구현 상태 |
| `GET` | `/v1/works` | 완료 | 작업공간 작품 목록 |
| `POST` | `/v1/works` | 완료 | Draft 작품 생성 |
| `PATCH` | `/v1/works/{workId}/status` | 완료 | 작품 활성·보관 |
| `GET` | `/v1/detections` | 완료 | 전체 또는 작품별 탐지 결과 |
| `POST` | `/v1/detections` | 완료 | 공급자 결과 기록·중복 병합 |
| `PATCH` | `/v1/detections/{detectionId}/review` | 완료 | 사용자 판정과 메모 |
| `GET` | `/v1/cases` | 완료 | 사건과 타임라인 목록 |
| `POST` | `/v1/cases` | 완료 | 의심 탐지를 사건으로 전환 |
| `PATCH` | `/v1/cases/{caseId}/status` | 완료 | 사건 상태 변경 |

아직 없는 API:

- 단일 작품·탐지·사건 상세 조회
- 커서 기반 실제 페이지네이션
- 업로드 세션·파일·버전
- 모니터링 정책과 실행 이력
- 사건 증거·승인·대응 문서
- 라이선스·문서·내보내기·삭제 요청
- Workspace·Membership·인증 세션

## 5. 영속화 모드

| 조건 | 저장소 | 용도 | 데이터 유지 |
| --- | --- | --- | --- |
| `DATABASE_URL` 없음 | 인메모리 | 빠른 개발, API 단위 테스트 | 프로세스 재시작 시 초기화 |
| `DATABASE_URL` 있음 | PostgreSQL | 로컬 통합, 배포 환경 | API 재시작 후 유지 |

PostgreSQL 모드에서는 API 시작 전에 미적용 마이그레이션을 자동 실행한다. 마이그레이션만 별도로 실행하는 `pnpm db:migrate` 명령도 제공한다.

## 6. 모듈 경계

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

### 6.1 주요 코드 위치

| 영역 | 위치 |
| --- | --- |
| API 조립·수명주기 | `apps/api/src/server.ts`, `apps/api/src/main.ts` |
| API 업무 라우트 | `apps/api/src/modules/` |
| 공통 계약 | `packages/contracts/src/index.ts` |
| 도메인 모델 | `packages/domain/src/model/` |
| 유스케이스 서비스 | `packages/domain/src/services/` |
| 저장소 포트 | `packages/domain/src/ports/` |
| 인메모리 어댑터 | `packages/infrastructure/src/memory/` |
| PostgreSQL 어댑터 | `packages/infrastructure/src/postgres/` |
| 웹 대시보드 | `apps/web/app/` |
| 워커·스케줄러 | `apps/worker/`, `apps/scheduler/` |

## 7. 검증

| 검증 | 결과 | 포함 범위 |
| --- | --- | --- |
| `pnpm typecheck` | 통과 | 전체 7개 workspace 프로젝트 |
| `pnpm test` | 14개 통과 | Domain, Memory, API, Worker |
| `pnpm build` | 통과 | Next.js 프로덕션 빌드와 전체 TypeScript 빌드 |
| `pnpm test:postgres` | 1개 통과 | 실제 PostgreSQL 핵심 흐름 |
| API 스모크 테스트 | 통과 | 생성·활성화·탐지·판정·사건·상태 |
| 재시작 영속성 | 통과 | API 재시작 후 작품·탐지·사건·타임라인 재조회 |

주요 자동 검증:

- Work 생성·정규화·상태 전이
- 탐지 URL 정규화와 비 HTTP URL 거부
- 반복 탐지 병합과 일치 유형 강화
- 활성 작품 모니터링 제한
- 사용자 의심 판정 전 사건 생성 차단
- 탐지당 사건 멱등 생성
- 사건 허용 상태 전이와 안전하지 않은 건너뛰기 차단
- 작업공간 저장소 격리
- API 필수 작업공간 헤더와 전체 핵심 흐름
- PostgreSQL 마이그레이션과 타임라인 재구성

## 8. 의도적으로 남겨둔 경계

### 저장소

API는 저장소 인터페이스만 사용한다. `DATABASE_URL`이 있으면 PostgreSQL 어댑터를, 없으면 인메모리 어댑터를 조립하므로 도메인 서비스와 API 계약이 유지된다.

현재 PostgreSQL 유일성 제약은 중복 데이터를 막지만, 동시에 같은 신규 탐지가 들어오는 경쟁 상황을 성공 응답까지 원자적으로 병합하는 처리는 남아 있다.

### 작업 큐

워커와 스케줄러는 작업 메시지 계약과 런타임 경계를 먼저 정의했다. 현재 인메모리 큐는 프로세스 사이를 연결하지 않으며, 실제 배포에서는 SQS 등의 관리형 큐 어댑터로 교체한다.

### 인증

현재는 `x-workspace-id` 헤더로 테넌트 경계를 명시한다. 이는 개발용 임시 방식이며, 다음 단계에서 OIDC 토큰의 사용자·구성원 정보로 서버가 작업공간 권한을 결정해야 한다.

### 파일

원본 업로드 API는 아직 제공하지 않는다. 인증과 저장 정책이 확정된 후 서명 URL, 격리 저장소, 악성 파일 검사와 서버 기준 SHA-256을 함께 구현한다.

### UI

대시보드는 작품 생성과 작품·탐지·사건 현황을 표시한다. 작품 활성화, 탐지 판정, 사건 생성·상태 변경은 현재 API에서 동작하지만 전용 사용자 화면은 아직 없다.

## 9. 다음 마일스톤

`Transactional Messaging & Identity`를 다음 마일스톤으로 권장한다.

1. 트랜잭션 Outbox와 발행 워커
2. 관리형 작업 큐 어댑터
3. OIDC 인증 미들웨어
4. Workspace·Membership 모델
5. PostgreSQL RLS 또는 동등한 방어 계층
6. 저장소 권한·백업·복구 테스트

그다음 `Vault & Monitoring Integration`에서 원본 업로드, 서버 기준 해시, 공개용 파생본과 실제 이미지 탐지 공급자를 연결한다.

## 10. 관련 문서

- [제품 기획안](./artist-guild-product-plan.md)
- [시스템 아키텍처](./system-architecture.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [데이터베이스 스키마](./database-schema.md)
