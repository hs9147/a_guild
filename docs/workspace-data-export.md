# 작업공간 전체 데이터 내보내기

| 항목 | 내용 |
| --- | --- |
| 기준일 | 2026-08-20 |
| 상태 | canonical NDJSON 내보내기·무결성 digest·불변 요청 원장 완료 |
| 마이그레이션 | `049_workspace_data_exports` |

`GET /v1/exports/workspace-data.ndjson`은 Owner·Admin의 `manage_audit` 권한으로 작품 출처, Vault 파일 무결성 메타데이터, 탐지·사건·캡처 artifact 메타데이터·첨부·대응·증거 패키지, 라이선스·문서·클릭랩·외부 전자서명 기록을 한 파일로 내보낸다.

첫 줄은 `artist-guild-workspace-data-ndjson-v1` manifest이며 export ID, 생성 시각, 전체 레코드 수와 섹션별 개수를 포함한다. 이후 줄은 `{kind, section, data}` 구조다. 객체 키 순서를 재귀적으로 정렬하고 마지막 개행까지 포함한 전체 파일 SHA-256을 `x-content-sha256`에 제공한다. 응답은 `private, no-store`, `nosniff`, attachment로 고정한다.

S3 내부 객체 키, 구매자 수락 토큰 해시, 수락 당시 IP와 User-Agent는 파일에 포함하지 않는다. Vault와 증거 파일은 파일명·형식·크기·SHA-256·검증 상태 등 이동과 무결성 확인에 필요한 메타데이터만 포함하며 원본 바이트는 각각의 인증된 다운로드 경계를 사용한다.

`workspace_data_exports`는 요청 주체 원문 대신 SHA-256, 레코드 수, 섹션별 개수, 파일 digest와 생성 시각을 저장한다. RLS와 UPDATE·DELETE 거부 trigger를 적용하고 같은 트랜잭션에 `workspace.data.export.created` 이벤트를 기록한다. 한 요청은 최대 100,000 레코드로 제한한다.
