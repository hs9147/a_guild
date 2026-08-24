# Transactional Outbox 구현

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-20 |
| 상태 | PostgreSQL Outbox, SQS 발행·소비, Inbox 멱등 처리와 안전 보존·지연 경보 완료 |
| 마이그레이션 | `003_transactional_outbox`, `004_event_inbox`, `067_subscription_outbox` |
| 발행 어댑터 | 로컬 JSON Lines, 운영용 Amazon SQS |

## 목적

업무 데이터 변경과 후속 이벤트 기록을 같은 PostgreSQL 트랜잭션으로 커밋한다. API 요청이 성공했는데 이벤트가 사라지거나, 업무 저장이 롤백됐는데 이벤트만 전달되는 문제를 방지한다.

발행 완료 Outbox는 기본 2,555일, 처리 완료 Inbox는 90일 뒤 제한 배치로 정리한다. 미발행·실패·처리 중 레코드는 보존하며 실행 cutoff와 삭제 건수는 불변 원장에 남긴다. 작업공간별 backlog·실패·최고 지연은 운영 API와 웹 작업대에서 확인한다. 상세 정책은 [Outbox·Inbox 보존과 지연 관측성](./event-operations.md)을 따른다.

```mermaid
sequenceDiagram
    participant API
    participant Domain
    participant PostgreSQL
    participant Worker
    participant Publisher

    API->>Domain: 업무 명령
    Domain->>PostgreSQL: 업무 스냅샷 + 이벤트
    PostgreSQL->>PostgreSQL: 같은 트랜잭션으로 COMMIT
    Worker->>PostgreSQL: 미발행 이벤트 claim
    Worker->>Publisher: 이벤트 발행
    alt 성공
        Worker->>PostgreSQL: published_at 기록
    else 일시 실패
        Worker->>PostgreSQL: 오류와 다음 재시도 시각 기록
    end
```

## 구현 이벤트

