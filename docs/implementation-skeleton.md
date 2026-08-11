# Artist Guild 구현 현황

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v0.53 |
| 기준일 | 2026-08-11 |
| 제품 단계 | Core MVP 1차 구현 |
| 구현 상태 | 핵심 권리 흐름, Identity, Vault 검사·불변 source·raster 파생본과 이벤트 메시징 동작 |
| 아키텍처 | 모듈형 모놀리스 + 비동기 워커 |

## 1. 요약

현재 구현은 다음 흐름을 실행 가능한 코드와 API로 제공한다.

> 인증 주체와 창작 출처를 가진 작품 생성·리비전 → 원본 업로드·격리·해시·악성·형식 검사 → 불변 source·공개 파생본 → 작품 활성화 → 라이선스 발급·불변 PDF·구매자 제한 클릭랩 또는 외부 전자서명 수락·불변 갱신 → 만료 예정 인앱·이메일 알림 → 탐지 결과 정규화·중복 제거·허용 판정 → 사용자 판정 → 사건 생성 → 공개 URL HTTP snapshot·격리 browser screenshot·사용자 증거 첨부 → 서명 manifest·PDF 증거 패키지 → 이벤트 발행

`DATABASE_URL`을 설정하면 PostgreSQL에 작품 생성 주체·사용자 창작/공개 시각·공개 URL과 추가 전용 메타데이터 리비전, Vault·라이선스 갱신 체인·발급 문서·구매자 클릭랩·외부 전자서명 증적·알림 설정·인앱/이메일 전달 원장·캡처·사용자 증거 첨부·대응 문서 리비전·발송/수신·증거 패키지·작업공간 삭제 원장이 보존되고, 설정하지 않으면 인메모리 저장소로 실행된다. 작품 출처 이력은 JSON·CSV·PDF 증거 패키지에 포함된다. 라이선스 PDF는 발급 시점의 라이선스·작품 스냅샷, 렌더러 버전과 SHA-256을 고정하고 다운로드마다 동일 출력인지 검증한다. 구매자 제한 세션은 원문 토큰 대신 해시를 저장하고 정확한 `issued` 스냅샷·동의 버전·서명자·시각·요청 환경의 증적 해시와 라이선스 수락을 원자 저장한다. 외부 전자서명은 정확한 PDF로 멱등 공급자 봉투를 생성하고 HMAC webhook·완료 문서 해시·증명 ID와 조건부 라이선스 수락을 원자 저장한다. 작업공간 삭제는 Owner 확인과 7일 유예, 계약·증거 보존 예외를 적용하고 저장소별 객체 삭제를 재시작 가능한 원장으로 처리한다. 사건 대응은 초안과 승인 리비전을 보존하고, 승인 리비전만 멱등 발송 경계에 전달하며 공급자 message ID·전달/반송/실패와 외부 수신 응답을 기록한다. 검증 완료 사건 첨부는 다운로드 직전 전체 객체 무결성을 다시 확인하고 기본 5분 승인 URL로만 원본을 제공한다. browser screenshot은 SSRF 검증을 통과한 HTML만 JavaScript·service worker·network가 차단된 non-root Chromium container에서 PNG로 렌더링한다. 알림 이메일은 HTTPS JSON 공급자를 명시적으로 설정한 경우에만 Worker가 전달한다. 사건에서는 이 기록까지 HMAC 서명된 불변 manifest와 JSON·CSV·A4 PDF로 내려받는다. 대응 연락 실제 공급자 어댑터는 아직 구현되지 않았다.

모니터링 공급자 호출은 adapter가 보고한 외부 요청 ID를 성공·실패 원장에 보존할 수 있고, Google Vision에는 내부 호출 ID를 감사 상관 header로 전달한다. 최초 청구 대조는 리비전 1로 고정하며 잘못된 값은 멱등 키·정정 사유·수행자·직전 레코드를 가진 추가 전용 리비전으로만 바로잡는다. 정규화 청구 export는 원본·canonical hash와 행별 exact request-ID 매칭 판단을 불변 저장하고 1:1인 경우만 검토용 `billed` payload를 추천한다. Scheduler는 DB의 다중 작업공간·공급자 설정을 결정적 기간으로 분산 claim하고, secret 참조와 endpoint 허용 정책을 통과한 HTTPS JSON adapter를 호출해 실제 원문 hash·checksum·암호화 S3 object와 실패 이력을 보관한다. 호출 목록과 비용 요약은 최신 리비전만 현재값으로 사용하고 전체 과거값은 별도 이력 API로 조회한다.

