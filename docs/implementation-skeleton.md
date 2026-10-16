# Artist Guild 구현 현황

2026-10-03 변경: 독립형 창작 기본, 작품 매체·참여 크레딧·웹 창작/공개 이력 편집과 리비전 조회를 추가했다. 새 작품은 이미지 모니터링 기본 끔이며 웹 업로드는 기본 비공개다. Migration `080_work_media_credits`가 필요하다. 오디오/영상 파일 처리와 새 의뢰 절차는 추가하지 않았다. 아래 수량·테스트 수는 2026-08-24 스냅샷이며 이번 검증 결과는 [구현 계획](independent-media-artists-plan.md)을 참조한다.

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.91 |
| 기준일 | 2026-08-24 |
| 제품 단계 | Core MVP 1차 구현 |
| 구현 상태 | 핵심 권리 흐름, Identity, Vault 검사·불변 source·raster 파생본과 이벤트 메시징 동작 |
| 아키텍처 | 모듈형 모놀리스 + 비동기 워커 |

## 1. 요약

현재 구현은 다음 흐름을 실행 가능한 코드와 API로 제공한다.

> 인증 주체와 창작 출처를 가진 작품 생성·리비전 → 원본 업로드·격리·해시·악성·형식 검사 → 불변 source·공개 범위가 적용된 파생본 → 작품 활성화 → 라이선스 발급·불변 PDF·구매자 제한 클릭랩 또는 외부 전자서명 수락·불변 갱신 → 만료 예정 인앱·이메일 알림 → 탐지 결과 정규화·중복 제거·허용 판정 → 구성원별 신규 탐지 인앱·이메일 알림 → 사용자 판정 → 사건 생성 → 공개 URL HTTP snapshot·격리 browser screenshot·사용자 증거 첨부 → 서명 manifest·PDF 증거 패키지 → 이벤트 발행

`DATABASE_URL`을 설정하면 PostgreSQL에 작품 생성 주체·사용자 창작/공개 시각·공개 URL과 추가 전용 메타데이터 리비전, Vault·라이선스 갱신 체인·발급 문서·구매자 클릭랩·외부 전자서명 증적·알림 설정·인앱/이메일 전달 원장·캡처·사용자 증거 첨부·대응 문서 리비전·발송/수신·증거 패키지·감사 export·작업공간 삭제 원장이 보존되고, 설정하지 않으면 인메모리 저장소로 실행된다. 작품 출처 이력은 JSON·CSV·PDF 증거 패키지에 포함된다. 라이선스 PDF는 발급 시점의 라이선스·작품 스냅샷, 렌더러 버전과 SHA-256을 고정하고 다운로드마다 동일 출력인지 검증한다. 구매자 제한 세션은 원문 토큰 대신 해시를 저장하고 정확한 `issued` 스냅샷·동의 버전·서명자·시각·요청 환경의 증적 해시와 라이선스 수락을 원자 저장한다. 외부 전자서명은 정확한 PDF를 공급자 호출 전에 WORM 보관하고 멱등 공급자 봉투를 생성하며, generic HMAC 또는 DocuSign Connect 원문 HMAC callback의 완료 PDF·인증서를 고정 REST 경로에서 조회해 해시 검증·WORM 보관한 뒤 증명 원장과 조건부 라이선스 수락을 원자 저장한다. 인증된 산출물 다운로드는 Object Lock·metadata·전체 SHA-256을 다시 검증하고 원문 주체를 해시한 감사 이벤트를 남긴다. 작업공간 삭제는 Owner 확인과 7일 유예, 계약·증거 보존 예외를 적용하고 저장소별 객체 삭제를 재시작 가능한 원장으로 처리한다. 사건 대응은 초안과 승인 리비전을 보존하고, 승인 리비전만 멱등 발송 경계에 전달하며 공급자 message ID·전달/반송/실패와 외부 수신 응답을 기록한다. 검증 완료 사건 첨부는 다운로드 직전 전체 객체 무결성을 다시 확인하고 기본 5분 승인 URL로만 원본을 제공한다. browser screenshot은 SSRF 검증을 통과한 HTML만 JavaScript·service worker·network가 차단된 non-root Chromium container에서 PNG로 렌더링한다. 알림 이메일은 HTTPS JSON 공급자를 명시적으로 설정한 경우에만 Worker가 전달한다. 사건에서는 이 기록까지 Ed25519 또는 레거시 HMAC으로 서명한 불변 manifest와 JSON·CSV·A4 PDF로 내려받고, 공개 JWK·stateless 검증 API로 외부 검증을 지원한다. 대응 연락은 운영 HTTPS·Bearer 인증·회전 secret·멱등 키를 강제하는 JSON 공급자 어댑터로 제출한다.

모니터링 공급자 호출은 adapter가 보고한 외부 요청 ID를 성공·실패 원장에 보존할 수 있고, Google Vision에는 내부 호출 ID를 감사 상관 header로 전달한다. 최초 청구 대조는 리비전 1로 고정하며 잘못된 값은 멱등 키·정정 사유·수행자·직전 레코드를 가진 추가 전용 리비전으로만 바로잡는다. 정규화 청구 export는 원본·canonical hash와 행별 exact request-ID 매칭 판단을 불변 저장하고 1:1인 경우만 검토용 `billed` payload를 추천한다. Scheduler는 DB의 다중 작업공간·공급자 설정을 결정적 기간으로 분산 claim하고, secret 참조와 endpoint 허용 정책을 통과한 HTTPS JSON adapter를 호출해 실제 원문 hash·checksum·암호화 S3 object와 실패 이력을 보관한다. 호출 목록과 비용 요약은 최신 리비전만 현재값으로 사용하고 전체 과거값은 별도 이력 API로 조회한다.

신청자는 명시적 동의로 지정한 ANS 심사자에게 변경 불가 생성 주체·서버 등록 시각·신청자가 남긴 추가 전용 리비전, 라이선스 수락과 외부 전자서명 완료 사실만 동결해 공개할 수 있다. 사용자 주장인 `authoredAt`·`firstPublishedAt`·`publicationUrls`, 원본 업무 ID와 다른 구성원 주체는 presenter와 PostgreSQL CHECK에서 배제한다. 심사자는 자신의 OIDC 신원과 별도 token을 모두 증명해야 하며 신청자는 추가 전용 철회 원장을 남길 수 있다. society Directory는 `name`·`orgRef`·`profileRef` 색인만 소유하고 프로필 본문은 a_guild가 소유한다.

