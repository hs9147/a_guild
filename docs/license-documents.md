# Artist Guild 라이선스 PDF 문서

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-01 |
| 구현 상태 | 불변 발급 스냅샷·PDF 재현 검증·PostgreSQL/RLS·감사 이벤트 완료 |

## 1. 발급 원칙

라이선스 PDF는 조회 시점의 가변 데이터를 즉석 출력하지 않는다. `issued` 또는 `accepted` 상태인 라이선스를 문서로 만들 때 다음 값을 `license_documents`에 한 번 고정한다.

- 라이선스 ID와 정확한 `licenseRevisionNumber`
- 조건·도메인·상태·발급/수락 기록을 포함한 전체 라이선스 스냅샷
- 작품 제목과 상태를 포함한 전체 작품 스냅샷
- 문서 ID, 생성 주체·시각, PDF 렌더러 버전
- 최초 렌더 결과의 SHA-256

동일 `(workspaceId, licenseId, licenseRevisionNumber)` 요청은 최초 문서를 반환한다. 다른 사용자나 재시도 요청이 별도 발급본을 만들지 않는다. Draft와 Revoked 라이선스는 새 문서로 고정할 수 없다.

## 2. PDF 무결성

PDF는 `pdf-lib` drawing API와 로컬 임베딩 한글 폰트만 사용한다. HTML, JavaScript, 원격 이미지나 원격 폰트를 해석하지 않는다. 문서에는 조건, 당사자, 기간, 금액, 허용·제한 조건, 도메인과 발급·수락 기록을 A4 레이아웃으로 표시한다.

다운로드 시에는 저장한 스냅샷과 렌더러 버전으로 PDF를 다시 만들고 SHA-256을 최초 값과 비교한다. 값이 다르면 `409`로 다운로드를 차단한다. 이 검사는 코드나 폰트 변경으로 과거 발급본이 달라지는 상황을 조용히 통과시키지 않는다. 운영자는 과거 렌더러와 폰트 자산을 해당 버전이 참조할 수 있게 보존해야 한다.

## 3. API

| 메서드 | 경로 | 권한 | 설명 |
| --- | --- | --- | --- |
| `GET` | `/v1/licenses/{licenseId}/documents` | read | 리비전별 발급 문서 목록 |
| `POST` | `/v1/licenses/{licenseId}/documents` | write | 현재 리비전의 불변 문서 발급 또는 기존 문서 반환 |
| `GET` | `/v1/license-documents/{documentId}` | read | 스냅샷·렌더러·SHA-256 메타데이터 |
| `GET` | `/v1/license-documents/{documentId}/document.pdf` | read | 재현 무결성을 통과한 PDF 다운로드 |

다운로드 응답은 `private, no-store`, `nosniff`, SHA-256 ETag과 안전한 attachment 파일명을 사용한다.

## 4. 데이터베이스와 이벤트

- 마이그레이션: `027_license_documents`
- `(workspace_id, license_id, license_revision_number)` 유일성
- 라이선스·작품과 작업공간 복합 외래 키
- JSONB 내부 라이선스/작품 식별자와 행 식별자의 CHECK 일치
- 발급 가능한 상태와 64자리 소문자 SHA-256 CHECK
- 모든 UPDATE를 거부하는 불변성 trigger
- `ENABLE/FORCE ROW LEVEL SECURITY`
- 원자 생성 이벤트 `license.document.created`
- 무결성 검증 후 다운로드 감사 이벤트 `license.document.downloaded`

## 5. 환경 설정과 운영

`LICENSE_PDF_FONT_PATH`에 한글을 포함하는 TTF 또는 OTF 파일의 절대 경로를 설정한다. 값이 없으면 `EVIDENCE_PDF_FONT_PATH`를 공유한다. 운영 환경에서는 증거 PDF 폰트 설정이 필수이므로 라이선스 렌더러도 항상 명시적으로 보존되는 폰트 파일을 사용한다.

렌더러 구현을 변경할 때는 기존 버전의 출력을 바꾸지 말고 새 `rendererVersion`을 추가해야 한다. 배포 전 자동 테스트의 동일 스냅샷 SHA-256 검사와 실제 PDF 페이지 렌더링 검수를 모두 수행한다.

## 6. 남은 확장

- 완료됨: 외부 전자서명 공급자 봉투·완료 증명을 정확한 발급 PDF와 연결

전자서명 상태·보안 계약: [외부 전자서명 봉투와 완료 증명](./license-signatures.md)
- 장기 보존용 최초 PDF 바이트의 별도 WORM 객체 저장
