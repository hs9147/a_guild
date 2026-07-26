# Artist Guild 구현 현황

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.7 |
| 기준일 | 2026-07-26 |
| 제품 단계 | Core MVP 1차 구현 |
| 구현 상태 | 핵심 권리 흐름, Identity, Vault 격리·해시와 이벤트 메시징 동작 |
| 아키텍처 | 모듈형 모놀리스 + 비동기 워커 |

## 1. 요약

현재 구현은 다음 흐름을 실행 가능한 코드와 API로 제공한다.

> 작품 생성 → 원본 업로드·격리·해시 → 작품 활성화 → 탐지 결과 정규화·중복 제거 → 사용자 판정 → 사건 생성 → 이벤트 발행

`DATABASE_URL`을 설정하면 PostgreSQL에 업무·Vault 상태가 보존되고, 설정하지 않으면 인메모리 저장소로 실행된다. OIDC를 설정하면 Workspace Membership과 역할을 검증한다. S3 설정 시 원본을 직접 업로드하고 실제 저장 바이트의 SHA-256을 계산한다. 악성 파일 검사·파생본, 실제 탐지 공급자, 외부 발송과 라이선스는 아직 구현되지 않았다.

### 1.1 구현 규모

| 항목 | 현재 수량 |
| --- | ---: |
| 실행 애플리케이션 | 4개: Web, API, Worker, Scheduler |
| 공통 패키지 | 3개: Contracts, Domain, Infrastructure |
| HTTP API | 19개: 시스템 2개, Identity 4개, Vault 4개, 업무 9개 |
| 핵심 도메인 모델 | 5개: Workspace, Work, VaultFile, Detection, RightsCase |
| PostgreSQL 테이블 | Identity·업무·Vault·Outbox·Inbox 9개 + 마이그레이션 이력 1개 |
| 마이그레이션 | 8개 |
| 기본 자동 테스트 | 37개 통과 |
| PostgreSQL 통합 테스트 | 6개 통과 |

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
| API | 완료 | Identity, Vault 업로드, 작품·탐지·사건 흐름 |
| 도메인 | 완료 | Workspace 역할, Work, VaultFile, Detection, RightsCase 규칙 |
| 저장소 | 완료 | PostgreSQL 어댑터, 마이그레이션, 인메모리 폴백 |
| 워커 | 부분 구현 | Outbox 발행, SQS long polling·삭제와 Inbox 멱등 소비 |
| 스케줄러 | 골격 | 정기 작업 메시지 생성 |
| 공통 계약 | 완료 | API DTO, 상태값, 오류, 작업 메시지 |
| PostgreSQL | 완료 | Identity·업무·Vault·Outbox 영속화, RLS와 통합 테스트 |
| 비동기 이벤트 | 부분 구현 | 원자 저장, SQS·DLQ, 발행·소비와 완료 중복 제거; 업무별 handler 예정 |
| Vault | 부분 구현 | 서명 PUT, 격리, 서버 해시 완료; 검사·파생본 예정 |
| Monitoring | 부분 구현 | 정규화·중복 제거·판정 완료, 실제 공급자 연동 예정 |
| Case | 부분 구현 | 전환·상태·타임라인 완료, 증거·승인·발송 예정 |
| Licensing | 예정 | 구조화된 조건·문서 |
| 인증 | 완료 | OIDC JWT 검증, Workspace Membership, RBAC와 운영 fail-closed |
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
    API->>API: OIDC·Membership·역할 검증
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

이벤트 발행 상세: [Transactional Outbox](./transactional-outbox.md)

Vault 상세: [Vault 업로드·무결성](./vault-upload.md)

## 4. API 구현 현황

모든 `/v1` 업무 API는 `x-workspace-id` 헤더가 필요하다. `/health`와 `/v1/system/capabilities`는 시스템 API이므로 작업공간 헤더를 요구하지 않는다.

OIDC 설정이 있으면 업무 API에 `Authorization: Bearer ...`도 필요하다. Workspace 목록·생성 API는 인증 주체를 기준으로 하므로 `x-workspace-id`를 받지 않는다.

| 메서드 | 경로 | 상태 | 역할 |
| --- | --- | --- | --- |
| `GET` | `/health` | 완료 | API 상태와 버전 |
| `GET` | `/v1/system/capabilities` | 완료 | 모듈 구현 상태 |
| `GET` | `/v1/workspaces` | 완료 | 내 작업공간과 역할 목록 |
| `POST` | `/v1/workspaces` | 완료 | 작업공간과 Owner 멤버십 생성 |
| `GET` | `/v1/workspaces/{workspaceId}/memberships` | 완료 | Owner·Admin 멤버 목록 |
| `PUT` | `/v1/workspaces/{workspaceId}/memberships/{subject}` | 완료 | 멤버 역할 추가·변경 |
| `GET` | `/v1/works` | 완료 | 작업공간 작품 목록 |
| `POST` | `/v1/works` | 완료 | Draft 작품 생성 |
| `PATCH` | `/v1/works/{workId}/status` | 완료 | 작품 활성·보관 |
| `POST` | `/v1/works/{workId}/uploads` | 완료 | 파일 버전·단기 업로드 세션 |
| `PUT` | `/v1/vault/uploads/{fileId}/content` | 개발 전용 | 인메모리 바이너리 업로드 |
| `POST` | `/v1/vault/uploads/{fileId}/complete` | 완료 | 실제 객체 SHA-256·격리 상태 |
| `GET` | `/v1/works/{workId}/files` | 완료 | 파일 버전·해시·처리 상태 |
| `GET` | `/v1/detections` | 완료 | 전체 또는 작품별 탐지 결과 |
| `POST` | `/v1/detections` | 완료 | 공급자 결과 기록·중복 병합 |
| `PATCH` | `/v1/detections/{detectionId}/review` | 완료 | 사용자 판정과 메모 |
| `GET` | `/v1/cases` | 완료 | 사건과 타임라인 목록 |
| `POST` | `/v1/cases` | 완료 | 의심 탐지를 사건으로 전환 |
| `PATCH` | `/v1/cases/{caseId}/status` | 완료 | 사건 상태 변경 |

