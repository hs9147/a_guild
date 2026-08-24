import type {
  CryptographicOperationsAlertReason,
  CryptographicServiceOperationsStatus,
} from "@artist-guild/contracts";

const ALERT_LABELS: Record<CryptographicOperationsAlertReason, string> = {
  kms_consecutive_failures: "KMS 연속 실패 — 키 상태·권한·할당량 확인 필요",
  kms_recent_failures: "최근 KMS 호출 실패가 기록됨",
  tsa_consecutive_failures: "TSA 연속 실패 — endpoint·CA·정책 확인 필요",
  tsa_recent_failures: "최근 TSA 제출 또는 검증 실패가 기록됨",
};

export function cryptographicAlertLabel(
  reason: CryptographicOperationsAlertReason,
): string {
  return ALERT_LABELS[reason];
}

export function cryptographicServiceLabel(
  service: CryptographicServiceOperationsStatus,
): string {
  if (!service.configured) return "비활성";
  if (service.consecutiveFailures > 0) {
    return `연속 실패 ${service.consecutiveFailures}회`;
  }
  return "정상";
}