캡처 운영 상태는 작업공간별 대기·최근 성공/실패·최고 지연뿐 아니라 전역 고아 객체 정리의 최신 성공/실패도 결합한다. 최신 정리가 실패한 동안 `critical`과 안정적인 원인 코드를 유지하고 다음 성공 실행에서 해소한다. 웹 운영 작업대는 내부 key·오류 원문 없이 처리 지표, 정리 결과와 경보 이유를 표시한다.

### 1.1 구현 규모

| 항목 | 현재 수량 |
| --- | ---: |
| 실행 애플리케이션 | 7개: Web, API, Worker, Scheduler, PDF Sandbox, Image Sandbox, Browser Sandbox |
| 공통 패키지 | 3개: Contracts, Domain, Infrastructure |
| HTTP API | 143개: 강화 인증 세션·직접/이메일 멤버 초대·전달 재시도·삭제·Owner 이전·Support 임시 접근·보존 정책 승인 원장, 작품별 모니터링 활성·주기, Free 구독·사용량·유료 리비전·공급자 webhook, 신청자 활동 사실 발급·목록·지정 심사자 조회·철회, 사건 상대방·종료 기록, 원본 포함 증거 ZIP·Ed25519 공개키/검증, Vault 공개 범위·파생본 단기 대상·재처리 요청, 관리자 승인 로그인 캡처와 artifact 다운로드, 감사·데이터 export, 이벤트·캡처·KMS/TSA 처리 상태·Prometheus metric과 결과·수신 공급자 webhook 포함 |
| 도메인 모델 모듈 | 21개: LicenseSignatureEnvelope 포함 |
| PostgreSQL 테이블 | 업무·Identity·이메일 초대·전달·Support 접근·보존 정책·Vault·Licensing·Notification·Capture·Evidence·Billing·Subscription·Delivery·Deletion·Audit·Event Operations·Activity Disclosure 58개 + 마이그레이션 이력 1개 |
| 마이그레이션 | 78개 |
| 기본 자동 테스트 | 400개 통과 |
| PostgreSQL 통합 테스트 | migration 078 새 DB, RFC 3161·CRL 상태 원문 JSONB round trip, 이메일 초대 재시도·불변성, 공급자 수신 RFC822 SHA 증명·첨부 연결·멱등성, Ed25519 round trip, runtime 최소 권한, 캡처 artifact·고아 정리, 동시 탐지 병합, Free 한도, 구독 webhook, 상태 SQL 우회 차단, 32개 통과 |

## 2. 구현 범위

상태 기준:

- **완료:** 현재 범위에서 실행·검증됨
- **부분 구현:** 핵심 일부는 동작하지만 사용자 흐름 또는 외부 연동이 남음
- **골격:** 프로세스와 확장 경계만 존재
- **예정:** 아직 코드가 없음

