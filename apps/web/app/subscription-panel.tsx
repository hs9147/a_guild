import type { WorkspaceSubscriptionResponse } from "@artist-guild/contracts";

import {
  formatBytes,
  formatPlan,
  formatSubscriptionStatus,
  usagePercent,
} from "./subscription-view";

interface SubscriptionPanelProps {
  subscription: WorkspaceSubscriptionResponse | null;
}

export function SubscriptionPanel({
  subscription,
}: SubscriptionPanelProps): React.JSX.Element {
  if (!subscription) {
    return (
      <section className="panel subscription-panel">
        <div className="empty-state compact-empty">
          <p>구독 정보를 불러오지 못했습니다.</p>
          <span>API 연결 상태를 확인해 주세요.</span>
        </div>
      </section>
    );
  }

  return (
    <section className="panel subscription-panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Subscription & Usage</p>
          <h2>{formatPlan(subscription.plan)} 플랜</h2>
        </div>
        <span className={`subscription-status subscription-${subscription.status}`}>
          {formatSubscriptionStatus(subscription.status)} · revision {subscription.currentRevisionNumber}
        </span>
      </div>
      <div className="subscription-usage-grid">
        <UsageMeter
          label="등록 작품"
          limit={subscription.limits.maxWorks}
          used={subscription.usage.workCount}
        />
        <UsageMeter
          format={formatBytes}
          label="Vault 저장량"
          limit={subscription.limits.maxStorageBytes}
          used={subscription.usage.storageBytes}
        />
        <UsageMeter
          label="이번 달 모니터링"
          limit={subscription.limits.maxMonthlyMonitoringRuns}
          used={subscription.usage.monitoringRunsThisMonth}
        />
        <div className="subscription-limit-note">
          <span>최소 모니터링 주기</span>
          <strong>
            {formatMonitoringInterval(
              subscription.limits.minimumMonitoringIntervalMinutes,
            )}
          </strong>
        </div>
      </div>
    </section>
  );
}

function UsageMeter(props: {
  format?: (value: number) => string;
  label: string;
  limit: number | undefined;
  used: number;
}): React.JSX.Element {
  const percent = usagePercent(props.used, props.limit);
  const format = props.format ?? ((value: number) => value.toLocaleString("ko-KR"));
  return (
    <div className="usage-meter">
      <div>
        <span>{props.label}</span>
        <strong>
          {format(props.used)} / {props.limit === undefined ? "무제한" : format(props.limit)}
        </strong>
      </div>
      {percent === null ? (
        <span className="unlimited-meter">플랜 제한 없음</span>
      ) : (
        <progress aria-label={`${props.label} ${percent}% 사용`} max={100} value={percent} />
      )}
    </div>
  );
}

function formatMonitoringInterval(minutes: number): string {
  if (minutes % 1_440 === 0) return `${minutes / 1_440}일`;
  if (minutes % 60 === 0) return `${minutes / 60}시간`;
  return `${minutes}분`;
}