### 1.1 구현 규모

| 항목 | 현재 수량 |
| --- | ---: |
| 실행 애플리케이션 | 7개: Web, API, Worker, Scheduler, PDF Sandbox, Image Sandbox, Browser Sandbox |
| 공통 패키지 | 3개: Contracts, Domain, Infrastructure |
| HTTP API | 99개: 전자서명 봉투 생성·목록·상세와 공급자 webhook 포함 |
| 도메인 모델 모듈 | 21개: LicenseSignatureEnvelope 포함 |
| PostgreSQL 테이블 | 업무·Identity·Vault·Licensing·Notification·Capture·Evidence·Billing·Delivery·Deletion·Outbox·Inbox 40개 + 마이그레이션 이력 1개 |
| 마이그레이션 | 42개 |
| 기본 자동 테스트 | 282개 통과 |
| PostgreSQL 통합 테스트 | migration 042 새 DB 20개 통과 |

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
| API | 완료 | Identity, Vault 업로드, 작품·탐지·사건·라이선스·증거 패키지 핵심 흐름 |
| 도메인 | 완료 | Workspace 역할, Work 생성 출처·메타데이터 리비전, VaultFile, Detection, RightsCase, CaseCapture, CaseEvidenceAttachment, CaseResponse, License, LicenseDocument, EvidencePackage 규칙 |
| 저장소 | 완료 | PostgreSQL 어댑터, 마이그레이션, 인메모리 폴백 |
| 워커 | 부분 구현 | Outbox·Inbox·Job SQS, Vault·사건 첨부 악성/형식 검사, publication·Google Vision 최초·주기 탐지, SSRF 제한 HTTP snapshot·격리 browser screenshot, lease·backoff 이메일 알림 전달과 verified/validated backfill |
| PDF Sandbox | 완료 | streaming HTTP 계약, PDF.js 자식 격리, 제한 gateway와 container 자원·권한·network 경계 |
| Image Sandbox | 완료 | Sharp raster·PDF.js 첫 페이지·제한 PSD composite streaming 계약, 메타데이터 제거 WebP 변환, 제한 gateway와 container 자원·권한·network 경계 |
| Browser Sandbox | 완료 | 안전하게 선취한 HTML만 JavaScript·service worker·network 없이 Chromium PNG로 렌더링, 인증 gateway와 입력·출력·시간·크기·동시성·공식 seccomp container 경계 |
| 스케줄러 | 부분 구현 | PostgreSQL 주기 탐지·라이선스 만료 후보 조회, 탐지 SQS 발행·멱등 알림 생성, 다중 target 청구 export 분산 claim·HTTPS fetch·원문/실패 원장 |
| 공통 계약 | 완료 | API DTO, 상태값, 오류, 작업 메시지 |
| PostgreSQL | 완료 | Identity·업무·Vault·Licensing·Capture·Evidence·Outbox·탐지 실행 ledger 영속화, RLS와 통합 테스트 |
| Data lifecycle | 부분 구현 | Owner 확인, 7일 유예, 계약·증거 보존 예외, 저장소별 멱등 객체 삭제, 비보존 행·Membership 정리와 실패 재개 완료; 자동 due worker·백업 만료 증명 예정 |
| 비동기 이벤트 | 부분 구현 | 원자 저장, SQS·DLQ, 완료 중복 제거와 Vault handler; 추가 업무 handler 예정 |
| Vault | 부분 구현 | 서명 PUT, 해시·ClamAV·6개 형식 제한 파서, 불변 source와 JPEG·PNG·WebP·TIFF·PDF·지원 PSD 파생본 완료 |
| Monitoring | 부분 구현 | Google Vision, 공개 파생본, 실행·공급자 요청 단위 ledger, 단가 스냅샷·추정 비용, 불변 청구 대조·정정, 정규화 export hash·행·exact request-ID 추천, 다중 target 설정·secret 참조·분산 claim/lease·실패 이력·checksum/KMS 원문 보관, 주기 scheduler, 허용 목록·유효 라이선스 도메인 승인 완료; 외부 secret manager 예정 |
| Case | 부분 구현 | 전환·타임라인, HTTP snapshot·격리 browser screenshot, 사용자 증거 검증·단기 승인 다운로드, 대응 문서 리비전·승인, 승인 스냅샷 멱등 발송·전달 결과·수신 응답 원장 완료; 실제 공급자 어댑터 예정 |
| Evidence | 부분 구현 | 작품 생성 주체·창작/공개 시각·URL·리비전, 캡처·검증 첨부·원본 단기 승인·대응 문서·발송/수신 origin, HMAC·키 회전, 불변 PostgreSQL·RLS, JSON·CSV·한글 A4 PDF 완료; 원본 포함 확장 패키지 예정 |
| Licensing | 부분 구현 | 조건·도메인 템플릿, 발급·수락·취소, 클릭랩, 불변 갱신·만료 알림·소급 판정·PDF, 공급자 중립 외부 전자서명 봉투·HMAC webhook·완료 증명·원자 수락 완료; 공급자 인증서 WORM 보존 예정 |
| 인증 | 완료 | OIDC JWT 검증, Workspace Membership, RBAC와 운영 fail-closed |
| 감사·알림 | 부분 구현 | 사용자별 만료 알림 설정, 멱등 인앱 원장·읽음, HTTP 이메일 공급자·lease·backoff 전달, 갱신 수락 기반 파생 해소 상태와 Outbox 감사 이벤트 완료; 관리자 감사·알림 UI 예정 |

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