아직 없는 API:

- 단일 작품·탐지·사건 상세 조회
- 커서 기반 실제 페이지네이션
- 다운로드, 삭제와 파일 보존 정책 API
- 악성 파일 검사와 공개 파생본 처리 API
- 모니터링 정책과 실행 이력
- 사건 증거·승인·대응 문서
- 라이선스·문서·내보내기·삭제 요청
- 멤버 초대·삭제, Owner 이전과 강화 인증 세션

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
    Worker --> Domain
    Worker --> Infra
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
| `pnpm test` | 37개 통과 | Domain, Identity, Vault, API, Worker, S3·SQS 어댑터 |
| `pnpm build` | 통과 | Next.js 프로덕션 빌드와 전체 TypeScript 빌드 |
| `pnpm test:postgres` | 6개 통과 | 핵심 흐름·Identity·Vault·메시징·RLS |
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
- OIDC 서명·issuer·audience 검증과 Bearer 누락 차단
- Owner·Admin·Editor·Viewer·Support 권한 규칙
- Workspace·Membership 생성·조회와 역할 변경
- Vault 파일명 정규화, 내부 object key 비노출과 상태 전이
- 인메모리 직접 업로드·완료·서버 SHA-256·목록 API
- S3 KMS·checksum 서명, streaming hash와 404 처리
- PostgreSQL 마이그레이션과 타임라인 재구성
- Outbox claim, 성공 완료와 실패 지수 백오프
- 업무 데이터와 핵심 이벤트의 원자 저장·발행
- Outbox 저장 실패 시 업무 레코드까지 전체 롤백
- 표준·FIFO SQS 메시지 계약과 오류 재시도 연결
- SQS 성공·완료 중복 삭제와 실패·처리 중 메시지 잔류
- 소비자별 동일 이벤트 handler 1회 실행
- PostgreSQL 업무·Vault RLS 교차 작업공간 조회·수정 차단

## 8. 의도적으로 남겨둔 경계

### 저장소

API는 저장소 인터페이스만 사용한다. `DATABASE_URL`이 있으면 PostgreSQL 어댑터를, 없으면 인메모리 어댑터를 조립하므로 도메인 서비스와 API 계약이 유지된다.

현재 PostgreSQL 유일성 제약은 중복 데이터를 막지만, 동시에 같은 신규 탐지가 들어오는 경쟁 상황을 성공 응답까지 원자적으로 병합하는 처리는 남아 있다.

### 작업 큐

Worker는 PostgreSQL Outbox를 polling하고 로컬에서는 JSON Lines, `OUTBOX_QUEUE_URL`이 있으면 SQS로 발행한다. `INBOX_QUEUE_URL`이 있으면 long polling으로 메시지를 받아 consumer receipt를 claim하고, 성공 또는 완료 중복만 삭제한다. 표준 SQS queue와 DLQ CloudFormation도 제공한다. 현재 통합 이벤트 handler는 구조화 로그 경계이며 실제 후속 업무 handler는 남아 있다. 스케줄러의 인메모리 큐도 프로세스 사이를 연결하지 않는다.

### 인증

OIDC 모드에서는 서명·issuer·audience가 검증된 토큰의 `sub`로 Workspace Membership을 찾고 역할 권한을 검사한다. `x-workspace-id`는 선택한 작업공간을 전달할 뿐 권한의 근거가 아니다. OIDC 설정이 없는 비운영 환경만 기존 헤더 기반 개발 모드로 실행한다.

PostgreSQL 업무 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다. 운영 연결 계정은 superuser나 `BYPASSRLS` 역할이면 안 된다.

### 파일

원본·공개 파일은 무작위 격리 key로 직접 업로드하고 완료 시 저장소에서 다시 읽어 SHA-256을 계산한다. client checksum, 선언 크기와 Content-Type이 다르면 거부한다. S3 bucket은 KMS·버전 관리·공개 차단·수명주기 CloudFormation을 제공한다.

현재 정상 완료 상태는 `quarantined`다. 실제 파일 signature와 악성 여부를 확인하고 공개용 파생본을 만든 뒤 `available`로 전환하는 워커가 다음 구현 범위다.

### UI

대시보드는 작품 생성과 작품·탐지·사건 현황을 표시한다. 작품 활성화, 탐지 판정, 사건 생성·상태 변경은 현재 API에서 동작하지만 전용 사용자 화면은 아직 없다.

## 9. 다음 마일스톤

`Vault Processing & Monitoring Adapter`를 다음 마일스톤으로 권장한다.

1. magic bytes·실제 MIME 판별
2. 악성 파일 검사와 재시도
3. 공개용 파생본과 `available` 전환
4. 실제 이미지 탐지 공급자 어댑터
5. 허용 목록과 탐지 결과 자동 분류
6. 업무별 handler와 운영 메트릭

데이터베이스 런타임 역할 자동 구성, 백업·복구와 권한 회귀 테스트는 배포 기반 작업과 함께 진행한다.

## 10. 관련 문서

- [제품 기획안](./artist-guild-product-plan.md)
- [시스템 아키텍처](./system-architecture.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [데이터베이스 스키마](./database-schema.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./vault-upload.md)
