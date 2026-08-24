# Artist Guild 증거 패키지

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v2.5 |
| 기준일 | 2026-08-24 |
| 구현 상태 | AWS KMS·로컬 Ed25519와 레거시 HMAC 서명 manifest, RFC 3161 독립 시각 및 CRL/OCSP signer 상태 증명, 공개 JWK·검증 API, JSON·CSV·PDF, 원본 포함 ZIP, 불변 저장·RLS·다운로드 감사 완료 |

## 1. 목적과 한계

사건 생성 이후의 작품·파일·탐지·타임라인·관련 라이선스 기록을 한 시점의 스냅샷으로 고정한다. 기본 패키지에는 원본 파일 바이트를 넣지 않고 파일명·형식·크기·버전·서버 수신 시각·SHA-256만 포함한다. 사용자가 확장 ZIP을 선택하면 봉인 manifest의 불변 Vault source, 검증 완료 사건 첨부, 캡처 artifact와 공급자 수신 RFC822 원본을 다시 읽어 포함한다.

이 패키지는 분쟁 검토를 돕는 기록이다. 해시·시각·서명은 변경 탐지 수단이며 공식 저작권 등록, 권리 귀속 또는 침해 여부의 법적 보증이 아니다.

## 2. Manifest 구성

`schemaVersion: 1` manifest에는 다음 자료를 저장한다.

- 패키지·작업공간 식별자, 생성 시각과 생성 주체
- 작품 제목·설명·상태, 작가 계정, 서버 등록 시각, 사용자 입력 창작일·최초 공개일·공개 URL
- 제목·설명·창작/공개 메타데이터 전체 리비전과 변경 주체·시각
- 공개되지 않는 내부 object key를 제거한 파일 버전·무결성 메타데이터
- 발견 URL·도메인·공급자·일치 유형·수집 시각·사용자 판정
- 사건 공개 URL 캡처의 요청·성공·실패 버전, 승인 수명주기, 최종 URL과 snapshot·screenshot·DOM·민감 헤더 제거 응답 JSON·PDF의 형식·크기·SHA-256·수집 시각
- `available`까지 검증된 사용자 제출 증거의 파일명·형식·크기·버전·제출자·메모·SHA-256
- 승인된 대응 문서의 유형·승인 리비전·채널·수신처·제목·승인 주체·시각
- 대응 발송의 고정 승인 리비전·공급자 message ID·시도·제출·전달/반송/실패 결과
- 발송에 연결된 외부 수신 응답의 채널·발신자·제목·본문·수신/기록 시각, 공급자 event/payload/RFC822 증명과 첨부 ID
- 사건 상태, 상대방·플랫폼 연락처, 확정 종료 사유·결과와 순서가 고정된 전체 타임라인
- 탐지 도메인에 exact 또는 명시적 하위 도메인 규칙으로 연결된 라이선스
- 시스템 생성, 공급자 기록, 사용자 제출을 구분하는 `recordOrigins`
- 법적 효력과 탐지 결과에 관한 고지문

생성 뒤 원본 업무 데이터가 바뀌어도 기존 manifest는 바뀌지 않는다. 새 시점 기록은 새 증거 패키지로 생성한다.

## 3. 무결성 봉인

객체 key를 사전순으로 정렬한 canonical JSON UTF-8 바이트를 기준으로 두 값을 계산한다.

1. 공개 비교용 `manifestSha256`
2. 활성 설정에 따른 KMS `ed25519-sha256`, 로컬 `ed25519` 공개키 서명 또는 레거시 `hmac-sha256` 서명

로컬 `ed25519`는 canonical manifest 바이트를 직접 서명한다. AWS KMS의 `ED25519_SHA_512` RAW 입력은 4KiB 상한이 있으므로 `ed25519-sha256`은 ASCII `artist-guild:evidence-manifest:v1:sha256:{manifestSha256}`를 서명한다. 이 도메인 분리 커밋은 manifest 크기와 무관하게 107바이트이며, 기존 직접 서명과 알고리즘 값을 분리해 상호 오인 검증을 막는다. KMS key는 `ECC_NIST_EDWARDS25519`, `SIGN_VERIFY`, `ED25519_SHA_512`를 모두 충족해야 하고 API 시작 시 `GetPublicKey`로 fail-closed 검증한다. 실제 서명은 `MessageType=RAW`이며 개인키는 KMS 밖으로 나오지 않는다.

