# 구독 플랜·사용량 한도

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | v1.2 |
| 기준일 | 2026-08-24 |
| 현재 범위 | Free 자동 생성, 사용량 조회·한도 강제, 공급자 중립 및 선택적 Stripe webhook·불변 리비전 |

## 1. 현재 정책

작업공간이 처음 작품을 만들거나 구독 정보를 조회하면 Free entitlement를 멱등 생성한다. 기획안에서 명시한 Free 작품 3개를 확정 한도로 사용하며, 비용 보호를 위해 저장량 1GiB, 월간 모니터링 30회, 최소 모니터링 주기 1,440분을 한도 스냅샷에 기록한다.

Creator·Pro·Studio 가격과 세부 한도는 사용자 조사 대상이므로 코드에서 임의 확정하지 않는다. 서명된 공급자 webhook이 계약된 플랜·상태·한도 스냅샷을 전달하면 그대로 새 리비전으로 적용한다. 스키마는 `creator`, `pro`, `studio`, `custom` 플랜과 nullable 한도, 결제대행사 고객·구독 식별자를 수용하지만 카드번호·결제수단·인증정보는 저장하지 않는다.

## 2. API

`GET /v1/subscription`은 현재 플랜·상태·한도와 작품 수, Vault 저장 바이트, UTC 월 시작 이후 모니터링 실행 수를 반환한다.

`GET /v1/subscription/revisions`는 Owner·Admin에게 Free 생성부터 공급자 변경까지의 추가 전용 스냅샷을 반환한다. `POST /v1/webhooks/subscriptions/{provider}`는 Workspace 인증 대신 공급자 서명을 검증한다. `generic` adapter는 공급자 ID, 5분 replay window, canonical JSON HMAC-SHA256 계약을 사용한다. `stripe` adapter는 파싱 전 최대 1MiB 원문을 보존하고 `Stripe-Signature`의 `t`·하나 이상의 `v1`, endpoint secret과 5분 replay window를 검증한다. 운영 secret은 raw 환경변수 또는 AWS Secrets Manager 참조와 이전 검증 키 ring으로 교체할 수 있다.

웹 대시보드는 현재 플랜·상태·리비전과 작품·Vault 저장량·월 모니터링 사용률을 표시한다. 작품 생성 폼은 플랜의 최소 주기보다 짧은 선택지를 제거하고 작품 한도 도달 시 제출을 비활성화하며, API가 반환한 entitlement 오류를 사용자에게 그대로 안내한다.

## 3. 강제 경계

- 작품 생성은 서비스 사전 검사와 PostgreSQL workspace advisory lock/trigger를 함께 사용해 동시 요청도 3개를 넘지 않는다.
- Vault 업로드는 새 파일 선언 크기를 기존 사용량에 더해 저장량 한도를 검사한다.
- 작품별 모니터링은 활성 구독 상태와 플랜 최소 주기를 검사한다.
- Scheduler는 `past_due`, `canceled`와 월간 탐지 한도 도달 작업공간을 후보에서 제외한다.
- 구독 행이 없는 기존 내부 데이터는 호환을 위해 종전 정책을 유지하고 API 사용 시 Free 행을 생성한다.

## 4. 유료 변경 원장

- `(provider, eventId)`를 전역 멱등 키로 사용하고 canonical payload SHA-256이 다른 재사용은 충돌로 거부한다.
- 현재 공급자 스냅샷보다 오래되거나 같은 발생 시각의 새 이벤트는 `stale`로 보존하되 현재값에는 적용하지 않는다.
- 적용 이벤트는 현재 행, 정확히 다음 번호의 전체 리비전, 공급자 이벤트 원장을 한 트랜잭션에 저장한다.
- 같은 트랜잭션의 `subscription.changed` Outbox 이벤트는 적용 리비전·플랜·상태·공급자 이벤트 ID를 후속 시스템에 전달한다. 중복·stale 이벤트는 발행하지 않는다.
- 현재 구독 행은 다음 리비전 스냅샷과 전체 필드가 일치할 때만 변경되며, 과거 리비전과 공급자 이벤트는 UPDATE·DELETE할 수 없다.

## 5. 남은 외부 연동

### 5.1 선택적 Stripe adapter

`SUBSCRIPTION_WEBHOOK_ADAPTER=stripe`이면 서명 검증 뒤 `customer.subscription.created`, `updated`, `deleted`, `paused`, `resumed`, `pending_update_applied` event를 내부 계약으로 변환한다. 다른 종류의 유효하게 서명된 event는 재시도를 유발하지 않도록 `outcome=ignored`로 응답하며 entitlement를 변경하지 않는다.

`data.object`는 subscription이어야 하고 `metadata.artist_guild_workspace_id`가 내부 작업공간을 지정한다. expandable customer ID와 subscription ID를 보존하고, 모든 item의 price ID는 `SUBSCRIPTION_STRIPE_PRICE_PLANS_JSON`에 등록되어 동일한 plan·limits를 가리켜야 한다. 알 수 없는 price나 혼합 entitlement는 fail-closed 처리한다.

Stripe `trialing`, `active`, `canceled`는 같은 내부 상태로 변환한다. `past_due`, `unpaid`, `incomplete`, `incomplete_expired`, `paused`는 사용 권한을 주지 않는 내부 `past_due`로 정규화하고 deleted event는 `canceled`를 강제한다. `SUBSCRIPTION_STRIPE_EXPECTED_LIVEMODE`는 명시적으로 `true` 또는 `false`여야 하며 test/live event 혼입을 거부한다.

```json
{
  "price_creator_monthly": {
    "plan": "creator",
    "limits": {
      "maxWorks": 30,
      "maxStorageBytes": 10737418240,
      "maxMonthlyMonitoringRuns": 300,
      "minimumMonitoringIntervalMinutes": 360
    }
  }
}
```

Stripe는 signature 검증에 변경되지 않은 raw body가 필요하다고 명시하며, subscription 상태 변경은 비동기 webhook으로 처리하도록 안내한다. 구현 기준은 [Stripe webhook signature](https://docs.stripe.com/webhooks/signature), [Event object](https://docs.stripe.com/api/events/object), [subscription webhook events](https://docs.stripe.com/billing/subscriptions/webhooks)다.

실제 Stripe 계정의 Workbench/CLI sandbox와 가격·상품 계약 검증, 또는 다른 결제대행사 adapter 선택은 외부 계약 확정 뒤 수행한다. 가격·세부 한도와 결제정보는 공급자 시스템에서 관리하며 저장소에 카드번호·결제수단·API key를 두지 않는다.
