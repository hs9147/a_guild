# 작품 창작 출처와 메타데이터 리비전

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.2 |
| 기준일 | 2026-10-03 |
| 구현 상태 | 작가 계정·창작일·최초 공개일·공개 URL·AI 자기신고·추가 전용 리비전 완료 |
| 마이그레이션 | `030_work_provenance`, `031_work_provenance_revision_guard`, `060_work_ai_disclosure`, `080_work_media_credits` |

## 1. 목적

작품을 서버에 등록한 시각과 사용자가 주장하는 창작 시각을 분리하고, 누가 어떤 메타데이터를 언제 입력·변경했는지 보존한다. 이 기록은 증거 패키지의 출처 자료이지만 저작권 등록이나 권리 귀속의 법적 보증은 아니다.

## 2. 현재 스냅샷

작품은 다음 출처 필드를 가진다.

- `medium`: 매체 구분, 미기재/과거 데이터는 `unspecified`
- `contributors`: 사용자 기재 표시명·역할 목록, 최대 50개. 등록 주체·권리 귀속·신원 확인과 별개이며 과거 데이터는 빈 배열
- `createdAt`: 서버 시계로 기록한 변경 불가 등록 시각
- `createdBySubject`: 인증된 OIDC subject, 변경 불가
- `authoredAt`: 사용자가 입력한 창작 시각
- `firstPublishedAt`: 사용자가 입력한 최초 공개 시각
- `publicationUrls`: 공개 위치의 HTTP·HTTPS URL, 최대 20개
- `aiDisclosure`: 사용자의 AI 관련 자기신고 구분, 선택적 사용 도구·과정 설명, 실제 선언 주체·시각
- `currentRevisionNumber`: 현재 메타데이터 리비전
- `revisions`: 제목·설명·창작/공개 시각·공개 URL의 추가 전용 전체 이력

`firstPublishedAt`은 `authoredAt`보다 빠를 수 없다. 두 사용자 시각은 요청 처리 시점보다 미래일 수 없다. URL은 자격 증명을 허용하지 않고 fragment와 기본 포트를 제거한 뒤 중복을 제거한다.

이전 클라이언트의 생성 요청 `createdAt`은 한시적으로 `authoredAt` 별칭으로 받는다. 응답의 `createdAt`은 항상 서버 등록 시각이므로 새 클라이언트는 `authoredAt`을 사용해야 한다.

## 3. 리비전 규칙

작품 생성 시 리비전 1을 만든다. 이후 매체·참여 크레딧·제목·설명·창작일·최초 공개일·공개 URL·AI 자기신고가 실제로 바뀔 때만 번호를 1 올리고 다음 필드의 전체 스냅샷을 추가한다.

- `revisionNumber`
- `changedBySubject`
- `changedAt`
- 해당 시점의 매체와 참여 크레딧
- 해당 시점의 제목·설명·창작일·최초 공개일·공개 URL
- 해당 시점의 `Human|AI-assisted|AI-generated|Mixed|Not declared` 자기신고와 선언 주체·시각, 선택적 도구·과정

AI 값은 사용자의 자기신고이며 시스템의 생성 여부 판정이 아니다. 제목처럼 무관한 메타데이터만 바꿀 때는 이전 AI 선언 주체·시각을 유지하고, AI 신고 객체를 명시적으로 바꿀 때만 현재 변경 주체·서버 시각으로 갱신한다.

동일 값 PATCH는 멱등 처리하며 새 리비전을 만들지 않는다. 작품 상태 변경도 메타데이터 리비전을 만들지 않는다. 이전 리비전 UPDATE는 PostgreSQL trigger가 거부한다.

현재 `works` 행의 메타데이터를 변경할 때는 정확히 다음 번호의 `work_metadata_revisions` 스냅샷이 같은 트랜잭션에 먼저 존재해야 한다. 번호만 올리거나 스냅샷과 다른 값을 저장하는 직접 SQL은 `031_work_provenance_revision_guard`가 거부한다.

## 4. API

| 메서드 | 경로 | 동작 |
| --- | --- | --- |
| `POST` | `/v1/works` | 인증 주체를 생성자로 고정하고 리비전 1 생성 |
| `GET` | `/v1/works/{workId}` | 현재 스냅샷과 전체 리비전 조회 |
| `PATCH` | `/v1/works/{workId}` | 메타데이터 변경을 새 리비전으로 추가 |
| `PATCH` | `/v1/works/{workId}/status` | 상태만 변경하고 메타데이터 리비전 유지 |

모든 경로는 Workspace Membership과 역할 권한을 확인한다. 생성·수정 Outbox payload에는 제목·설명·URL을 넣지 않으며, 후속 소비자는 작업공간 권한을 확인한 뒤 원본을 조회한다.

## 5. 증거 패키지 연결

새 증거 manifest는 현재 작품 스냅샷과 전체 메타데이터 리비전을 포함한다. CSV와 PDF에는 작가 계정, 서버 등록 시각, 사용자 입력 창작일, 최초 공개일, 공개 URL, AI 자기신고·도구·과정·선언 주체/시각과 리비전별 변경 주체·시각을 표시한다. 기존에 생성된 manifest에 새 필드가 없어도 렌더러는 `legacy-unknown`, `not_declared`와 빈 배열을 사용해 계속 다운로드할 수 있다.

## 6. 검증 범위

- 인메모리 생성·정규화·미래 시각·시간 역전·위험 URL 거부
- API 생성·상세·PATCH·목록과 인증 주체 고정
- PostgreSQL 리비전 round trip, Outbox 원자성, 교차 Workspace RLS
- 생성 주체·서버 시각 변경 거부, 이전 리비전 UPDATE 거부
- 리비전 스냅샷 없는 직접 메타데이터 변경 거부
- JSON·CSV·4페이지 A4 PDF에 출처와 리비전 표시