| 이벤트 | 발생 조건 | 주요 payload |
| --- | --- | --- |
| `work.created` | Draft 작품과 출처 리비전 1 생성 | `createdBySubject`, `revisionNumber`, `status` |
| `work.metadata.revised` | 작품 메타데이터의 다음 리비전 추가 | `revisionNumber`, `revisedBySubject` |
| `work.monitoring.configured` | 작품별 모니터링 활성 여부 또는 주기 변경 | 이전·새 활성 여부와 분 단위 주기 |
| `workspace.data.export.created` | 전체 데이터 파일 생성과 digest 불변 원장 저장 | `contentSha256`, `recordCount`, `sectionCounts` |
| `work.activated` | 작품 활성화 | `fromStatus`, `toStatus` |
| `work.archived` | 작품 보관 | `fromStatus`, `toStatus` |
| `vault.file.quarantined` | 업로드 객체의 크기·MIME·SHA-256·시그니처 검증 완료 | `workId`, `fileKind`, `detectedContentType` |
| `vault.file.verified` | ClamAV 검사 통과 | `workId`, `fileKind` |
| `vault.file.validated` | 형식 제한 검사 통과 | `workId`, `fileKind`, `formatValidator` |
| `vault.file.available` | 불변 source 승격과 공개 파생본 기록 완료 | `workId`, `fileKind`, `derivativeContentType`, `derivativeProcessor` |
| `vault.file.visibility.changed` | 파일 공개 범위가 실제로 변경됨 | `workId`, `fromVisibility`, `toVisibility` |
| `vault.file.rejected` | 악성 파일·구조 위반·polyglot 의심 | `workId`, `fileKind`, `failureCode` |
| `detection.created` | 최초 탐지 저장 | `workId`, `provider`, `matchType`, `occurrenceCount` |
| `detection.seen` | 정규화 키가 같은 탐지 재발견 | `workId`, `provider`, `matchType`, `occurrenceCount` |
| `detection.reviewed` | 사용자 판정 | `workId`, `reviewStatus` |
| `case.created` | 의심 탐지를 사건으로 전환 | `workId`, `detectionId`, `status` |
| `case.status.changed` | 사건 상태 전이 | `workId`, `fromStatus`, `toStatus` |
| `case.capture.requested` | 공개 URL의 새 캡처 버전 요청 | `caseId` |
| `case.capture.completed` | 제한 응답과 artifact 집합 저장·SHA-256 기록 완료 | `caseId`, `contentType`, `sizeBytes`, `sha256`, `artifacts` |
| `case.capture.downloaded` | 원본 재검증 뒤 단기 다운로드 승인 발급 | `caseId`, `captureType`, `expiresAt`, `requestedBySubjectHash`, `sha256` |
| `case.capture.artifact.downloaded` | artifact 전체 재검증 뒤 단기 다운로드 승인 발급 | `caseId`, `captureType`, `artifactKind`, `expiresAt`, `requestedBySubjectHash`, `sha256` |
| `case.capture.failed` | 네트워크·HTTP·정책 수집 실패 종결 | `caseId`, `errorCode` |
| `case.evidence.attachment.created` | 사건 첨부 업로드 세션·버전 생성 | `caseId` |
| `case.evidence.attachment.quarantined` | 실바이트 크기·MIME·SHA·signature 검증 통과 | `caseId` |
| `case.evidence.attachment.verified` | 첨부 ClamAV 검사 통과 | `caseId` |
| `case.evidence.attachment.available` | 제한 형식 검사와 불변 복사 완료 | `caseId`, `formatValidator` |
| `case.evidence.attachment.rejected` | 만료·무결성·악성·구조 검사 실패 | `caseId`, `failureCode` |
| `case.response.created` | 최초 대응 초안 생성 | `caseId`, `responseType`, `revisionNumber` |
| `case.response.revised` | 변경 내용의 새 리비전 추가 | `caseId`, `revisionNumber` |
| `case.response.approved` | 현재 리비전 명시 승인 | `caseId`, `revisionNumber` |
| `case.response.delivery.requested` | 승인 스냅샷의 신규 발송 또는 실패 재시도 | `caseId`, `responseId`, `revisionNumber`, `attempts` |
| `case.response.delivery.submitted` | 공급자 message ID와 제출 시각 기록 | `caseId`, `responseId`, `provider`, `providerMessageId` |
| `case.response.delivery.delivered` | 공급자 전달 완료 결과 | `caseId`, `responseId`, `status` |
| `case.response.delivery.bounced` | 공급자 반송 결과 | `caseId`, `responseId`, `status` |
| `case.response.delivery.failed` | 호출 또는 제출 뒤 실패 | `caseId`, `responseId`, `failureCode`, `attempts` |
| `case.response.inbound.recorded` | 발송에 연결된 외부 응답 기록 | `caseId`, `responseId`, `inboundResponseId`, `receivedAt` |
| `license.created` | 구조화 라이선스 Draft 생성 | `workId`, `revisionNumber`, `status` |
| `license.renewal.created` | Accepted 최신 계약에서 다음 Draft 리비전 생성 | `workId`, `renewedFromLicenseId`, `renewalRootLicenseId`, `revisionNumber` |
| `license.acceptance.session.created` | 정확한 Issued 리비전에 구매자 제한 세션 생성 | `sessionId`, `licenseRevisionNumber`, `expiresAt` |
| `license.acceptance.session.cancelled` | 유효한 대기 세션 취소 | `sessionId`, `status` |
| `license.acceptance.session.expired` | 만료된 대기 세션 상태 확정 | `sessionId`, `status` |
| `license.acceptance.completed` | 클릭랩 증적과 라이선스 수락 완료 | `sessionId`, `licenseRevisionNumber`, `signatureMethod`, `acceptanceEvidenceSha256` |
| `license.signature.envelope.created` | 불변 발급 PDF로 외부 공급자 봉투 생성 | `envelopeId`, `licenseDocumentId`, `licenseRevisionNumber`, `provider`, `status` |
| `license.signature.envelope.status.changed` | 인증된 공급자 이벤트로 봉투 상태 전이 | `envelopeId`, `fromStatus`, `toStatus`, `providerEventId` |
| `license.signature.completed` | 완료 문서 해시·증명 ID 보존과 조건부 라이선스 수락 | `envelopeId`, `licenseRevisionNumber`, `completedDocumentSha256`, `completionProofId`, `licenseTransitioned` |
| `license.signature.artifact.downloaded` | WORM 상태·metadata·전체 SHA-256 검증 뒤 인증된 산출물 다운로드 | `envelopeId`, `licenseRevisionNumber`, `artifactKind`, `sha256`, `downloadedBySubjectHash` |
| `license.template.created` | 재사용 조건 템플릿 리비전 1 생성 | `revisionNumber` |
| `license.template.revised` | 템플릿의 다음 불변 리비전 추가 | `revisionNumber`, `revisedBySubject` |
| `license.status.changed` | 라이선스 발급·수락·취소 | `workId`, `fromStatus`, `toStatus` |
| `license.document.created` | 라이선스 리비전의 불변 PDF 스냅샷 생성 | `licenseId`, `workId`, `licenseRevisionNumber`, `documentSha256` |
| `license.document.downloaded` | 재현 SHA 검증을 통과한 PDF 다운로드 | `licenseId`, `downloadedBySubject`, `documentSha256` |
| `notification.created` | 만료 또는 신규 탐지의 개인별 알림·전달 원장 생성 | `type`과 유형별 `licenseId|detectionId`, 선택적 `workId|validUntil` |
| `notification.read` | 수신 주체가 알림을 최초 읽음 처리 | `type`과 유형별 식별자 |
| `notification.delivery.sent` | 이메일 공급자 전달 완료 | `notificationId`, `channel`, `provider` |
| `notification.delivery.failed` | 이메일 공급자 전달 실패와 재시도 예약 | `notificationId`, `channel`, `attempts` |
| `subscription.changed` | 인증된 공급자 이벤트가 새 entitlement 리비전에 적용됨 | `provider`, `providerEventId`, `revisionNumber`, `plan`, `status` |
| `workspace.deletion.requested` | 보존 정책과 유예 시각 고정 | `deletableObjects`, `retainedObjects`, `scheduledFor` |
| `workspace.deletion.started` | 객체 삭제·DB 정리 시도 시작 | `attempt` |
| `workspace.deletion.failed` | 재실행 가능한 삭제 실패 | `attempt` |
| `workspace.deletion.cancelled` | 유예 또는 실패 요청 취소 | 없음 |
| `workspace.deletion.completed` | 비보존 삭제·접근 제거 완료 | `retainedObjects`, `retainedWorks` |
| `evidence.package.created` | 사건 기록의 불변 manifest 생성 | `caseId`, `workId`, `manifestSha256` |
| `evidence.package.downloaded` | JSON·CSV·PDF·원본 포함 ZIP 다운로드 요청 | `format`, `downloadedBySubject`, `manifestSha256` |