AWS의 key spec·알고리즘 조합과 RAW/DIGEST 요구사항은 [AWS KMS key spec reference](https://docs.aws.amazon.com/kms/latest/developerguide/symm-asymm-choose-key-spec.html)와 [Sign API](https://docs.aws.amazon.com/kms/latest/APIReference/API_Sign.html)를 기준으로 한다.

조회와 모든 다운로드 전에 현재 manifest를 다시 계산해 해시·서명·키 ID가 일치하는지 확인한다. 실패하면 `409`로 차단한다. 활성 키는 새 패키지를 서명하고 이전 공개키는 과거 패키지 검증에만 사용한다. 전환 기간에는 직접 Ed25519 공개키와 HMAC 비밀키 key ring을 함께 구성해 기존 패키지를 계속 검증하되 새 패키지는 KMS로 봉인한다.

RFC 3161 TSA가 구성되면 서명 알고리즘·키 ID·manifest SHA-256·서명을 포함한 도메인 분리 commitment의 SHA-256을 `messageImprint`로 요청한다. 요청에는 nonce와 TSA 인증서 포함 요구를 넣는다. HTTP 응답을 증명으로 저장하기 전에 원 요청 대응, nonce, SHA-256 imprint, 상태, 정책 OID, TSA 인증서 `timeStamping` 용도·체인과 CMS 서명을 지정 CA bundle로 OpenSSL 검증한다. TSA 생성 시각도 요청 시각과 로컬 검증 시각의 허용 오차를 통과해야 한다. 검증된 DER 요청·응답은 각각 SHA-256과 함께 저장하며 패키지 서명 변경 시 commitment 연결 검증이 실패한다. 기준은 [RFC 3161](https://www.rfc-editor.org/info/rfc3161/)과 [OpenSSL ts 검증 계약](https://docs.openssl.org/master/man1/openssl-ts/)이다.

인증서 상태 모드를 설정하면 token의 실제 CMS signer를 issuer·serial로 식별하고 `timeStamping` 용도와 직계 발급자 서명, 고정 CA 체인을 다시 확인한다. `crl` 모드는 서명 검증된 CRL의 `thisUpdate`·`nextUpdate`가 확인 시각을 포함하는지 검사하고 OpenSSL `-crl_check`로 signer가 폐기되지 않았음을 증명한다. `ocsp` 모드는 signer·issuer로 nonce 포함 요청을 새로 만들고 HTTPS responder 응답의 nonce, 서명, responder 체인·권한, `good`, `producedAt`·`thisUpdate`·선택적 `nextUpdate`를 검증한다. 실패·폐기·stale 결과는 패키지 생성을 중단한다. signer/issuer DER, CRL 또는 OCSP 요청·응답 원문과 SHA-256은 timestamp와 같은 불변 행에 보존한다. 기준은 [RFC 5280](https://www.rfc-editor.org/info/rfc5280/), [RFC 6960](https://www.rfc-editor.org/info/rfc6960/)과 [OpenSSL ocsp 검증 계약](https://docs.openssl.org/master/man1/openssl-ocsp/)이다.

`GET /v1/evidence-manifest-verification-keys/{keyId}`는 인증 없이 Ed25519 공개키와 정확한 알고리즘을 OKP JWK로 제공한다. 제3자는 `ed25519`이면 canonical manifest 바이트를, `ed25519-sha256`이면 위 도메인 분리 커밋을 base64url 서명과 로컬에서 독립 검증할 수 있다. `POST /v1/evidence-manifests/verify`도 작업공간 인증 없이 전달받은 manifest를 서버 key ring으로 검증하지만 자료를 저장하거나 특정 작업공간 패키지 존재 여부를 노출하지 않는다. HMAC 결과의 `verificationMode`는 `server_secret`이므로 공개키 독립 검증과 구분한다.

## 4. 출력 형식

| 형식 | 내용 |
| --- | --- |
| JSON | manifest, 무결성 봉인과 패키지 메타데이터 전체 |
| CSV | 작품 출처·메타데이터 리비전·파일·탐지·캡처·사용자 첨부·승인 대응·발송/수신·사건·라이선스·TSA 핵심 필드의 장기형 데이터 |
| PDF | 작품 출처·메타데이터 리비전, 사용자 제출 증거·대응 발송/수신·TSA 요약을 포함한 A4 문서, 섹션·페이지 번호·manifest hash footer |
| ZIP | `manifest.json`, 안내문, RFC 3161 `.tsq/.tsr`, signer/issuer `.cer`, CRL `.crl` 또는 OCSP 요청·응답, manifest에 고정된 불변 Vault source·검증 완료 사건 첨부·캡처 artifact·공급자 수신 RFC822 원본 |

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
| `GET` | `/v1/evidence-packages/{packageId}/archive.zip` | `read` | 선택적 원본 포함 streaming ZIP 다운로드 |
| `GET` | `/v1/evidence-manifest-verification-keys/{keyId}` | 공개 | Ed25519 공개 검증 JWK 조회 |
| `POST` | `/v1/evidence-manifests/verify` | 공개 | 전달된 manifest·무결성 봉인의 stateless 검증 |

다운로드 응답은 `private, no-store`, `nosniff`와 attachment filename을 사용한다. JSON·CSV·PDF는 manifest SHA-256 `ETag`을, ZIP은 `x-manifest-sha256`을 제공한다. 모든 다운로드마다 형식·사용자 subject·manifest hash를 `evidence.package.downloaded` Outbox 이벤트로 기록한다.

확장 ZIP은 항목 경로를 서버가 생성해 절대 경로·`..`·역슬래시·중복을 거부하고, UTF-8 ZIP32 store 방식으로 결정적으로 스트리밍한다. 생성 전 현재 저장 원장과 manifest의 ID·작업공간·작품/사건·SHA-256·크기·Content-Type·불변 저장 시각을 대조한 뒤 객체를 전체 해시 검사한다. 기본 한도는 1,000개·1 GiB이며 항목 stream의 실제 byte 수가 선언 크기와 다르면 즉시 실패한다. 내부 S3 key는 파일명이나 archive 내용에 넣지 않는다.

## 6. PostgreSQL

`023_evidence_packages`, `073_evidence_ed25519`, `076_evidence_kms_ed25519`, `077_evidence_rfc3161_timestamp`, `078_evidence_tsa_certificate_status` 마이그레이션은 다음을 적용한다.

- `evidence_packages` 테이블과 사건·작품 복합 작업공간 외래 키
- manifest 내부 package·workspace·case·work·schema 연결 CHECK
- SHA-256, 알고리즘별 HMAC hex 또는 Ed25519 base64url 서명 형식, 키 ID와 생성 주체 제약
- 선택적 TSA ID·commitment·정책·serial·생성/검증 시각과 64KiB 요청·1MiB 응답 원문/해시의 all-or-none 제약
- 선택적 signer/issuer 인증서와 CRL/OCSP 상태 증명의 method·`good`·확인 시각·최대 8MiB JSON shape 제약
- 사건별 최신 패키지 인덱스
- `ENABLE/FORCE ROW LEVEL SECURITY`
- 모든 UPDATE를 거부하는 불변성 trigger
- Outbox aggregate의 `evidence_package` 확장

사용자 삭제 정책을 수용하기 위해 명시적인 DELETE는 데이터 보존·삭제 작업의 책임으로 남기고 일반 수정만 데이터베이스에서 차단한다.

## 7. 설정

| 환경 변수 | 개발 기본값 | 운영 |
| --- | --- | --- |
| `EVIDENCE_SIGNING_SECRET` | 개발 전용 고정값 | HMAC 활성 서명 또는 KMS/Ed25519 전환 중 기존 패키지 검증용 32바이트 이상 비밀 |
| `EVIDENCE_SIGNING_KEY_ID` | `development-evidence-hmac-v1` | 키 버전 식별자 |
| `EVIDENCE_VERIFICATION_KEYS_JSON` | `{}` | 이전 key ID와 비밀키 JSON 객체 |
| `EVIDENCE_ED25519_PRIVATE_KEY_BASE64` | 미설정 | 활성 PKCS#8 PEM 개인키의 base64, 설정 시 새 패키지 Ed25519 봉인 |
| `EVIDENCE_ED25519_SIGNING_KEY_ID` | `evidence-ed25519-v1` | 활성 Ed25519 키 버전 식별자 |
| `EVIDENCE_ED25519_VERIFICATION_PUBLIC_KEYS_JSON` | `{}` | 이전 key ID와 공개키 PEM JSON 객체 |
| `EVIDENCE_KMS_KEY_ID` | 미설정 | 활성 AWS KMS `ECC_NIST_EDWARDS25519` key ARN·ID·alias |
| `EVIDENCE_KMS_SIGNING_KEY_ID` | `evidence-kms-ed25519-v1` | 외부 패키지에 노출하는 활성 검증 키 버전 식별자 |
| `EVIDENCE_KMS_VERIFICATION_PUBLIC_KEYS_JSON` | `{}` | 이전 `ed25519-sha256` key ID와 공개키 PEM JSON 객체 |
| `EVIDENCE_KMS_MAX_ATTEMPTS` | `3` | AWS SDK 호출 최대 시도 횟수 |
| `EVIDENCE_KMS_ENDPOINT` | AWS 기본 endpoint | 테스트용 custom endpoint, 운영은 HTTPS만 허용 |
| `EVIDENCE_TSA_ID` | 미설정 | RFC 3161 TSA 원장 식별자, 설정 시 타임스탬프 필수화 |
| `EVIDENCE_TSA_URL` | 미설정 | RFC 3161 HTTPS endpoint |
| `EVIDENCE_TSA_CA_FILE` | 미설정 | TSA signer 체인을 검증할 고정 PEM CA bundle |
| `EVIDENCE_TSA_POLICY_OID` | TSA 기본 정책 | 요청할 정책 OID |
| `EVIDENCE_TSA_AUTH_TOKEN` | 미설정 | 선택적 Bearer token |
| `EVIDENCE_TSA_AUTH_SECRET_REFERENCE` | 미설정 | 환경/AWS Secrets Manager token 참조, raw token과 배타적 |
| `EVIDENCE_TSA_TIMEOUT_MS` | `15000` | HTTPS 전체 제한 시간 |
| `EVIDENCE_TSA_OPENSSL_PATH` | `openssl` | OpenSSL 3 실행 경로 |
| `EVIDENCE_TSA_OPENSSL_TIMEOUT_MS` | `15000` | query·검증 명령별 제한 시간 |
| `EVIDENCE_TSA_MAX_CLOCK_SKEW_SECONDS` | `300` | TSA 시각 허용 오차 |
| `EVIDENCE_TSA_MAX_RESPONSE_BYTES` | `1048576` | DER 응답 상한 |
| `EVIDENCE_TSA_CERTIFICATE_STATUS_MODE` | 미설정 | `crl` 또는 `ocsp`; 설정 시 상태 증명 실패를 fail-closed 처리 |
| `EVIDENCE_TSA_CRL_FILES_JSON` | `[]` | `crl` 모드의 PEM/DER CRL 경로 배열, 1~20개 |
| `EVIDENCE_TSA_OCSP_URL` | 미설정 | `ocsp` 모드 responder HTTPS URL |
| `EVIDENCE_TSA_OCSP_TIMEOUT_MS` | `15000` | OCSP HTTPS 제한 시간 |
| `EVIDENCE_TSA_OCSP_MAX_RESPONSE_BYTES` | `1048576` | OCSP DER 응답 상한 |
| `EVIDENCE_TSA_OCSP_MAX_STATUS_AGE_SECONDS` | `86400` | `nextUpdate`가 없는 OCSP 상태 최대 수명 |
| `EVIDENCE_TSA_OCSP_VALIDITY_PERIOD_SECONDS` | `300` | OCSP 시계 오차 허용값 |
| `CRYPTO_OPERATIONS_FAILURE_WINDOW_SECONDS` | `900` | 최근 실패 경고 관측 구간 |
| `CRYPTO_OPERATIONS_CRITICAL_CONSECUTIVE_FAILURES` | `3` | critical 연속 실패 횟수 |
| `CRYPTO_OPERATIONS_MAX_ENTRIES` | `1000` | 프로세스별 bounded 호출 관측 보존 수 |
| `EVIDENCE_PDF_FONT_PATH` | 알려진 로컬 한글 폰트 탐색 | 한글 지원 TTF·OTF 경로 필수 |

운영 시작 시 KMS key·로컬 Ed25519 개인키·HMAC 비밀키가 모두 없거나 PDF 폰트 경로가 없으면 API가 fail-closed로 종료된다. KMS와 로컬 Ed25519 활성 개인키는 동시에 설정할 수 없다. Ed25519 개인키와 HMAC 비밀키는 저장소나 일반 로그에 기록하지 않는다. KMS 전환 시 기존 HMAC 키와 직접 Ed25519 공개키를 검증 전용으로 유지하고, KMS key 회전 시 이전 공개키를 제거하지 않는다. 실행 역할에는 활성 key의 `kms:GetPublicKey`, `kms:Sign`만 허용한다.

## 8. 다음 구현

`GET /v1/operations/cryptography/status`는 `manage_audit` 권한에 KMS 공개키 조회·서명과 TSA query 생성·제출·로컬 검증·인증서 상태 검증의 구성 여부, 프로세스 시작 뒤 성공/실패 수, 평균·최대 지연, 최근 allowlist 오류 코드와 연속 실패 경보를 제공한다. `GET /v1/operations/cryptography/metrics`는 같은 권한으로 replica별 Prometheus counter, duration sum/count·최대값, 연속 실패, 최근 성공/실패 시각과 alert one-hot gauge를 반환해 중앙 scraper가 replica를 합산할 수 있게 한다. 응답은 [Prometheus text exposition 0.0.4](https://prometheus.io/docs/instrumenting/exposition_formats/)의 UTF-8·LF·종결 newline과 `HELP`·`TYPE`·summary `_sum/_count` 규칙을 따른다. 두 응답 모두 `no-store`이며 ARN·endpoint·token·인증서 경로·오류 원문을 저장하거나 반환하지 않는다. observer 실패는 실제 서명·검증 결과에 영향을 주지 않는다.

1. TSA preflight·과거 표본 재검증의 정기 작업 및 변경 승인 gate 연결
2. Prometheus scraper 인증·service discovery와 alert rule 운영 배포

HTTP 응답 캡처의 보안·버전 정책은 [사건 공개 URL 캡처](./case-url-capture.md)를 따른다.
사용자 첨부의 격리·검사·불변 저장 정책은 [사건 사용자 제출 증거 첨부](./case-evidence-attachments.md)를 따른다.
대응 문서 리비전·승인 정책은 [사건 대응 문서 초안과 승인](./case-response-drafts.md)을 따른다.
발송·결과·수신 원장 정책은 [승인 대응 문서 발송·수신 원장](./case-response-delivery.md)을 따른다.
[작품 창작 출처와 메타데이터 리비전](./work-provenance.md)은 증거 패키지에 포함되는 작품 이력의 생성·변경 규칙을 정의한다.
[TSA 인증서·정책 교체와 과거 증명 재검증](./evidence-tsa-rotation.md)은 새 설정 preflight, 표본 검증, canary·롤백 절차를 정의한다.