| 영역 | 상태 | 구현 내용 |
| --- | --- | --- |
| 모노레포 | 완료 | pnpm workspace, 공통 TypeScript 설정 |
| 웹 | 완료 | 반응형 대시보드, 구독 플랜·리비전·작품/저장량/월 탐지 사용률과 entitlement 기반 작품 폼, 작품 생성·목록, 브라우저 SHA-256 원본 직접 업로드·공개 범위·처리 상태, 탐지 판정·사건 전환/상태·라이선스 상태, 알림 설정/읽음, 감사·전체 데이터 다운로드와 OIDC 세션 토큰 경계 |
| API | 완료 | Identity, Vault 업로드, 작품·탐지·사건·라이선스·증거 패키지 핵심 흐름 |
| 도메인 | 완료 | Workspace 역할, Work 생성 출처·AI 자기신고·메타데이터 리비전, VaultFile, Detection, RightsCase, CaseCapture, CaseEvidenceAttachment, CaseResponse, License, LicenseDocument, EvidencePackage 규칙 |
| 저장소 | 완료 | PostgreSQL 어댑터, 마이그레이션, 인메모리 폴백 |
| 워커 | 부분 구현 | Outbox·Inbox·Job SQS, Vault·사건 첨부 악성/형식 검사, publication·Google Vision 최초·주기 탐지, 신규 탐지의 구성원별 멱등 알림, SSRF 제한 HTTP snapshot·격리 browser screenshot, lease·backoff 이메일 전달과 verified/validated backfill |
| PDF Sandbox | 완료 | streaming HTTP 계약, PDF.js 자식 격리, 제한 gateway와 container 자원·권한·network 경계 |
| Image Sandbox | 완료 | Sharp raster·PDF.js 첫 페이지·제한 PSD composite streaming 계약, 메타데이터 제거 WebP 변환, 제한 gateway와 container 자원·권한·network 경계 |
| Browser Sandbox | 완료 | 안전하게 선취한 HTML만 JavaScript·service worker·network 없이 Chromium PNG로 렌더링, 인증 gateway와 입력·출력·시간·크기·동시성·공식 seccomp container 경계 |
| 스케줄러 | 부분 구현 | PostgreSQL 주기 탐지·라이선스 만료 후보 조회, 탐지 SQS 발행·멱등 알림 생성, 다중 target 청구 export, 작업공간 삭제·AWS Backup 만료 증명·법적 보존 만료 파기의 분산 claim·lease·실패 재시도 |
| 공통 계약 | 완료 | API DTO, 상태값, 오류, 작업 메시지 |
| PostgreSQL | 완료 | Identity·업무·Vault·Licensing·Capture·Evidence·Outbox·탐지 실행 ledger, 작품 허용 상태 전이와 사건 현재 상태·추가 전용 타임라인의 deferred 일치 검증, FORCE RLS, migration/runtime/component 역할 분리, SHA-256 논리 백업·빈 DB 복구 자동 검증 |
| Data lifecycle | 완료 | Owner 확인, 7일 유예, 계약·증거·전자서명 WORM 보존 예외, 분산 due claim, S3 전체 version·delete marker 파기, 비보존 행·Membership 정리, AWS Backup 복구 지점 만료 증명, 승인 정책 기반 보존 예외 최종 파기와 불변 원장 |
| 비동기 이벤트 | 부분 구현 | 원자 저장, SQS·DLQ, 완료 중복 제거와 Vault handler, 발행/처리 완료 제한 보존 배치·불변 원장·backlog/지연/실패 경보 완료; 추가 업무 handler 예정 |
| Vault | 부분 구현 | 브라우저 Web Crypto SHA-256·작품별 source 업로드 UI, 서명 PUT, 해시·ClamAV·6개 형식 제한 파서, 불변 source와 JPEG·PNG·WebP·TIFF·PDF·지원 PSD 파생본, 파일별 `private`·`monitoring`·`public` 범위와 무결성 재검증 단기 공개 대상 완료 |
| Monitoring | 부분 구현 | Google Vision, 공개 파생본, 작품별 활성·60~43,200분 주기와 감사, dedupe key별 원자 탐지 upsert, 실행·공급자 요청 단위 ledger, 단가 스냅샷·추정 비용, 불변 청구 대조·정정, 정규화 export hash·행·exact request-ID 추천, 다중 target 설정·secret 참조·분산 claim/lease·실패 이력·checksum/KMS 원문 보관, 주기 scheduler, 허용 목록·유효 라이선스 도메인 승인 완료 |
| Subscription | 부분 구현 | Free 자동 entitlement, 작품 3개·1GiB·월 30회·최소 일일 탐지 한도, 실사용량·리비전 API, 공급자 중립 HMAC과 Stripe raw-body `v1` signature·price/metadata/status adapter, secret rotation, 멱등·stale·ignored 이벤트, PostgreSQL 불변 리비전과 `subscription.changed` 원자 Outbox 완료; 실제 Stripe 계정 sandbox 계약 테스트 예정 |
| Case | 완료 | 전환·추가 전용 타임라인과 PostgreSQL 우회 차단, 상대방/플랫폼 연락처, 불변 종료 사유·결과, 공개·승인 로그인 캡처 artifact, 사용자·공급자 수신 증거, 대응 리비전·승인·공급자 발송·HMAC webhook·제한 MIME parser·RFC822 원본 증명·첨부 격리 원장 |
| Evidence | 완료 | 작품 출처·캡처 artifact·검증 첨부·대응 발송/수신 origin·공급자 원본 SHA 증명, AWS KMS/로컬 Ed25519·HMAC 과도기 키링, nonce·체인 검증 RFC 3161 TSA와 signer CRL/OCSP 상태 증명, 공개 JWK·stateless 검증, 불변 PostgreSQL·RLS, JSON·CSV·한글 A4 PDF와 Vault·첨부·캡처·RFC822·TSA 원문 포함 streaming ZIP |
| Licensing | 부분 구현 | 조건·도메인 템플릿, 발급·수락·취소, 클릭랩, 불변 갱신·만료 알림·소급 판정·PDF, 공급자 중립 봉투와 선택형 DocuSign REST/Connect JSON SIM·원문 HMAC·account/custom-field/signer mapping·완료 산출물 고정 경로 조회, RS256 JWT grant·token cache/single-flight, AWS/runtime secret 참조·WORM 보존·검증 다운로드·원자 수락 완료; 실제 DocuSign sandbox 계정 계약 테스트 예정 |
| 인증 | 완료 | OIDC JWT, Workspace RBAC, IdP subject·이메일 토큰 초대(해시·만료·일치 이메일·원자 수락), Owner 승인 Support 임시 읽기 접근(만료·즉시 철회·Outbox), 멤버 삭제·원자 Owner 이전, `amr`·`auth_time` 5분 강화 인증과 운영 fail-closed |
| 감사·알림 | 완료 | Owner·Admin canonical NDJSON 감사 export·파일/payload SHA-256·불변 export 원장, 사용자별 만료·신규 탐지 채널 설정, 구성원별 멱등 인앱 원장·읽음, HTTP 이메일 공급자·lease·backoff 전달과 반응형 운영 UI |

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

파생본 상세: [Vault 불변 원본·공개 파생본](./vault-publication.md)

파일 공개 범위 상세: [Vault 파일별 공개 범위](./vault-file-visibility.md)

작품별 모니터링 설정: [작품별 모니터링 설정](./work-monitoring-configuration.md)

구독·사용량 상세: [구독 플랜·사용량 한도](./subscription-usage.md)

## 4. API 구현 현황

모든 `/v1` 작업공간 업무 API는 `x-workspace-id` 헤더가 필요하다. `/health`와 `/v1/system/capabilities`는 시스템 API이므로 작업공간 헤더를 요구하지 않는다. `/v1/activity-disclosures`는 인증된 신청자·심사자 subject 범위와 별도 token을 사용하고 각 작업공간의 원본 사실 수집만 내부 RLS 트랜잭션으로 수행하므로 작업공간 헤더를 받지 않는다. `/v1/public/license-acceptance-sessions/...`는 구매자 제한 bearer 토큰과 경로의 작업공간 ID를 사용하므로 Workspace 회원 헤더를 요구하지 않는다.

OIDC 설정이 있으면 업무 API에 `Authorization: Bearer ...`도 필요하다. Workspace 목록·생성 API는 인증 주체를 기준으로 하므로 `x-workspace-id`를 받지 않는다.