이벤트에는 사용자 메모, 작품 제목·설명·공개 URL, 구매자 개인정보와 발견 URL을 넣지 않는다. 후속 소비자가 필요하면 `workspaceId`, aggregate 유형과 ID로 권한을 확인한 뒤 원본 데이터를 조회한다.

`detection.created`는 Inbox Worker의 `DetectionNotificationService`가 소비한다. Worker는 이벤트에 URL이나 작품명을 요구하지 않고 작업공간·탐지 ID로 현재 탐지, 작품과 Membership을 다시 조회한다. 사용자별 설정에서 두 채널이 모두 꺼진 수신자는 건너뛰며, 생성되는 멱등 키는 탐지 ID와 수신 subject를 함께 고정한다. 알림 본문에는 작품명과 정규화 도메인만 사용하고 발견 URL은 복제하지 않는다.

## 원자성 경계

도메인 서비스가 aggregate와 이벤트를 저장소의 단일 `save` 호출에 전달한다. PostgreSQL 작품·Vault·탐지·사건·캡처·사용자 첨부·대응 문서·발송/수신·라이선스·라이선스 문서·구매자 수락 세션·증거 저장소는 다음 작업을 하나의 트랜잭션으로 실행한다.

1. 업무 레코드 insert 또는 update. 작품 메타데이터 변경이면 다음 전체 리비전 스냅샷도 insert
2. 사건이면 신규 타임라인, 캡처·사용자 첨부 요청이면 advisory lock 기반 다음 버전, 라이선스면 허용 도메인 insert, 라이선스 문서면 리비전별 유일성 확인, 구매자 수락이면 세션·라이선스 행을 함께 조건부 전이
3. Outbox 이벤트 insert
4. commit