## 4. API 구현 현황

모든 `/v1` 작업공간 업무 API는 `x-workspace-id` 헤더가 필요하다. `/health`와 `/v1/system/capabilities`는 시스템 API이므로 작업공간 헤더를 요구하지 않는다. `/v1/public/license-acceptance-sessions/...`는 구매자 제한 bearer 토큰과 경로의 작업공간 ID를 사용하므로 Workspace 회원 헤더를 요구하지 않는다.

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
| `GET` | `/v1/works/{workId}` | 완료 | 작품 생성 출처·현재 메타데이터·전체 리비전 조회 |
| `PATCH` | `/v1/works/{workId}` | 완료 | 제목·설명·창작/공개 시각·공개 URL을 새 리비전으로 추가 |
| `PATCH` | `/v1/works/{workId}/status` | 완료 | 작품 활성·보관 |
| `POST` | `/v1/works/{workId}/uploads` | 완료 | 파일 버전·단기 업로드 세션 |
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
| `PATCH` | `/v1/cases/{caseId}/status` | 완료 | 사건 상태 변경 |
| `GET` | `/v1/cases/{caseId}/captures` | 완료 | 사건별 URL 캡처 성공·실패·대기 버전 조회 |
| `POST` | `/v1/cases/{caseId}/captures` | 완료 | 사건 대상 또는 지정 공개 URL의 비동기 캡처 요청 |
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
| `POST` | `/v1/webhooks/license-signatures/{provider}` | 완료 | HMAC·replay 검증, 불변 이벤트와 조건부 라이선스 수락 원자 저장 |
| `GET` | `/v1/notification-preferences/me` | 완료 | 내 알림 채널·이메일·사전 기간 또는 기본값 조회 |
| `PUT` | `/v1/notification-preferences/me` | 완료 | 내 라이선스 만료 알림 설정 변경 |
| `GET` | `/v1/notifications` | 완료 | 내 인앱·이메일 전달과 수락된 갱신의 자동 해소 상태 조회 |
| `POST` | `/v1/notifications/{notificationId}/read` | 완료 | 내 알림 읽음 시각 멱등 기록 |
| `GET` | `/v1/cases/{caseId}/evidence-packages` | 완료 | 사건별 증거 패키지 목록과 무결성 정보 |
| `POST` | `/v1/cases/{caseId}/evidence-packages` | 완료 | 현재 기록의 서명된 불변 manifest 생성 |
| `GET` | `/v1/evidence-packages/{packageId}` | 완료 | manifest·서명 상세 조회와 무결성 재검증 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.json` | 완료 | 데이터 이동용 JSON 다운로드와 감사 이벤트 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.csv` | 완료 | 장기형 CSV 다운로드와 감사 이벤트 |
| `GET` | `/v1/evidence-packages/{packageId}/document.pdf` | 완료 | 한글 폰트 임베딩 A4 PDF 다운로드와 감사 이벤트 |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests` | 완료 | Owner의 정책 집계·삭제 요청 이력 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests` | 완료 | 작업공간 ID 확인과 7일 유예 삭제 예약 |
| `GET` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}` | 완료 | 요청 상태·시도·보존 예외·실패 조회 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/cancel` | 완료 | 예약·실패 삭제 취소와 작업공간 재활성화 |
| `POST` | `/v1/workspaces/{workspaceId}/deletion-requests/{requestId}/execute` | 완료 | 정책 재검증, 객체 삭제 재개와 DB tombstone 완료 |

