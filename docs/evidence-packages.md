# Artist Guild 증거 패키지

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.5 |
| 기준일 | 2026-08-02 |
| 구현 상태 | 서명 manifest, JSON·CSV·PDF, 불변 저장·RLS·다운로드 감사 완료 |

## 1. 목적과 한계

사건 생성 이후의 작품·파일·탐지·타임라인·관련 라이선스 기록을 한 시점의 스냅샷으로 고정한다. 기본 패키지에는 원본 파일 바이트를 넣지 않고 파일명·형식·크기·버전·서버 수신 시각·SHA-256만 포함한다.

이 패키지는 분쟁 검토를 돕는 기록이다. 해시·시각·서명은 변경 탐지 수단이며 공식 저작권 등록, 권리 귀속 또는 침해 여부의 법적 보증이 아니다.

## 2. Manifest 구성

`schemaVersion: 1` manifest에는 다음 자료를 저장한다.

- 패키지·작업공간 식별자, 생성 시각과 생성 주체
- 작품 제목·설명·상태, 작가 계정, 서버 등록 시각, 사용자 입력 창작일·최초 공개일·공개 URL
- 제목·설명·창작/공개 메타데이터 전체 리비전과 변경 주체·시각
- 공개되지 않는 내부 object key를 제거한 파일 버전·무결성 메타데이터
- 발견 URL·도메인·공급자·일치 유형·수집 시각·사용자 판정
- 사건 공개 URL 캡처의 요청·성공·실패 버전, 최종 URL·형식·크기·SHA-256
- `available`까지 검증된 사용자 제출 증거의 파일명·형식·크기·버전·제출자·메모·SHA-256
- 승인된 대응 문서의 유형·승인 리비전·채널·수신처·제목·승인 주체·시각
- 대응 발송의 고정 승인 리비전·공급자 message ID·시도·제출·전달/반송/실패 결과
- 발송에 연결된 외부 수신 응답의 채널·발신자·제목·본문·수신/기록 시각
- 사건 상태와 순서가 고정된 전체 타임라인
- 탐지 도메인에 exact 또는 명시적 하위 도메인 규칙으로 연결된 라이선스
- 시스템 생성, 공급자 기록, 사용자 제출을 구분하는 `recordOrigins`
- 법적 효력과 탐지 결과에 관한 고지문

생성 뒤 원본 업무 데이터가 바뀌어도 기존 manifest는 바뀌지 않는다. 새 시점 기록은 새 증거 패키지로 생성한다.

## 3. 무결성 봉인

객체 key를 사전순으로 정렬한 canonical JSON UTF-8 바이트를 기준으로 두 값을 계산한다.

1. 공개 비교용 `manifestSha256`
2. 서버 관리 비밀키 기반 `HMAC-SHA-256` 서명

조회와 모든 다운로드 전에 현재 manifest를 다시 계산해 해시·서명·키 ID가 일치하는지 확인한다. 실패하면 `409`로 차단한다. 활성 키는 새 패키지를 서명하고 `EVIDENCE_VERIFICATION_KEYS_JSON`의 이전 키는 과거 패키지 검증에만 사용한다.

HMAC은 서버가 보유한 기록의 내부 진본성 검증 방식이며 제3자가 서버 비밀키 없이 독립적으로 서명을 검증하는 공개키 서명은 아니다. 외부 독립 검증이 필요한 단계에서는 Ed25519 또는 KMS 비대칭 서명으로 알고리즘 버전을 추가한다.

## 4. 출력 형식

| 형식 | 내용 |
| --- | --- |
| JSON | manifest, 무결성 봉인과 패키지 메타데이터 전체 |
| CSV | 작품 출처·메타데이터 리비전·파일·탐지·캡처·사용자 첨부·승인 대응·발송/수신·사건·라이선스 핵심 필드의 장기형 데이터 |
| PDF | 작품 출처·메타데이터 리비전, 사용자 제출 증거와 대응 발송/수신 원장을 포함한 A4 요약, 섹션·페이지 번호·manifest hash footer |

PDF는 TTF·OTF 한글 폰트를 subset 임베딩한다. 원격 이미지·스크립트·HTML을 해석하지 않고 PDF drawing API로 텍스트와 도형만 생성한다. 긴 URL·해시·메모는 폭에 맞춰 줄바꿈하며 페이지 끝에 제목만 남지 않게 섹션 최소 공간을 확보한다. QA에서는 성공·실패 캡처 2개, 사용자 첨부와 승인 대응 문서, 사건 타임라인 24개를 포함한 4페이지 문서를 Poppler로 PNG 렌더링해 겹침·잘림·페이지 footer를 확인했다.