중간 SQL이 실패하면 전체 트랜잭션이 rollback된다. 인메모리 저장소는 개발 폴백이므로 이벤트를 영속화하거나 발행하지 않는다.

## claim과 재시도

`PostgresOutboxRepository`는 발행 가능한 행을 `FOR UPDATE SKIP LOCKED`로 선택하고 작업자 ID와 임대 만료 시각을 기록한다. 여러 작업자가 동시에 실행되어도 같은 시점에 같은 행을 claim하지 않는다.

- claim 시 `attempts` 증가
- 성공 시 `published_at` 기록 및 claim 해제
- 실패 시 `last_error`, `available_at` 기록 및 claim 해제
- 재시도 지연: `baseDelay × 2^(attempts-1)`, 최대 지연 상한 적용
- 작업자가 중단되면 `claimed_until` 이후 다른 작업자가 다시 claim

전달 의미는 at-least-once이다. 발행 성공 후 완료 기록 전에 작업자가 중단될 수 있으므로 소비자는 이벤트 `id`로 중복을 제거한다.

## Worker 실행

`DATABASE_URL`이 있을 때 Worker가 시작 시 마이그레이션을 적용하고 Outbox polling을 시작한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
pnpm start:worker
```

| 환경 변수 | 기본값 | 역할 |
| --- | ---: | --- |
| `WORKER_POLL_INTERVAL_MS` | `1000` | poll 간격 |
| `OUTBOX_WORKER_ID` | `worker-{pid}` | claim 소유자 |
| `OUTBOX_BATCH_SIZE` | `50` | 한 번에 claim할 최대 행 |
| `OUTBOX_LEASE_DURATION_MS` | `30000` | claim 임대 시간 |
| `OUTBOX_RETRY_BASE_DELAY_MS` | `1000` | 첫 재시도 지연 |
| `OUTBOX_MAX_RETRY_DELAY_MS` | `900000` | 재시도 최대 지연 |
| `OUTBOX_QUEUE_URL` | 없음 | 설정 시 SQS publisher 활성화 |
| `AWS_REGION` | SDK 설정 체인 | SQS 리전 |
| `OUTBOX_SQS_ENDPOINT` | AWS 기본 endpoint | LocalStack 등 호환 endpoint |
| `INBOX_QUEUE_URL` | 없음 | 설정 시 SQS consumer 활성화 |
| `INBOX_CONSUMER_NAME` | `artist-guild-worker` | 멱등 처리 소비자 이름 |
| `INBOX_LEASE_DURATION_MS` | `60000` | 처리 claim 임대 시간 |
| `INBOX_MAX_MESSAGES` | `10` | receive당 최대 메시지 |
| `INBOX_WAIT_TIME_SECONDS` | `20` | SQS long polling 시간 |
| `INBOX_SQS_ENDPOINT` | AWS 기본 endpoint | 소비용 호환 endpoint |
| `VAULT_SOURCE_BUCKET` | 없음 | Vault 검사 대상 S3 bucket |
| `VAULT_PUBLIC_BUCKET` | 없음 | WebP 파생본 대상 S3 bucket |
| `VAULT_KMS_KEY_ID` | 없음 | source copy KMS key |
| `VAULT_PUBLIC_KMS_KEY_ID` | source key | 파생본 PUT KMS key |
| `DERIVATIVE_MAX_DIMENSION` | `2048` | 파생본 한 변 최대 px |
| `DERIVATIVE_MAX_INPUT_BYTES` | `104857600` | 파생본 입력 byte 상한 |
| `DERIVATIVE_MAX_INPUT_CHANNELS` | `5` | 파생본 decoder channel 상한 |
| `DERIVATIVE_MAX_INPUT_PIXELS` | `100000000` | 파생본 decoder 픽셀 상한 |
| `DERIVATIVE_MAX_OUTPUT_BYTES` | `16777216` | 파생본 출력 byte 상한 |
| `DERIVATIVE_TIMEOUT_MS` | `30000` | 파생본 처리 timeout |
| `PDF_DERIVATIVE_RENDER_SCALE` | `2` | PDF 첫 페이지 기본 render 배율 |
| `PDF_DERIVATIVE_MAX_RENDER_PIXELS` | `16777216` | PDF canvas 픽셀 상한 |
| `PSD_DERIVATIVE_MAX_SOURCE_PIXELS` | `25000000` | PSD renderer 원본 픽셀 상한 |
| `PSD_DERIVATIVE_MAX_DECODED_BYTES` | `134217728` | PSD composite 복원 byte 상한 |
| `IMAGE_SANDBOX_SERVICE_URL` | 없음 | 설정 시 전용 이미지 container gateway 사용 |
| `IMAGE_SANDBOX_SERVICE_TIMEOUT_MS` | `60000` | Worker의 전체 이미지 service 요청 timeout |
| `IMAGE_SANDBOX_AUTH_TOKEN` | 없음 | Worker와 image service의 공유 Bearer token |
| `GOOGLE_VISION_WEB_DETECTION_ENABLED` | `false` | 명시적 Google Web Detection 활성화 |
| `GOOGLE_CLOUD_QUOTA_PROJECT` | 없음 | Google API quota project |
| `GOOGLE_VISION_MAX_INPUT_BYTES` | `7340032` | Base64 inline WebP 입력 상한 |
| `GOOGLE_VISION_MAX_RESPONSE_BYTES` | `4194304` | 공급자 JSON 응답 상한 |
| `GOOGLE_VISION_MAX_RESULTS` | `50` | 공급자 요청 결과 수 |
| `GOOGLE_VISION_MAX_NORMALIZED_RESULTS` | `100` | 호출당 내부 결과 상한 |
| `GOOGLE_VISION_TIMEOUT_MS` | `30000` | ADC·HTTP 전체 timeout |
| `VAULT_PUBLICATION_BACKFILL_BATCH_SIZE` | `10` | validated 이벤트 backfill 후보 수 |
| `VAULT_PUBLICATION_BACKFILL_RETRY_DELAY_MS` | `30000` | publication 실패 receipt 재조회 지연 |
| `VAULT_PUBLICATION_BACKFILL_MAX_ATTEMPTS` | `5` | publication backfill 자동 claim 상한 |
| `VAULT_FORMAT_BACKFILL_BATCH_SIZE` | `10` | verified 이벤트 backfill 후보 수 |
| `VAULT_FORMAT_BACKFILL_RETRY_DELAY_MS` | `30000` | 실패 receipt 재조회 지연 |
| `VAULT_FORMAT_BACKFILL_MAX_ATTEMPTS` | `5` | backfill 자동 claim 최대 횟수 |
| `CLAMAV_HOST` | 없음 | 설정 시 Vault 악성 검사 handler 활성화 |
| `CLAMAV_PORT` | `3310` | clamd TCP port |
| `CLAMAV_TIMEOUT_MS` | `120000` | 파일별 검사 timeout |
| `CLAMAV_MAX_STREAM_BYTES` | `104857600` | INSTREAM 전송 상한 |
| `PNG_MAX_STREAM_BYTES` | `104857600` | PNG 객체 읽기 상한 |
| `PNG_MAX_CHUNK_BYTES` | `67108864` | PNG 단일 청크 상한 |
| `PNG_MAX_CHUNKS` | `10000` | PNG 청크 수 상한 |
| `PNG_MAX_WIDTH` | `32768` | PNG 너비 상한 |
| `PNG_MAX_HEIGHT` | `32768` | PNG 높이 상한 |
| `PNG_MAX_PIXELS` | `100000000` | PNG 전체 픽셀 상한 |
| `JPEG_MAX_STREAM_BYTES` | `104857600` | JPEG 객체 읽기 상한 |
| `JPEG_MAX_SEGMENT_BYTES` | `16777216` | JPEG marker segment 상한 |
| `JPEG_MAX_MARKERS` | `10000` | JPEG marker 수 상한 |
| `JPEG_MAX_WIDTH` | `32768` | JPEG 너비 상한 |
| `JPEG_MAX_HEIGHT` | `32768` | JPEG 높이 상한 |
| `JPEG_MAX_PIXELS` | `100000000` | JPEG 전체 픽셀 상한 |
| `WEBP_MAX_STREAM_BYTES` | `104857600` | WebP 객체 읽기 상한 |
| `WEBP_MAX_CHUNK_BYTES` | `67108864` | WebP RIFF chunk 상한 |
| `WEBP_MAX_CHUNKS` | `10000` | WebP chunk 수 상한 |
| `WEBP_MAX_WIDTH` | `32768` | WebP 너비 상한 |
| `WEBP_MAX_HEIGHT` | `32768` | WebP 높이 상한 |
| `WEBP_MAX_PIXELS` | `100000000` | WebP 전체 픽셀 상한 |
| `WEBP_MAX_ANIMATION_FRAMES` | `500` | Animated WebP 최대 프레임 수 |
| `WEBP_MAX_ANIMATION_DURATION_MS` | `300000` | 한 loop의 duration 합계 |
| `WEBP_MAX_ANIMATION_DECODED_PIXELS` | `500000000` | frame 픽셀 수 합계 |
| `TIFF_MAX_STREAM_BYTES` | `104857600` | TIFF 객체 읽기 상한 |
| `TIFF_MAX_ENTRY_VALUE_BYTES` | `67108864` | TIFF IFD entry value 상한 |
| `TIFF_MAX_IFD_ENTRIES` | `4096` | TIFF IFD당 entry 수 상한 |
| `TIFF_MAX_IFDS` | `64` | TIFF IFD chain 길이 상한 |
| `TIFF_MAX_WIDTH` | `32768` | TIFF 너비 상한 |
| `TIFF_MAX_HEIGHT` | `32768` | TIFF 높이 상한 |
| `TIFF_MAX_PIXELS` | `100000000` | TIFF 전체 픽셀 상한 |
| `PSD_MAX_STREAM_BYTES` | `104857600` | PSD 객체 읽기 상한 |
| `PSD_MAX_COLOR_MODE_BYTES` | `16777216` | PSD color mode data 상한 |
| `PSD_MAX_RESOURCE_BYTES` | `67108864` | PSD image resources 상한 |
| `PSD_MAX_RESOURCE_BLOCKS` | `10000` | PSD image resource block 수 상한 |
| `PSD_MAX_LAYER_MASK_BYTES` | `67108864` | PSD layer/mask section 상한 |
| `PSD_MAX_RLE_ROWS` | `1000000` | PSD composite RLE row 수 상한 |
| `PSD_MAX_DECODED_BYTES` | `536870912` | PSD 예상 composite 복원 크기 상한 |
| `PSD_MAX_WIDTH` | `30000` | PSD 너비 상한 |
| `PSD_MAX_HEIGHT` | `30000` | PSD 높이 상한 |
| `PSD_MAX_PIXELS` | `100000000` | PSD 전체 픽셀 상한 |
| `PDF_MAX_STREAM_BYTES` | `104857600` | PDF 격리 프로세스 입력 상한 |
| `PDF_MAX_HEAP_MB` | `256` | PDF parser 자식 V8 heap MiB |
| `PDF_SANDBOX_TIMEOUT_MS` | `30000` | 입력 전달 후 parser timeout |
| `PDF_MAX_PAGES` | `500` | PDF page 수 상한 |
| `PDF_MAX_PAGE_DIMENSION` | `20000` | PDF page 한 변의 point 상한 |
| `PDF_MAX_OPERATORS` | `1000000` | PDF 전체 page operator 수 상한 |
| `PDF_MAX_IMAGE_PIXELS` | `100000000` | PDF.js image decoder 픽셀 상한 |
| `PDF_SANDBOX_SERVICE_URL` | 없음 | 설정 시 전용 PDF container gateway 사용 |
| `PDF_SANDBOX_SERVICE_TIMEOUT_MS` | `60000` | Worker의 전체 PDF service 요청 timeout |
| `PDF_SANDBOX_AUTH_TOKEN` | 없음 | Worker와 PDF service의 공유 Bearer token |

`OUTBOX_QUEUE_URL`이 없으면 `JsonLineOutboxPublisher`가 이벤트를 표준 출력으로 발행한다. URL이 있으면 AWS SDK v3 기반 `SqsOutboxPublisher`를 선택한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
OUTBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
pnpm start:worker
```