아직 없는 API:

- 커서 기반 실제 페이지네이션
- 보존 예외 만료 파기 API
- 악성 파일 검사와 공개 파생본 처리 API
- live-page·로그인 세션 캡처와 실제 공급자 발송/webhook 어댑터
- 외부 전자서명 공급자 인증서·감사 PDF WORM 보존과 라이선스 삭제 요청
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
| `pnpm test` | 278개 통과 | 기존 전체 범위와 다중 청구 target 설정·secret 참조·순환 cursor·기간별 claim/lease·attempt fencing·실패 이력·endpoint 허용 정책, export hash 멱등성·exact/중복/다중 request-ID 추천, HTTPS JSON/base64 경계·암호화 원문 저장, 격리 browser screenshot 계약·network/JavaScript 차단·PNG 검증, 사건 첨부 무결성 재검증·만료 승인 다운로드·청구 정정 이력·구매자 제한 수락·알림 해소·탐지 소급 판정 |
| `pnpm build` | 통과 | Next.js 프로덕션 빌드와 전체 TypeScript 빌드 |
| `pnpm test:postgres` | migration 041 기준 업그레이드 DB·새 DB 각각 19개 통과 | migration 037 browser capture, 038 billing import, 039 청구 원문, 040 다중 target 설정·claim·RLS·삭제 순서, 041 deferred import count trigger 보정 검증 |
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

현재 PostgreSQL 유일성 제약은 중복 데이터를 막지만, 동시에 같은 신규 탐지가 들어오는 경쟁 상황을 성공 응답까지 원자적으로 병합하는 처리는 남아 있다.

### 작업 큐

Worker는 PostgreSQL Outbox를 polling하고 로컬에서는 JSON Lines, `OUTBOX_QUEUE_URL`이 있으면 SQS로 발행한다. `INBOX_QUEUE_URL`이 있으면 integration event를, `JOB_QUEUE_URL`이 있으면 scheduler 작업을 각각 long polling한다. 이벤트는 consumer receipt를, 탐지 작업은 PostgreSQL `monitoring_runs`의 작품·공급자·멱등 키를 claim하며 성공한 메시지만 삭제한다. 별도 backfill poller는 과거 `vault.file.verified` Outbox 이벤트를 같은 consumer receipt로 처리한다. 이벤트 queue와 작업 queue 각각의 SQS·DLQ CloudFormation을 제공한다.

### 인증

OIDC 모드에서는 서명·issuer·audience가 검증된 토큰의 `sub`로 Workspace Membership을 찾고 역할 권한을 검사한다. `x-workspace-id`는 선택한 작업공간을 전달할 뿐 권한의 근거가 아니다. OIDC 설정이 없는 비운영 환경만 기존 헤더 기반 개발 모드로 실행한다.

PostgreSQL 업무 저장소는 트랜잭션 로컬 `app.workspace_id`와 RLS를 추가 적용한다. 운영 연결 계정은 superuser나 `BYPASSRLS` 역할이면 안 된다.

### 파일

클라이언트 원본은 무작위 격리 key로 직접 업로드하고 완료 시 저장소에서 다시 읽어 SHA-256을 계산한다. 스트림 앞 16바이트로 지원 형식을 판별하며 client checksum, 선언 크기·Content-Type·판별 MIME이 다르면 거부한다. 공개 파생본은 서버만 생성한다. S3 bucket은 source·파생본을 분리하고 KMS·버전 관리·공개 차단·수명주기 CloudFormation을 제공한다.