기존 저장 manifest에 작품 출처 필드가 없는 경우 CSV·PDF 렌더러는 생성 주체를 `legacy-unknown`, 공개 URL과 리비전을 빈 배열로 취급해 이전 패키지의 다운로드 호환성을 유지한다.

## 5. API와 권한

| 메서드 | 경로 | 권한 | 동작 |
| --- | --- | --- | --- |
| `GET` | `/v1/cases/{caseId}/evidence-packages` | `read` | 사건별 패키지 목록 |
| `POST` | `/v1/cases/{caseId}/evidence-packages` | `write` | 현재 기록 스냅샷 생성 |
| `GET` | `/v1/evidence-packages/{packageId}` | `read` | 무결성 검증 후 상세 조회 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.json` | `read` | JSON 다운로드 |
| `GET` | `/v1/evidence-packages/{packageId}/manifest.csv` | `read` | UTF-8 BOM CSV 다운로드 |
| `GET` | `/v1/evidence-packages/{packageId}/document.pdf` | `read` | A4 PDF 다운로드 |

다운로드 응답은 `private, no-store`, `nosniff`, attachment filename과 manifest SHA-256 `ETag`을 사용한다. JSON·CSV·PDF 다운로드마다 형식·사용자 subject·manifest hash를 `evidence.package.downloaded` Outbox 이벤트로 기록한다.

## 6. PostgreSQL

`023_evidence_packages` 마이그레이션은 다음을 적용한다.

- `evidence_packages` 테이블과 사건·작품 복합 작업공간 외래 키
- manifest 내부 package·workspace·case·work·schema 연결 CHECK
- SHA-256·HMAC 형식, 키 ID와 생성 주체 제약
- 사건별 최신 패키지 인덱스
- `ENABLE/FORCE ROW LEVEL SECURITY`
- 모든 UPDATE를 거부하는 불변성 trigger
- Outbox aggregate의 `evidence_package` 확장

사용자 삭제 정책을 수용하기 위해 명시적인 DELETE는 데이터 보존·삭제 작업의 책임으로 남기고 일반 수정만 데이터베이스에서 차단한다.

## 7. 설정

| 환경 변수 | 개발 기본값 | 운영 |
| --- | --- | --- |
| `EVIDENCE_SIGNING_SECRET` | 개발 전용 고정값 | 32바이트 이상 무작위 비밀 필수 |
| `EVIDENCE_SIGNING_KEY_ID` | `development-evidence-hmac-v1` | 키 버전 식별자 |
| `EVIDENCE_VERIFICATION_KEYS_JSON` | `{}` | 이전 key ID와 비밀키 JSON 객체 |
| `EVIDENCE_PDF_FONT_PATH` | 알려진 로컬 한글 폰트 탐색 | 한글 지원 TTF·OTF 경로 필수 |

운영 시작 시 서명 비밀키나 PDF 폰트 경로가 없으면 API가 fail-closed로 종료된다. 비밀키는 저장소나 일반 로그에 기록하지 않는다.

## 8. 다음 구현

1. 캡처 응답 헤더와 승인된 원본 포함 확장 패키지·단기 다운로드
2. Ed25519 또는 KMS 비대칭 서명과 공개 검증 endpoint
3. 수신 메일 첨부 격리 검사와 공급자 원본 이벤트 증명 연결
4. 승인 기반 live-page·로그인 세션 캡처 증명

HTTP 응답 캡처의 보안·버전 정책은 [사건 공개 URL 캡처](./case-url-capture.md)를 따른다.
사용자 첨부의 격리·검사·불변 저장 정책은 [사건 사용자 제출 증거 첨부](./case-evidence-attachments.md)를 따른다.
대응 문서 리비전·승인 정책은 [사건 대응 문서 초안과 승인](./case-response-drafts.md)을 따른다.
발송·결과·수신 원장 정책은 [승인 대응 문서 발송·수신 원장](./case-response-delivery.md)을 따른다.
[작품 창작 출처와 메타데이터 리비전](./work-provenance.md)은 증거 패키지에 포함되는 작품 이력의 생성·변경 규칙을 정의한다.