SQS 메시지 본문은 버전이 포함된 Outbox 이벤트 JSON이다. `eventId`, `eventType`, `eventVersion`, `workspaceId`, `aggregateType`을 message attribute로 함께 보낸다.

FIFO queue URL이 `.fifo`로 끝나면 이벤트 ID 기반 `MessageDeduplicationId`와 aggregate 기반 `MessageGroupId`를 SHA-256 키로 생성한다. FIFO 중복 제거 구간 이후의 재전달 가능성은 남으므로 소비자는 이벤트 ID 멱등 처리를 구현해야 한다.

Worker 실행 역할에는 발행 queue의 `sqs:SendMessage`와 소비 queue의 `sqs:ReceiveMessage`, `sqs:DeleteMessage`, `sqs:GetQueueAttributes` 권한이 필요하다. 장기 access key를 환경 변수나 저장소에 넣지 않고 배포 환경의 IAM role을 사용한다.

## SQS와 DLQ 배포

[`deploy/aws/sqs-outbox.yaml`](../deploy/aws/sqs-outbox.yaml)은 다음 리소스를 정의한다.

- 서버 측 암호화를 사용하는 표준 SQS queue
- 14일 보존하는 dead-letter queue
- 소비 실패 5회 이후 DLQ로 보내는 redrive policy
- 20초 long polling과 60초 visibility timeout