| 메서드 | 경로 | 상태 | 역할 |
| --- | --- | --- | --- |
| `GET` | `/health` | 완료 | API 상태와 버전 |
| `GET` | `/v1/system/capabilities` | 완료 | 모듈 구현 상태 |
| `POST` | `/v1/activity-disclosures` | 완료 | 신청자 명시적 동의로 지정 심사자용 최소 서버 사실 동결·token 1회 반환 |
| `GET` | `/v1/activity-disclosures` | 완료 | 신청자 자신의 공개 기록과 활성·만료·철회 상태 목록 |
| `GET` | `/v1/activity-disclosures/{disclosureId}` | 완료 | 지정 심사자 OIDC 신원·별도 token으로 동결 사실 조회 |
| `DELETE` | `/v1/activity-disclosures/{disclosureId}` | 완료 | 신청자의 추가 전용 공개 철회 |
| `GET` | `/v1/workspaces` | 완료 | 내 작업공간과 역할 목록 |
| `POST` | `/v1/workspaces` | 완료 | 작업공간과 Owner 멤버십 생성 |
| `GET` | `/v1/workspaces/{workspaceId}/memberships` | 완료 | Owner·Admin 멤버 목록 |
| `PUT` | `/v1/workspaces/{workspaceId}/memberships/{subject}` | 완료 | 멤버 역할 추가·변경 |
| `GET` | `/v1/works` | 완료 | 작업공간 작품 목록 |
| `POST` | `/v1/works` | 완료 | Draft 작품 생성 |
| `GET` | `/v1/works/{workId}` | 완료 | 작품 생성 출처·현재 메타데이터·전체 리비전 조회 |
| `PATCH` | `/v1/works/{workId}` | 완료 | 제목·설명·창작/공개 시각·공개 URL을 새 리비전으로 추가 |
| `PATCH` | `/v1/works/{workId}/status` | 완료 | 작품 활성·보관 |
| `PATCH` | `/v1/works/{workId}/monitoring` | 완료 | 작품별 모니터링 활성 여부·분 단위 주기와 변경 감사 |
| `GET` | `/v1/subscription` | 완료 | 현재 플랜·상태·한도와 작품·저장량·월간 탐지 실사용량 |
| `GET` | `/v1/subscription/revisions` | 완료 | Owner·Admin의 전체 구독 entitlement 리비전 조회 |
| `POST` | `/v1/webhooks/subscriptions/{provider}` | 완료 | HMAC·replay 검증, 공급자 이벤트 멱등·stale 기록과 구독 스냅샷 적용 |
| `POST` | `/v1/works/{workId}/uploads` | 완료 | 파일 버전·단기 업로드 세션 |
| `PATCH` | `/v1/vault/files/{fileId}/visibility` | 완료 | 파일의 비공개·모니터링·공개 범위 변경과 감사 이벤트 |
| `GET` | `/v1/public/vault-files/{workspaceId}/{fileId}/derivative` | 완료 | 공개 파생본 무결성 재검증 후 단기 GET 대상 발급 |
| `PUT` | `/v1/vault/uploads/{fileId}/content` | 개발 전용 | 인메모리 바이너리 업로드 |
| `POST` | `/v1/vault/uploads/{fileId}/complete` | 완료 | 실제 객체 SHA-256·격리 상태 |
| `GET` | `/v1/works/{workId}/files` | 완료 | 파일 버전·해시·처리 상태 |
| `GET` | `/v1/detections` | 완료 | 전체 또는 작품별 탐지 결과 |
| `GET` | `/v1/detections/{detectionId}` | 완료 | 작업공간 격리된 단일 탐지·판정 상세 |
| `POST` | `/v1/detections` | 완료 | 공급자 결과 기록·중복 병합 |
| `PATCH` | `/v1/detections/{detectionId}/review` | 완료 | 사용자 판정과 메모 |
| `GET` | `/v1/monitoring/allowlist` | 완료 | 작업공간 전체 또는 작품 적용 허용 도메인 |
| `POST` | `/v1/monitoring/allowlist` | 완료 | exact·하위 도메인 허용 규칙 생성 |
| `PATCH` | `/v1/monitoring/allowlist/{entryId}` | 완료 | 도메인·하위 도메인·작품 범위·메모 수정 |
| `POST` | `/v1/monitoring/allowlist/{entryId}/reclassify` | 완료 | 일치하는 pending 결과 원자적 소급 승인 |
| `DELETE` | `/v1/monitoring/allowlist/{entryId}` | 완료 | 허용 규칙 제거 |
| `GET` | `/v1/monitoring/runs` | 완료 | 기간·작품·공급자·상태별 실행 이력 |
| `GET` | `/v1/monitoring/runs/summary` | 완료 | 상태 수·처리량·평균 실행시간 |
| `GET` | `/v1/monitoring/provider-calls` | 완료 | 호출·단가 스냅샷·청구 대조 상태 조회 |
| `PUT` | `/v1/monitoring/provider-calls/{callId}/billing` | 완료 | Owner·Admin 불변 청구 대조 |
| `GET` | `/v1/monitoring/provider-calls/{callId}/billing` | 완료 | 최신순 청구 대조·정정 감사 이력 |
| `POST` | `/v1/monitoring/provider-calls/{callId}/billing/corrections` | 완료 | `Idempotency-Key` 기반 추가 전용 정정 리비전 |
| `POST` | `/v1/monitoring/billing-imports` | 완료 | Owner·Admin의 정규화 export hash·행과 보수적 exact 매칭 추천 저장 |
| `GET` | `/v1/monitoring/billing-imports` | 완료 | 공급자별 최근 export import 원장 조회 |
| `GET` | `/v1/monitoring/billing-imports/{importId}/rows` | 완료 | 행별 exact·중복·다중·미매칭 판단과 추천 조회 |
| `POST` | `/v1/monitoring/billing-fetch-configurations` | 완료 | Owner·Admin의 공급자 endpoint·secret 참조·주기 target 생성 |
| `GET` | `/v1/monitoring/billing-fetch-configurations` | 완료 | 관리 권한자의 작업공간별 target 조회 |
| `PATCH` | `/v1/monitoring/billing-fetch-configurations/{configurationId}` | 완료 | endpoint·secret 참조·주기·활성 상태와 변경 감사 갱신 |
| `GET` | `/v1/monitoring/billing-fetch-runs` | 완료 | 기간별 분산 claim·attempt·성공 import·마지막 실패 이력 조회 |
| `GET` | `/v1/cases` | 완료 | 사건과 타임라인 목록 |
| `GET` | `/v1/cases/{caseId}` | 완료 | 작업공간 격리된 단일 사건·전체 타임라인 상세 |
| `POST` | `/v1/cases` | 완료 | 의심 탐지를 사건으로 전환 |
| `PATCH` | `/v1/cases/{caseId}/details` | 완료 | 상대방·플랫폼 연락처 수정, 종료 사건의 사유·결과 최초 확정과 변경 차단 |
| `PATCH` | `/v1/cases/{caseId}/status` | 완료 | 사건 상태 변경 |
| `GET` | `/v1/cases/{caseId}/captures` | 완료 | 사건별 URL 캡처 성공·실패·대기 버전 조회 |
| `POST` | `/v1/cases/{caseId}/captures` | 완료 | 사건 대상 또는 지정 공개 URL의 비동기 캡처 요청 |
| `POST` | `/v1/cases/{caseId}/live-captures` | 완료 | Owner·Admin 위험 확인, 15분 이하 승인과 전용 secret namespace 기반 격리 로그인 캡처 |
| `POST` | `/v1/case-captures/{captureId}/artifacts/{kind}/download` | 완료 | screenshot·DOM·응답 헤더·PDF 전체 무결성 재검증 후 단기 다운로드 대상 발급 |
| `GET` | `/v1/case-captures/{captureId}/artifacts/{kind}/content` | 개발 전용 | 인증·만료 token 기반 artifact 원본 스트리밍 |
| `GET` | `/v1/cases/{caseId}/evidence-attachments` | 완료 | 사건별 사용자 제출 증거 버전·검사 상태 조회 |
| `POST` | `/v1/cases/{caseId}/evidence-attachments` | 완료 | PDF·JPEG·PNG·WebP 단기 격리 업로드 생성 |
| `PUT` | `/v1/case-evidence/uploads/{attachmentId}/content` | 개발 전용 | 인메모리 첨부 바이너리 업로드 |
| `POST` | `/v1/case-evidence/uploads/{attachmentId}/complete` | 완료 | 실제 객체 무결성·magic bytes 검증과 격리 전이 |
| `POST` | `/v1/case-evidence/attachments/{attachmentId}/download` | 완료 | available 객체 전체 무결성 재검증과 기본 5분 GET 승인 |
| `GET` | `/v1/case-evidence/attachments/{attachmentId}/content` | 개발 전용 | 인증·만료 토큰 기반 인메모리 원본 스트리밍 |
| `GET` | `/v1/cases/{caseId}/responses` | 완료 | 사건 대응 문서·전체 리비전 목록 |
| `POST` | `/v1/cases/{caseId}/responses` | 완료 | 삭제·출처 표시·라이선스 제안 초안 생성 |
| `GET` | `/v1/case-responses/{responseId}` | 완료 | 대응 문서·리비전·승인 상세 |
| `PATCH` | `/v1/case-responses/{responseId}` | 완료 | 변경 내용의 새 불변 리비전 추가·기존 승인 무효화 |
| `POST` | `/v1/case-responses/{responseId}/approve` | 완료 | 현재 리비전과 승인 주체·시각 고정 |
| `GET` | `/v1/case-responses/{responseId}/deliveries` | 완료 | 승인 스냅샷 발송 원장 목록 |
| `POST` | `/v1/case-responses/{responseId}/deliveries` | 완료 | `Idempotency-Key` 기반 승인 리비전 발송·실패 재시도 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}` | 완료 | 공급자·message ID·시도·현재 결과와 승인 스냅샷 조회 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/status` | 완료 | 공급자 이벤트 ID 기반 전달·반송·실패 멱등 기록 |
| `POST` | `/v1/webhooks/case-response-deliveries/{provider}` | 완료 | canonical HMAC·replay·회전 secret·message ID 검증 공급자 callback |
| `POST` | `/v1/webhooks/case-response-inbound/{provider}` | 완료 | 제한 RFC822/MIME parser, event/payload/원본 SHA 증명과 첨부 격리 |
| `GET` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | 완료 | 발송별 외부 수신 응답 원장 |
| `POST` | `/v1/case-response-deliveries/{deliveryId}/inbound-responses` | 완료 | 외부 응답의 사용자 기록·멱등 키 보존 |
| `GET` | `/v1/licenses` | 완료 | 작업공간 전체 또는 작품별 라이선스 조회 |
| `GET` | `/v1/license-templates` | 완료 | 작업공간 템플릿과 전체 리비전 목록 |
| `POST` | `/v1/license-templates` | 완료 | 조건·도메인·기본 기간 템플릿 생성 |
| `GET` | `/v1/license-templates/{templateId}` | 완료 | 템플릿 현재 값과 전체 리비전 상세 |
| `PATCH` | `/v1/license-templates/{templateId}` | 완료 | 템플릿 변경을 새 불변 리비전으로 추가 |
| `GET` | `/v1/licenses/{licenseId}` | 완료 | 라이선스 조건·상태·유효성 상세 조회 |
| `POST` | `/v1/licenses` | 완료 | 구조화된 조건과 허용 도메인으로 Draft 생성 |
| `GET` | `/v1/licenses/{licenseId}/renewals` | 완료 | 어느 리비전에서든 루트부터 최신까지 갱신 체인 조회 |
| `POST` | `/v1/licenses/{licenseId}/renewals` | 완료 | Accepted 최신 계약에서 비중첩 다음 Draft 리비전 생성 |
| `GET` | `/v1/licenses/{licenseId}/acceptance-sessions` | 완료 | 구매자 제한 세션 이력과 클릭랩 증적 조회, 토큰 비노출 |
| `POST` | `/v1/licenses/{licenseId}/acceptance-sessions` | 완료 | 정확한 Issued 스냅샷에 제한 토큰 세션 생성 |
| `POST` | `/v1/license-acceptance-sessions/{sessionId}/cancel` | 완료 | 대기 세션 취소 또는 만료 확정 |
| `GET` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}` | 완료 | 제한 bearer 토큰으로 발급본·동의 문구 조회 |
| `POST` | `/v1/public/license-acceptance-sessions/{workspaceId}/{sessionId}/accept` | 완료 | 구매자 이메일 일치 클릭랩 증적과 라이선스 수락 원자 저장 |
| `POST` | `/v1/licenses/{licenseId}/reclassify` | 완료 | 계약 유효 시점·도메인에 맞는 pending 탐지만 원자적 소급 승인 |
| `PATCH` | `/v1/licenses/{licenseId}/status` | 완료 | 발급·수락·취소 상태 전이와 수행 주체 기록 |
| `GET` | `/v1/licenses/{licenseId}/documents` | 완료 | 라이선스 리비전별 불변 PDF 스냅샷 목록 |
| `POST` | `/v1/licenses/{licenseId}/documents` | 완료 | 발급 가능 상태의 현재 리비전 문서 멱등 생성 |
| `GET` | `/v1/license-documents/{documentId}` | 완료 | 라이선스·작품 스냅샷, 렌더러 버전과 SHA-256 조회 |
| `GET` | `/v1/license-documents/{documentId}/document.pdf` | 완료 | 동일 스냅샷 재렌더 SHA-256 검증과 감사 다운로드 |
| `GET` | `/v1/licenses/{licenseId}/signature-envelopes` | 완료 | 리비전별 외부 전자서명 봉투·완료 증명 목록 |
| `POST` | `/v1/licenses/{licenseId}/signature-envelopes` | 완료 | 정확한 불변 PDF로 멱등 공급자 봉투 생성 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}` | 완료 | 봉투 상태·서명자·완료 문서 해시와 증명 ID 조회 |
| `GET` | `/v1/license-signature-envelopes/{envelopeId}/artifacts/{kind}` | 완료 | WORM·metadata·전체 SHA-256 재검증 원본/완료 PDF·인증서 다운로드와 감사 이벤트 |
| `POST` | `/v1/webhooks/license-signatures/{provider}` | 완료 | HMAC·replay 검증, 불변 이벤트와 조건부 라이선스 수락 원자 저장 |
| `GET` | `/v1/notification-preferences/me` | 완료 | 내 알림 채널·이메일·사전 기간 또는 기본값 조회 |
| `PUT` | `/v1/notification-preferences/me` | 완료 | 내 라이선스 만료·신규 탐지 채널 설정 변경 |
| `GET` | `/v1/notifications` | 완료 | 내 만료·신규 탐지 알림 전달과 수락된 갱신의 자동 해소 상태 조회 |
| `POST` | `/v1/notifications/{notificationId}/read` | 완료 | 내 알림 읽음 시각 멱등 기록 |
| `GET` | `/v1/cases/{caseId}/evidence-packages` | 완료 | 사건별 증거 패키지 목록과 무결성 정보 |
| `POST` | `/v1/cases/{caseId}/evidence-packages` | 완료 | 현재 기록의 서명된 불변 manifest 생성 |
| `GET` | `/v1/evidence-packages/{packageId}` | 완료 | manifest·서명 상세 조회와 무결성 재검증 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.json` | 완료 | 데이터 이동용 JSON 다운로드와 감사 이벤트 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.csv` | 완료 | 장기형 CSV 다운로드와 감사 이벤트 |
| `GET` | `/v1/evidence-packages/{packageId}/document.pdf` | 완료 | 한글 폰트 임베딩 A4 PDF 다운로드와 감사 이벤트 |
| `GET` | `/v1/evidence-packages/{packageId}/archive.zip` | 완료 | 봉인 manifest와 재검증한 Vault source·사용자 증거 원본의 결정적 streaming ZIP, 감사 이벤트 |
| `GET` | `/v1/evidence-manifest-verification-keys/{keyId}` | 완료 | 인증 없는 Ed25519 공개 검증 JWK 조회 |
| `POST` | `/v1/evidence-manifests/verify` | 완료 | 전달된 manifest·서명의 stateless key-ring 검증, 업무 데이터 조회 없음 |
| `GET` | `/v1/exports/workspace-data.ndjson` | 완료 | 작품·Vault 메타데이터·사건·라이선스 canonical NDJSON 이동권 export와 불변 digest 원장 |
| `GET` | `/v1/operations/events/status` | 완료 | 작업공간별 Outbox·Inbox backlog·실패·최고 지연과 임계치 경보 |
| `GET` | `/v1/operations/captures/status` | 완료 | `manage_audit` 범위의 캡처 대기·최근 성공/실패·최장 처리 지연과 임계치 경보 |
| `GET` | `/v1/operations/cryptography/status` | 완료 | `manage_audit` 범위의 KMS·TSA 구성, 성공/실패·평균/최대 지연·최근 안전 오류 코드와 연속 실패 경보 |
| `GET` | `/v1/operations/cryptography/metrics` | 완료 | `manage_audit` 범위의 replica별 Prometheus counter·duration sum/count·최대 지연·연속 실패·최근 시각·alert one-hot gauge |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests` | 완료 | Owner의 정책 집계·삭제 요청 이력 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests` | 완료 | 작업공간 ID 확인과 7일 유예 삭제 예약 |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}` | 완료 | 요청 상태·시도·보존 예외·실패 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/cancel` | 완료 | 예약·실패 삭제 취소와 작업공간 재활성화 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/execute` | 완료 | 정책 재검증, 객체 삭제 재개와 DB tombstone 완료 |

아직 없는 API·외부 검증:

- DocuSign sandbox 자격증명 뒤 Connect entitlement·OAuth·메일/서명 UX·Certificate of Completion 실제 계정 계약 테스트와 관할별 법률 검토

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
    PdfSandbox["apps/pdf-sandbox"]
    ImageSandbox["apps/image-sandbox"]
    BrowserSandbox["apps/browser-sandbox"]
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
    Worker --> PdfSandbox
    Worker --> ImageSandbox
    Worker --> BrowserSandbox
    PdfSandbox --> Domain
    PdfSandbox --> Infra
    ImageSandbox --> Domain
    ImageSandbox --> Infra
    BrowserSandbox --> Domain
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
| PDF 격리 서비스 | `apps/pdf-sandbox/`, `deploy/pdf-sandbox/` |
| 이미지 격리 서비스 | `apps/image-sandbox/`, `deploy/image-sandbox/` |
| 브라우저 격리 서비스 | `apps/browser-sandbox/`, `deploy/browser-sandbox/` |

## 7. 검증

| 검증 | 결과 | 포함 범위 |
| --- | --- | --- |
| `pnpm typecheck` | 통과 | 전체 10개 workspace 프로젝트 |
| `pnpm test` | 400개 통과 | DocuSign envelope transaction/custom field/signer tab·완료 PDF/인증서·Connect 원문 HMAC/JSON SIM/account mapping·RS256 JWT grant/token cache/single-flight와 route 원문 보존, Stripe raw-body 서명·secret rotation·price/livemode/status mapping, KMS·TSA Prometheus, 실제 OpenSSL CA/TSA·CRL·OCSP·rotation CLI와 기존 전체 범위 |
| `pnpm build` | 통과 | Next.js 프로덕션 빌드와 전체 TypeScript 빌드 |
| `pnpm test:postgres` | migration 078 새 DB 32개 통과 | KMS 서명 알고리즘·TSA all-or-none·상태 JSONB CHECK와 원문 round trip, 이메일 초대 전달 재시도 원장, 공급자 수신 RFC822 증명·첨부 연결·멱등/불변성, 최소 권한과 전체 PostgreSQL 핵심 흐름 |
| Browser sandbox E2E | 통과 | 실제 Chromium의 인증 HTML POST → 1440×1129 PNG, renderer·dimensions·signature 응답 계약 |
| API 스모크 테스트 | 통과 | 생성·활성화·탐지·실행 요약·판정·사건·상태 |
| 재시작 영속성 | 통과 | API 재시작 후 작품·탐지·사건·타임라인 재조회 |

주요 자동 검증:

- Work 생성·정규화·상태 전이
- Work 생성 주체·서버 등록 시각·창작/최초 공개 시각·공개 URL 정규화와 추가 전용 리비전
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
- 인메모리 직접 업로드·완료·서버 SHA-256·magic bytes·목록 API
- PNG·JPEG·WebP·TIFF·PSD·PDF 판별과 MIME 위장 거부
- S3 KMS·checksum 서명, streaming hash·signature sample과 404 처리
- ClamAV INSTREAM 프레이밍, clean·infected·오류·크기 제한
- Vault 격리 이벤트 라우팅과 구성 누락 fail-safe
- 스캔 성공의 `verified`, 감염의 `rejected`, 장애의 상태 유지
- PNG signature·IHDR·CRC·critical chunk·PLTE/IDAT 순서 검사
- PNG 자원 상한과 IEND 후행 데이터 `polyglot_suspected` 분류
- JPEG marker·table·frame·scan·entropy 구간과 EOI 종결 검사
- WebP RIFF·VP8/VP8L/VP8X·feature flag·padding과 선언 경계 검사
- Animated WebP `ANIM`·`ANMF`와 frame subchunk·canvas 경계·자원 상한
- Classic TIFF byte order·IFD chain·tag·외부 value·strip/tile 경계 검사
- PSD header·resource·layer/mask와 raw·PackBits RLE·ZIP composite 경계 검사
- PDF header·xref·catalog·page operator 격리 파싱
- PDF JavaScript·첨부·암호화·pure XFA와 위험 annotation 거부
- PDF 입력·heap·timeout·page·dimension·operator 자원 상한
- PDF 원격 streaming 계약, service 인증·동시 실행 제한과 container 격리
- 형식 검사 성공의 `validated`, 구조 실패의 `rejected`
- 파서 장애의 `verified` 유지와 이벤트 재시도
- 불변 source checksum copy와 publication 재전달 멱등성
- raster WebP 메타데이터 제거·크기 제한과 `available` 전환
- PDF 첫 페이지 2×·2,048px·render 픽셀·입출력·timeout 상한과 `available` 전환
- 이미지 sandbox 인증·streaming 응답 계약·동시 실행 제한·운영 fail-closed
- 이미지 decoder container의 비루트·read-only·capability 제거·internal network 격리
- 안전한 HTTP 선취 뒤 HTML 전용 browser screenshot 분기와 capture type 불변성
- browser sandbox 인증·streaming PNG 계약, JavaScript·service worker·모든 route 차단과 크기·시간·동시성 상한
- browser renderer container의 non-root·read-only·capability 제거·internal network 격리
- PostgreSQL source·파생본 round trip과 불변성 trigger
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

PostgreSQL 탐지 저장소는 dedupe key advisory lock과 행 잠금으로 동시에 들어온 같은 신규 탐지를 하나의 행으로 원자 병합하고, 최초 `detection.created`와 후속 `detection.seen` 이벤트를 같은 트랜잭션에 기록한다. 동시 12건 통합 테스트가 단일 탐지와 정확한 발생 횟수를 검증한다.

### 작업 큐

Worker는 PostgreSQL Outbox를 polling하고 로컬에서는 JSON Lines, `OUTBOX_QUEUE_URL`이 있으면 SQS로 발행한다. `INBOX_QUEUE_URL`이 있으면 integration event를, `JOB_QUEUE_URL`이 있으면 scheduler 작업을 각각 long polling한다. 이벤트는 consumer receipt를, 탐지 작업은 PostgreSQL `monitoring_runs`의 작품·공급자·멱등 키를 claim하며 성공한 메시지만 삭제한다. 별도 backfill poller는 과거 `vault.file.verified` Outbox 이벤트를 같은 consumer receipt로 처리한다. 이벤트 queue와 작업 queue 각각의 SQS·DLQ CloudFormation을 제공한다.

### 인증

OIDC 모드에서는 서명·issuer·audience가 검증된 토큰의 `sub`로 Workspace Membership을 찾고 역할 권한을 검사한다. `x-workspace-id`는 선택한 작업공간을 전달할 뿐 권한의 근거가 아니다. OIDC 설정이 없는 비운영 환경만 기존 헤더 기반 개발 모드로 실행한다.

PostgreSQL 업무 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다. 운영 연결 계정은 superuser나 `BYPASSRLS` 역할이면 안 된다.

### 파일

웹은 사용자가 선택한 정확한 바이트를 Web Crypto로 SHA-256 계산하고 업로드 세션을 만든다. 인메모리 상대 경로는 인증 헤더와 함께 동일 origin의 `/backend` 프록시로 보내고, S3 절대 경로는 API가 반환한 서명 헤더만 사용하며 HTTPS만 허용한다. 완료 요청 뒤 파일의 격리·검사·사용 가능·거부 상태를 작품별 목록에 표시한다.

클라이언트 원본은 무작위 격리 key로 직접 업로드하고 완료 시 저장소에서 다시 읽어 SHA-256을 계산한다. 스트림 앞 16바이트로 지원 형식을 판별하며 client checksum, 선언 크기·Content-Type·판별 MIME이 다르면 거부한다. 공개 파생본은 서버만 생성한다. S3 bucket은 source·파생본을 분리하고 KMS·버전 관리·공개 차단·수명주기 CloudFormation을 제공한다.

무결성과 magic bytes를 통과하면 `quarantined`, ClamAV까지 통과하면 `verified`다. 허용된 PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF는 제한 구조 preflight까지 통과하면 `validated`다. 새 이벤트와 기존 verified 이벤트 backfill은 같은 Inbox 임대를 공유한다. PDF는 설정에 따라 전용 container 또는 로컬 자식 프로세스에서 검사한다. 검증된 source는 checksum을 확인해 불변 key로 승격하며 JPEG·PNG·WebP·TIFF 첫 이미지, PDF 첫 페이지와 8-bit RGB·Gray·Indexed PSD composite는 인증된 이미지 sandbox에서 메타데이터 없는 최대 2,048px WebP로 재인코딩한 뒤 `available`로 전환한다. 운영 환경은 이미지 서비스가 없으면 publication handler를 구성하지 않는 fail-closed 정책이고, 비운영 환경의 로컬 Sharp fallback은 raster만 처리한다. renderer 정책 밖의 정상 PSD는 source 승격 뒤 `validated`에 머문다. 스캐너·객체 스트림·sandbox·파생본 처리 장애는 처리 전 상태를 보존하고 receipt를 실패 처리한다.

Google Vision 기능을 명시적으로 활성화하면 `vault.file.available`, `work.activated` 또는 주기 SQS 작업이 활성 작품의 최신 WebP 파생본을 Public Derivative bucket에서 읽어 Web Detection에 전달한다. 원본 key·해시·파일명과 테넌트 메타데이터는 공급자 요청에 포함하지 않는다. 결과는 page·image URL을 `exact`, `partial`, `similar`로 정규화하고 기존 PostgreSQL Detection·Outbox 경계로 저장한다. 모든 경로는 실행 ledger에 `running`, `completed`, `skipped`, `failed`와 시도 횟수를 남기며 완료 멱등 키와 유효 lease의 중복 실행을 차단한다. 공급자 요청 전에는 별도 원장에 단위와 `started`를 먼저 저장하고 `succeeded` 또는 `failed`로 닫아 재시도별 요청을 보존한다. adapter가 공식 외부 요청 ID를 제공하면 호출 행에 저장하고 Google Vision에는 내부 호출 ID를 감사 상관 header로 전달한다. 선택적 단가 버전·통화·마이크로 단가도 호출 시점에 고정하며, 요약은 상태별 추정 금액과 단가가 없던 요청 단위를 분리한다. 읽기 권한 사용자는 호출과 대조 이력을 조회하고 Owner·Admin은 최초 `billed`/`not_billed`와 멱등 정정 리비전을 추가할 수 있다. 과거 행은 불변이고 호출 목록·요약은 최신 리비전만 현재 확정값으로 반영한다. 작업공간 전역 또는 작품별 허용 도메인이 exact·명시적 하위 도메인 규칙에 맞으면 `pending` 결과만 `authorized`로 자동 판정한다. 규칙 수정 뒤 명시적으로 소급 판정을 실행할 수 있고 저장 시점의 `pending` 조건과 Outbox 기록을 원자적으로 처리해 기존 사용자 판정을 덮어쓰지 않는다.

### UI

대시보드는 작품 생성, 원본 업로드와 작품·파일·탐지·사건 현황을 표시한다. 원본 업로드는 작품·공개 범위·지원 파일을 선택해 SHA-256 계산, 세션 생성, 직접 PUT, 완료 확인을 순서대로 수행한다. 운영 작업대에서 탐지 판정과 사건 전환·상태 변경, 라이선스 발급·수락·취소, 알림 설정·읽음, 최근 30일 감사와 전체 데이터 내보내기, 이벤트 지연·캡처 처리/고아 정리·KMS/TSA 호출 경보 확인을 수행한다. OIDC 환경은 탭 단위 `sessionStorage` Bearer 토큰을 사용하고 비운영 환경은 선택적 `NEXT_PUBLIC_DEVELOPMENT_SUBJECT`로 개발 주체를 전달한다. 암호 서비스 패널은 구성 여부·실패/시도·평균/최대 지연과 allowlist 경보만 표시하며 공급자 식별정보와 오류 원문을 표시하지 않는다.

모든 목록 endpoint는 기본 50·최대 100개의 HMAC 서명 cursor window를 반환한다. cursor scope는 작업공간·부모 resource·필터를 고정하고 변조·교차 조회 재사용을 거부한다. 작품·탐지·사건·Vault 파일 목록은 정렬 튜플을 담은 v4 cursor와 PostgreSQL native keyset `limit + 1` 조회를 사용하며, 배포 전 offset cursor도 전환 경로에서 계속 처리한다. 나머지 운영 목록은 기존 서명 offset window를 사용한다.

## 9. 다음 마일스톤

다음 구현 공백을 우선순위대로 정리한다.

1. 실제 DocuSign sandbox 계정의 Connect·OAuth·메일/서명 UX·완료 인증서 계약 테스트와 관할별 법률 검토
2. 실제 Stripe 계정 Workbench/CLI sandbox 계약 테스트 또는 선택된 타 결제대행사 adapter
3. TSA preflight·과거 증명 재검증 정기 gate와 Prometheus scraper·alert rule 배포 연결

## 10. 관련 문서

- [제품 기획안](./artist-guild-product-plan.md)
- [시스템 아키텍처](./system-architecture.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [외부 전자서명 봉투와 완료 증명](./license-signatures.md)
- [작품 창작 출처와 메타데이터 리비전](./work-provenance.md)
- [신청자 활동 사실 공개와 Directory 경계](./subject-activity-disclosures.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
- [목록 API cursor 페이지네이션](./cursor-pagination.md)
- [감사 이벤트 내보내기](./audit-export.md)
- [작업공간 전체 데이터 내보내기](./workspace-data-export.md)
- [Outbox·Inbox 보존과 지연 관측성](./event-operations.md)
- [SQS DLQ 점검·재처리](./sqs-dlq-redrive.md)
- [TSA 인증서·정책 교체와 과거 증명 재검증](./evidence-tsa-rotation.md)
- [데이터베이스 스키마](./database-schema.md)
- [Vault 이미지 제한 구조 검증](./vault-format-validation.md)
- [Transactional Outbox](./transactional-outbox.md)
- [Identity & Tenant Isolation](./identity-and-tenant-isolation.md)
- [Vault 업로드·무결성](./vault-upload.md)
- [Vault 악성 파일 검사](./vault-malware-scanning.md)
- [Vault 불변 원본·공개 파생본](./vault-publication.md)
- [공개 파생본 기반 이미지 탐지 공급자](./monitoring-provider.md)
- [모니터링 실행 이력과 운영 요약](./monitoring-operations.md)
- [구조화 라이선스와 탐지 승인](./licensing.md)
- [라이선스 불변 PDF 문서](./license-documents.md)
- [라이선스 만료 예정 알림](./license-expiration-notifications.md)
- [라이선스 구매자 제한 수락 세션](./license-acceptance-sessions.md)
- [작업공간 보존 정책 기반 삭제](./workspace-deletion.md)
- [서명 증거 manifest와 PDF 패키지](./evidence-packages.md)
- [사건 공개 URL 캡처](./case-url-capture.md)
- [사건 사용자 제출 증거 첨부](./case-evidence-attachments.md)
- [사건 대응 문서 초안과 승인](./case-response-drafts.md)
- [승인 대응 문서 발송·수신 원장](./case-response-delivery.md)
