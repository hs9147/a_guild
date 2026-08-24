# TSA 인증서·정책 교체와 과거 증명 재검증

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-24 |
| 대상 | RFC 3161 TSA CA bundle, signer, policy OID, CRL/OCSP 설정 교체 |
| 원칙 | 새 설정 preflight와 과거 증명 재검증을 모두 통과하기 전 배포 금지 |

## 1. 보장 범위

교체 preflight는 새 설정으로 임의 SHA-256 commitment를 timestamp하고 다음 항목을 실제로 검증한다.

- nonce가 포함된 RFC 3161 요청과 요청에 결합된 응답
- SHA-256 message imprint, 승인 상태, policy OID, serial, 신뢰 시각
- CMS signer의 `timeStamping` 용도·서명과 지정 CA chain
- `crl` 모드의 CRL 서명, `thisUpdate`·`nextUpdate`, signer 비폐기 상태
- `ocsp` 모드의 nonce, responder 서명·권한·chain, `good`과 상태 시각

과거 증명 검증은 내려받은 증거 패키지 JSON에서 manifest 무결성 envelope와 `.tsq/.tsr` hash·metadata를 다시 확인한다. 실제 CMS signer를 issuer·serial로 찾아 저장 signer DER와 비교하고, 저장 issuer와 고정 CA chain을 검증한다. CRL은 보관 DER의 서명과 시각을 비교한 뒤 원 `checkedAt`에서 `-crl_check`를 다시 실행한다. OCSP는 보관 요청의 certificate ID가 signer·issuer와 일치하는지 확인하고 보관 응답의 nonce·서명·responder 권한·`good`·시각 metadata를 원 `checkedAt` 기준으로 다시 검증한다.

이 절차는 timestamp가 공식 권리 등록임을 의미하지 않는다. 원 응답과 상태 자료의 변조 탐지 및 지정 신뢰 anchor에 대한 암호 검증 절차다.

## 2. 교체 전 준비

1. 새 TSA 계약의 endpoint, 허용 policy OID, CA chain과 상태 제공 방식을 확보한다.
2. CA bundle은 PEM 인증서만 포함하고 운영 배포 파일 권한을 제한한다.
3. 과거 패키지를 계속 검증해야 하면 새 bundle에 기존 신뢰 anchor를 즉시 제거하지 않는다.
4. CRL 모드는 signer chain에 필요한 최신 PEM/DER CRL 1~20개를 준비한다.
5. OCSP 모드는 HTTPS responder URL과 방화벽 egress를 준비한다.
6. Bearer token은 명령 인자가 아니라 `EVIDENCE_TSA_AUTH_TOKEN` 환경 변수나 일회성 secret 주입으로 전달한다.

## 3. 새 설정 preflight

### CRL

```bash
EVIDENCE_TSA_AUTH_TOKEN='runtime-injected-value' \
pnpm evidence:tsa:preflight -- \
  --authority production-tsa-v2 \
  --url https://tsa.example.test/timestamp \
  --ca-file /run/secrets/tsa-ca-bundle.pem \
  --policy-oid 1.2.3.4 \
  --status-mode crl \
  --crl-file /run/secrets/tsa-issuer.crl
```

### OCSP

```bash
EVIDENCE_TSA_AUTH_TOKEN='runtime-injected-value' \
pnpm evidence:tsa:preflight -- \
  --authority production-tsa-v2 \
  --url https://tsa.example.test/timestamp \
  --ca-file /run/secrets/tsa-ca-bundle.pem \
  --policy-oid 1.2.3.4 \
  --status-mode ocsp \
  --ocsp-url https://ocsp.example.test/
```

성공 시 stdout은 한 줄 JSON이다. request/response SHA-256, policy, serial, 생성·검증 시각과 상태 방식만 출력한다. token, endpoint, 인증서·CRL 경로와 DER 원문은 출력하지 않는다. 실패 시 종료 코드는 0이 아니고 stderr에는 고정 실패 코드만 출력한다. `--allow-http`는 로컬 테스트 전용이며 `NODE_ENV=production`에서는 거부된다.

## 4. 과거 패키지 표본 재검증

교체 전 현재 CA bundle과 새 CA bundle 각각으로 최근·교체 경계·장기 보관 표본을 검증한다. 입력 JSON은 `GET /v1/evidence-packages/{packageId}/manifest.json`에서 받은 전체 패키지다.

```bash
pnpm evidence:tsa:verify-archive -- \
  --package /secure-review/evidence-package.json \
  --ca-file /run/secrets/tsa-ca-bundle-next.pem
```

성공 JSON의 `verified`, `certificateStatusVerified`가 모두 `true`이고 `certificateStatusMethod`가 원 패키지와 같아야 한다. 상태 증명 도입 전 패키지는 RFC 3161 request/response와 chain을 검증하되 `certificateStatusVerified=false`로 명확히 구분한다. 입력은 최대 16MiB이며 명령은 원문 인증서나 파일 경로를 출력하지 않는다.

표본은 최소 다음 경계를 포함한다.

- 현재 signer·정책으로 생성한 최신 패키지
- 이전 signer 또는 이전 policy OID로 생성한 패키지
- CRL/OCSP 상태 증명 도입 전 패키지
- CRL과 OCSP를 모두 사용한 이력이 있으면 방식별 한 건 이상

## 5. 배포·관측·롤백

1. preflight와 과거 표본 검증 결과 JSON을 변경 작업 증적으로 보존한다.
2. canary replica에 새 CA·policy·상태 설정을 주입한다.
3. canary에서 새 증거 패키지를 생성하고 JSON·ZIP의 SHA-256과 상태 원문을 확인한다.
4. `/v1/operations/cryptography/status`에서 TSA 연속 실패가 0인지 확인한다.
5. `/v1/operations/cryptography/metrics`를 중앙 scraper가 수집하는지 확인한다.
6. 전체 replica로 확장하고 이전 CA bundle은 보존 정책에 따라 검증 전용으로 유지한다.

preflight, canary 생성 또는 과거 검증 중 하나라도 실패하면 새 설정 배포를 중단한다. 이미 canary에 반영했다면 이전 CA·policy·상태 설정으로 되돌리고 canary preflight를 다시 수행한다. 실패한 신규 패키지를 성공으로 간주하거나 저장 행을 수정하지 않는다. 증거 패키지는 불변이므로 재시도는 새 패키지를 생성한다.

## 6. 정기 운영

- CRL은 `nextUpdate` 이전에 원자적으로 새 파일로 교체하고 preflight를 다시 수행한다.
- OCSP는 패키지 생성마다 새 nonce 요청·응답을 보존하므로 응답 cache를 재사용하지 않는다.
- CA·policy·endpoint·상태 mode 변경은 같은 교체 절차를 적용한다.
- 중앙 경보는 TSA 실패 counter 증가, 최근 실패, 연속 실패 임계값과 preflight 작업 실패를 연결한다.
- 보관 패키지 표본 재검증은 정기 감사와 CA 제거 전 필수 gate로 실행한다.

규격 기준은 [RFC 3161](https://www.rfc-editor.org/info/rfc3161/), [RFC 5280](https://www.rfc-editor.org/info/rfc5280/), [RFC 6960](https://www.rfc-editor.org/info/rfc6960/), [OpenSSL ts](https://docs.openssl.org/master/man1/openssl-ts/)와 [OpenSSL ocsp](https://docs.openssl.org/master/man1/openssl-ocsp/)다.