```bash
aws cloudformation deploy \
  --template-file deploy/aws/sqs-outbox.yaml \
  --stack-name artist-guild-events-dev \
  --parameter-overrides EnvironmentName=dev
```

Outbox publisher 자체의 SQS 전송 실패는 PostgreSQL `available_at` 기반으로 재시도한다. SQS 전송 성공 후 소비자가 처리하지 못한 메시지는 source queue의 redrive policy에 따라 DLQ로 이동한다. 두 재시도 계층은 서로 다른 실패 구간을 담당한다.

## Inbox 멱등 소비

`INBOX_QUEUE_URL`을 설정하면 Worker가 SQS long polling과 메시지 삭제 루프를 함께 시작한다.

```bash
DATABASE_URL=postgresql://artist_guild:artist_guild@127.0.0.1:5432/artist_guild \
AWS_REGION=ap-northeast-2 \
INBOX_QUEUE_URL=https://sqs.ap-northeast-2.amazonaws.com/123456789012/dev-artist-guild-events \
pnpm start:worker
```

소비 순서:

1. JSON 본문과 이벤트 유형·버전·시각·payload를 검증한다.
2. `(consumer_name, event_id)` receipt를 claim한다.
3. 새 이벤트면 handler를 실행하고 `completed`로 기록한다.
4. 이미 완료된 이벤트면 handler를 건너뛴다.
5. 처리 또는 완료 중복 메시지만 SQS에서 삭제한다.
6. 처리 중 충돌, 잘못된 메시지와 handler 실패는 삭제하지 않아 SQS 재시도·DLQ 대상으로 남긴다.