무결성과 magic bytes를 통과하면 `quarantined`, ClamAV까지 통과하면 `verified`다. 허용된 PNG·JPEG·정적·Animated WebP·Classic TIFF·PSD·PDF는 제한 구조 preflight까지 통과하면 `validated`다. 새 이벤트와 기존 verified 이벤트 backfill은 같은 Inbox 임대를 공유한다. PDF는 설정에 따라 전용 container 또는 로컬 자식 프로세스에서 검사한다. 검증된 source는 checksum을 확인해 불변 key로 승격하며 JPEG·PNG·WebP·TIFF 첫 이미지, PDF 첫 페이지와 8-bit RGB·Gray·Indexed PSD composite는 인증된 이미지 sandbox에서 메타데이터 없는 최대 2,048px WebP로 재인코딩한 뒤 `available`로 전환한다. 운영 환경은 이미지 서비스가 없으면 publication handler를 구성하지 않는 fail-closed 정책이고, 비운영 환경의 로컬 Sharp fallback은 raster만 처리한다. renderer 정책 밖의 정상 PSD는 source 승격 뒤 `validated`에 머문다. 스캐너·객체 스트림·sandbox·파생본 처리 장애는 처리 전 상태를 보존하고 receipt를 실패 처리한다.

Google Vision 기능을 명시적으로 활성화하면 `vault.file.available`, `work.activated` 또는 주기 SQS 작업이 활성 작품의 최신 WebP 파생본을 Public Derivative bucket에서 읽어 Web Detection에 전달한다. 원본 key·해시·파일명과 테넌트 메타데이터는 공급자 요청에 포함하지 않는다. 결과는 page·image URL을 `exact`, `partial`, `similar`로 정규화하고 기존 PostgreSQL Detection·Outbox 경계로 저장한다. 모든 경로는 실행 ledger에 `running`, `completed`, `skipped`, `failed`와 시도 횟수를 남기며 완료 멱등 키와 유효 lease의 중복 실행을 차단한다. 공급자 요청 전에는 별도 원장에 단위와 `started`를 먼저 저장하고 `succeeded` 또는 `failed`로 닫아 재시도별 요청을 보존한다. adapter가 공식 외부 요청 ID를 제공하면 호출 행에 저장하고 Google Vision에는 내부 호출 ID를 감사 상관 header로 전달한다. 선택적 단가 버전·통화·마이크로 단가도 호출 시점에 고정하며, 요약은 상태별 추정 금액과 단가가 없던 요청 단위를 분리한다. 읽기 권한 사용자는 호출과 대조 이력을 조회하고 Owner·Admin은 최초 `billed`/`not_billed`와 멱등 정정 리비전을 추가할 수 있다. 과거 행은 불변이고 호출 목록·요약은 최신 리비전만 현재 확정값으로 반영한다. 작업공간 전역 또는 작품별 허용 도메인이 exact·명시적 하위 도메인 규칙에 맞으면 `pending` 결과만 `authorized`로 자동 판정한다. 규칙 수정 뒤 명시적으로 소급 판정을 실행할 수 있고 저장 시점의 `pending` 조건과 Outbox 기록을 원자적으로 처리해 기존 사용자 판정을 덮어쓰지 않는다.

### UI

대시보드는 작품 생성과 작품·탐지·사건 현황을 표시한다. 작품 활성화, 탐지 판정, 사건 생성·상태 변경은 현재 API에서 동작하지만 전용 사용자 화면은 아직 없다.

## 9. 다음 마일스톤

다음 구현 공백을 우선순위대로 정리한다.

1. 전자서명 공급자 인증서·감사 PDF WORM 보존과 secret manager·키 회전
2. 삭제 due worker·보존 만료 파기와 추가 업무 handler·운영 자동화
3. 캡처 원본 단기 다운로드와 승인 기반 live-page·로그인 세션 수집
4. 전체 데이터 내보내기와 감사·알림 UI

데이터베이스 런타임 역할 자동 구성, 백업·복구와 권한 회귀 테스트는 배포 기반 작업과 함께 진행한다.

## 10. 관련 문서

- [제품 기획안](./artist-guild-product-plan.md)
- [시스템 아키텍처](./system-architecture.md)
- [핵심 권리 관리 흐름](./core-rights-workflow.md)
- [외부 전자서명 봉투와 완료 증명](./license-signatures.md)
- [작품 창작 출처와 메타데이터 리비전](./work-provenance.md)
- [PostgreSQL 영속화](./postgres-persistence.md)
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
