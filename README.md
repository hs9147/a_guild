# Artist Guild

상업 일러스트레이터의 작품 원본, 창작 이력, 무단 사용 탐지, 사건 대응과 라이선스를 연결하기 위한 MVP 모노레포입니다.

## 현재 구현

- Next.js 기반 웹 대시보드
- Fastify 기반 REST API
- 작업공간별 작품 생성·조회·상태 관리
- 탐지 URL 정규화, 반복 결과 중복 제거와 사용자 판정
- 무단 사용 의심 결과의 사건 전환과 상태 타임라인
- 작품·탐지·사건 도메인과 저장소 포트
- 메모리 기반 개발용 작품·탐지·사건 저장소
- 비동기 워커 런타임과 작업 핸들러
- 스케줄러 프로세스 골격
- 공통 API 계약
- 타입 검사, 단위·통합 테스트와 프로덕션 빌드

현재 작품 데이터는 메모리에 저장되므로 API를 재시작하면 초기화됩니다. PostgreSQL, 객체 저장소와 실제 작업 큐 연결은 다음 구현 단계입니다.

## 실행

### 요구사항

- Node.js 24 이상
- pnpm 11 이상

### 설치

```bash
pnpm install
```

### 개발 서버

API와 웹을 함께 실행합니다.

```bash
pnpm dev
```

- 웹: `http://127.0.0.1:3000`
- API 상태: `http://127.0.0.1:4000/health`

워커와 스케줄러까지 함께 확인하려면 다음 명령을 사용합니다.

```bash
pnpm dev:all
```

### 검증

```bash
pnpm typecheck
pnpm test
pnpm build
```

### 로컬 PostgreSQL

PostgreSQL은 아직 애플리케이션에 연결되지 않았으며 다음 어댑터 구현을 위한 개발 환경으로 제공됩니다.

```bash
docker compose up -d postgres
```

## API 예시

작업공간 헤더는 모든 업무 API에서 필수입니다.

```bash
curl -H 'x-workspace-id: local-workspace' \
  http://127.0.0.1:4000/v1/works
```

```bash
curl -X POST \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"title":"봄의 초상","description":"첫 등록 작품"}' \
  http://127.0.0.1:4000/v1/works
```

작품을 활성화한 후 탐지 결과를 기록하고 검토할 수 있습니다.

```bash
curl -X PATCH \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"status":"active"}' \
  http://127.0.0.1:4000/v1/works/{workId}/status
```

```bash
curl -X POST \
  -H 'content-type: application/json' \
  -H 'x-workspace-id: local-workspace' \
  --data '{"workId":"{workId}","provider":"provider-a","sourceUrl":"https://example.com/use","matchType":"similar"}' \
  http://127.0.0.1:4000/v1/detections
```

## 저장소 구조

```text
apps/
├── api/          REST API와 모듈 조립
├── web/          사용자 웹 애플리케이션
├── worker/       비동기 작업 런타임
└── scheduler/    정기 작업 생성

packages/
├── contracts/       API·작업 메시지 계약
├── domain/          작품·탐지·사건 모델, 서비스와 포트
└── infrastructure/  개발용 인메모리 어댑터

docs/
├── artist-guild-product-plan.md
├── solution-proposal.md
├── system-architecture.md
├── core-rights-workflow.md
└── implementation-skeleton.md
```

## 다음 구현 순서

1. PostgreSQL 저장소와 마이그레이션
2. OIDC 인증 및 작업공간 구성원 권한
3. 서명 URL 기반 원본 업로드와 격리 검사
4. 관리형 큐 어댑터와 트랜잭션 Outbox
5. 이미지 탐지 공급자 어댑터
6. 허용 목록·증거 패키지·라이선스 도메인

## 문서

- [제품 기획안](./docs/artist-guild-product-plan.md)
- [솔루션 제안서](./docs/solution-proposal.md)
- [시스템 아키텍처](./docs/system-architecture.md)
- [핵심 권리 관리 흐름](./docs/core-rights-workflow.md)
- [기본 골격 구현 현황](./docs/implementation-skeleton.md)