Worker는 `vault.file.quarantined`, `vault.file.verified`, `vault.file.validated`를 실제 업무 handler로 처리한다. 격리 객체를 ClamAV에 스트리밍하고 clean이면 `verified`, infected이면 `rejected`와 새 이벤트를 원자 저장한다. 허용된 6개 형식의 `verified` 파일은 다시 스트리밍해 제한 구조를 검사하고 `validated` 또는 `rejected`로 전환한다. PDF는 `PDF_SANDBOX_SERVICE_URL`이 있으면 원본을 전용 container gateway에 스트리밍하고, 없으면 별도 PDF.js 자식 프로세스를 사용한다. 검증된 source는 불변 key로 복사하고 JPEG·PNG·WebP·TIFF, PDF 첫 페이지와 지원되는 8-bit PSD composite는 `IMAGE_SANDBOX_SERVICE_URL`의 인증된 container gateway에서 제한 WebP로 재인코딩해 `available`로 전환한다. 운영 환경은 이미지 service URL이나 token이 없으면 publication handler를 조립하지 않고 fail-closed하며 이미지 서비스 자체도 token 없이 시작되지 않는다. 비운영 환경의 로컬 Sharp fallback은 raster만 처리한다. renderer 정책 밖의 정상 PSD는 source만 승격하고 `validated`를 유지한다. Google Vision이 명시적으로 활성화되면 `vault.file.available`과 `work.activated`가 최신 공개 WebP만 사용한 최초 Web Detection을 실행한다. provider 결과는 같은 Inbox handler에서 Detection·Outbox로 저장하고, service의 비정상 상태·응답·timeout은 Inbox·SQS 재시도 대상이 된다. 그 외 이벤트는 구조화 로그 경계로 처리한다.

