import type { CaseCaptureOperationsStatusResponse } from "@artist-guild/contracts";

type CaptureAlertReason =
  CaseCaptureOperationsStatusResponse["alerts"]["reasons"][number];

const ALERT_LABELS: Record<CaptureAlertReason, string> = {
  case_capture_cleanup_failed: "고아 객체 정리 실패 — 다음 실행에서 재시도 필요",
  case_capture_processing_critical: "캡처 처리가 위험 임계값을 초과함",
  case_capture_processing_delayed: "캡처 처리가 경고 임계값을 초과함",
  case_capture_recent_failures: "최근 캡처 실패가 기록됨",
};

export function captureAlertLabel(reason: CaptureAlertReason): string {
  return ALERT_LABELS[reason];
}

export function captureCleanupLabel(
  latest: CaseCaptureOperationsStatusResponse["cleanup"]["latest"],
): string {
  if (!latest) return "실행 기록 없음";
  const result = latest.status === "completed" ? "성공" : "실패";
  return `${result} · ${new Date(latest.completedAt).toLocaleString("ko-KR")}`;
}
