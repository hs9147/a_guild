# Artist Guild 라이선스 갱신 체인

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.0 |
| 기준일 | 2026-08-08 |
| 구현 상태 | 도메인·인메모리/PostgreSQL 저장소·API·Outbox·DB 불변성 완료 |

## 1. 계약 모델

갱신은 기존 라이선스의 조건이나 기간을 수정하지 않는다. 각 갱신은 별도 ID를 가진 새 `draft` 라이선스이며 다음 세 값으로 하나의 체인을 이룬다.

- `renewalRootLicenseId`: 최초 계약 ID. 최초 계약 자신과 모든 후속 리비전에서 동일하다.
- `renewedFromLicenseId`: 바로 앞 계약 ID. 최초 계약에는 없다.
- `revisionNumber`: 최초 계약은 1이고 직전 계약보다 정확히 1 증가한다.

따라서 기존 Accepted 계약과 그 PDF·상태 감사·만료 알림은 그대로 보존된다. 새 Draft는 기존 상태 흐름대로 별도 발급과 수락을 거쳐야 효력이 생긴다.

## 2. 생성 규칙

`POST /v1/licenses/{licenseId}/renewals`는 다음 조건을 모두 만족해야 한다.

1. 기준 계약이 `accepted`다.
2. 기준 계약이 체인의 최신 항목이다.
3. 새 `validFrom`은 기준 계약의 `validUntil`보다 빠르지 않다.
4. 새 `validUntil`은 `validFrom`보다 늦다.

요청 본문은 모두 선택 항목이다. 생략하면 구매자·이메일·외부 참조·조건·도메인을 복제하고, 시작 시각은 직전 종료 시각, 이용 기간은 직전 계약과 같게 계산한다. `buyerEmail: null`과 `externalReference: null`은 각각 값을 제거한다.

`templateId`를 지정하면 현재 템플릿 조건·도메인과 기본 기간을 복제한다. 템플릿과 직접 `terms` 또는 `domains`를 동시에 지정할 수 없다. 템플릿이나 조건·도메인을 바꾸지 않은 갱신은 원계약의 템플릿 출처 리비전도 유지한다.

`GET /v1/licenses/{licenseId}/renewals`는 체인 중 어느 ID로 호출해도 루트부터 최신까지 리비전 오름차순으로 반환한다.

## 3. 동시성과 데이터베이스 무결성

마이그레이션 `034_license_renewals`는 기존 모든 라이선스의 루트를 자기 ID로 백필한다. 이후 다음 제약을 적용한다.

- `(workspace_id, renewal_root_license_id, revision_number)` 유일성
- 루트와 직전 계약에 대한 작업공간 포함 자기 참조 외래 키
- 최초/후속 리비전 형태 CHECK
- insert trigger의 동일 루트·동일 작품·연속 리비전 검증
- update trigger의 루트·직전 계약·리비전 변경 차단

서비스의 최신 항목 검사 뒤 요청이 경합해도 유일 제약 때문에 같은 다음 리비전이 두 개 생기지 않는다. 라이선스와 `license.renewal.created` Outbox 이벤트는 저장소의 한 트랜잭션에서 커밋된다.

마이그레이션 전에 만들어진 불변 PDF·증거 manifest JSON은 해시와 서명을 보존하기 위해 재작성하지 않는다. 따라서 역사 스냅샷 계약에서만 `renewalRootLicenseId`가 선택 항목이며, 현재 라이선스 API 응답과 새 스냅샷에는 항상 포함된다.

## 4. 연동 의미

- 탐지 승인은 각 라이선스 행의 상태와 `[validFrom, validUntil)`을 독립적으로 평가한다.
- 갱신 Draft는 수락되기 전 자동 승인 근거가 아니다.
- 수락된 계약은 만료·취소 뒤에도 실제 유효 시점의 일치하는 pending 탐지를 명시적 소급 판정할 수 있다.
- 발급 문서는 각 새 라이선스 ID와 체인 리비전을 포함한 별도 불변 스냅샷이다.
- 만료 알림 멱등 키는 라이선스 ID·리비전·종료 시각을 사용하므로 계약별 이력이 충돌하지 않는다.
- 후속 리비전이 Accepted가 되면 이전 계약의 만료 알림 응답에 `license_renewed` 해소 정보가 자동으로 포함된다.