`VAULT_SOURCE_BUCKET`이 구성되면 Worker는 과거 `vault.file.verified` Outbox 이력도 별도로 polling한다. SQS와 backfill은 동일한 consumer 이름과 이벤트 ID로 Inbox receipt를 claim하므로 동시에 같은 이벤트를 발견해도 한쪽만 handler를 실행한다. 실패 이벤트는 설정된 지연 뒤 최대 횟수까지 다시 후보가 되고, 한도에 도달하면 운영자 확인을 위해 실패 receipt로 남는다. backfill 완료 전에는 해당 Outbox 이력을 보존해야 한다.

`VAULT_SOURCE_BUCKET`과 `VAULT_PUBLIC_BUCKET`이 모두 구성되면 같은 방식으로 과거 `vault.file.validated` 이력도 publication 대상으로 polling한다. 두 backfill은 이벤트 유형이 다르고 동일한 Inbox 멱등 경계를 사용한다.

S3 읽기·ClamAV 연결·timeout·프로토콜 또는 형식 검사 스트림 오류가 발생하면 handler가 실패한다. Inbox receipt는 `failed`와 attempts를 기록하고 SQS 메시지는 삭제하지 않는다. 재전달 시 파일이 해당 처리 전 상태면 다시 검사한다. 상태 저장 후 receipt 완료 전에 중단된 경우에는 이미 다음 상태로 전이된 파일을 재검사하지 않고 receipt만 완료한다. 구조 위반은 재시도 대상 장애가 아니라 결정적 `rejected` 결과다.

Inbox receipt는 정상적인 완료 후 중복 전달을 차단한다. handler의 외부 부수 효과와 `completed` 기록 사이에 프로세스가 중단되는 경우까지 exactly-once로 만들지는 않으므로, 외부 API 호출도 공급자 멱등 키로 보호해야 한다.

## 검증

- Dispatcher 성공·실패 혼합 처리
- 시도 횟수 기반 지수 백오프
- 표준·FIFO SQS 명령과 message attribute
- SQS 오류를 Dispatcher 재시도로 전파
- 유효 메시지 처리·삭제와 완료 중복 건너뛰기
- 처리 중·실패·잘못된 메시지의 SQS 잔류
- 실제 PostgreSQL에 핵심 흐름 이벤트 7개 원자 저장
- Vault 격리 상태와 `vault.file.quarantined` 이벤트 원자 저장
- Vault `verified`·악성 `rejected` 상태와 후속 이벤트 원자 저장
- Vault 이미지 `validated`·구조 `rejected` 상태와 후속 이벤트 원자 저장
- Vault source 승격·WebP 파생본 `available`과 후속 이벤트 원자 저장
- source·파생본 S3 checksum·KMS 명령과 publication 재전달 멱등성
- URL 캡처 요청·성공·실패 이벤트와 종결 상태의 원자 저장, Worker 재전달 멱등성
- Vault handler 실패 시 SQS 잔류와 Inbox attempts 재시도
- 이벤트 claim과 `published_at` 완료 기록
- Outbox insert 실패 시 aggregate insert도 rollback
- PostgreSQL Inbox가 같은 이벤트의 handler를 소비자별 한 번만 실행
- verified Outbox backfill의 실패 지연·최대 시도와 동시 Worker claim
- 기존 도메인, API, Memory 저장소 회귀 테스트

## 다음 단계

1. 추가 업무별 통합 이벤트 handler
2. 외부 공급자 멱등 키와 처리 상태 연결
3. Outbox·Inbox 완료 행 보존·정리 정책
4. 메트릭과 미발행·미처리 이벤트 지연 알림

DLQ 상태 조회·속도 제한 redrive·취소 명령과 최소 IAM 범위는 [SQS DLQ 점검·재처리](./sqs-dlq-redrive.md)에 구현·정리되어 있다.

참고: [AWS SDK v3 `SendMessageCommand`](https://docs.aws.amazon.com/goto/SdkForJavaScriptV3/sqs-2012-11-05/SendMessage), [Amazon SQS DLQ](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html)
