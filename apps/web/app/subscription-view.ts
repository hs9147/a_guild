export const MONITORING_INTERVALS = [
  { label: "매시간", value: 60 },
  { label: "6시간마다", value: 360 },
  { label: "12시간마다", value: 720 },
  { label: "매일", value: 1_440 },
  { label: "매주", value: 10_080 },
  { label: "30일마다", value: 43_200 },
] as const;

export function monitoringIntervalsForMinimum(minimumMinutes: number) {
  const available = MONITORING_INTERVALS.filter(
    (option) => option.value >= minimumMinutes,
  );
  return available.length > 0
    ? available
    : [{ label: `${minimumMinutes.toLocaleString("ko-KR")}분마다`, value: minimumMinutes }];
}

export function usagePercent(used: number, limit?: number): number | null {
  if (limit === undefined) return null;
  if (limit <= 0) return 100;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${formatNumber(bytes / 1024 ** 3)} GiB`;
  if (bytes >= 1024 ** 2) return `${formatNumber(bytes / 1024 ** 2)} MiB`;
  if (bytes >= 1024) return `${formatNumber(bytes / 1024)} KiB`;
  return `${bytes.toLocaleString("ko-KR")} B`;
}

export function formatPlan(plan: string): string {
  return {
    creator: "Creator",
    custom: "Custom",
    free: "Free",
    pro: "Pro",
    studio: "Studio",
  }[plan] ?? plan;
}

export function formatSubscriptionStatus(status: string): string {
  return {
    active: "사용 중",
    canceled: "해지됨",
    past_due: "결제 확인 필요",
    trialing: "체험 중",
  }[status] ?? status;
}

function formatNumber(value: number): string {
  return value.toLocaleString("ko-KR", {
    maximumFractionDigits: value >= 10 ? 0 : 1,
  });
}
