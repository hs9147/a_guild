import type {
  CryptographicOperationService,
  CryptographicOperationsStatusResponse,
} from "@artist-guild/contracts";

const SERVICES: CryptographicOperationService[] = ["kms", "tsa"];

export function renderCryptographicPrometheusMetrics(
  status: CryptographicOperationsStatusResponse,
): string {
  const lines = [
    "# HELP artist_guild_cryptographic_process_start_time_seconds Process start time as a Unix timestamp.",
    "# TYPE artist_guild_cryptographic_process_start_time_seconds gauge",
    `artist_guild_cryptographic_process_start_time_seconds ${timestampSeconds(status.processStartedAt)}`,
    "# HELP artist_guild_cryptographic_service_configured Whether the cryptographic service is configured.",
    "# TYPE artist_guild_cryptographic_service_configured gauge",
  ];
  for (const service of SERVICES) {
    lines.push(
      `artist_guild_cryptographic_service_configured{service="${service}"} ${status.services[service].configured ? 1 : 0}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_operations_total Cryptographic operations observed since process start.",
    "# TYPE artist_guild_cryptographic_operations_total counter",
  );
  for (const service of SERVICES) {
    const counts = status.services[service].counts;
    lines.push(
      `artist_guild_cryptographic_operations_total{outcome="attempted",service="${service}"} ${counts.attempted}`,
      `artist_guild_cryptographic_operations_total{outcome="succeeded",service="${service}"} ${counts.succeeded}`,
      `artist_guild_cryptographic_operations_total{outcome="failed",service="${service}"} ${counts.failed}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_operation_duration_seconds Total observed operation duration.",
    "# TYPE artist_guild_cryptographic_operation_duration_seconds summary",
  );
  for (const service of SERVICES) {
    const observed = status.services[service];
    lines.push(
      `artist_guild_cryptographic_operation_duration_seconds_sum{service="${service}"} ${millisecondsToSeconds(observed.latency.totalMs)}`,
      `artist_guild_cryptographic_operation_duration_seconds_count{service="${service}"} ${observed.counts.attempted}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_operation_duration_seconds_maximum Maximum observed operation duration since process start.",
    "# TYPE artist_guild_cryptographic_operation_duration_seconds_maximum gauge",
  );
  for (const service of SERVICES) {
    const observed = status.services[service];
    lines.push(
      `artist_guild_cryptographic_operation_duration_seconds_maximum{service="${service}"} ${millisecondsToSeconds(observed.latency.maximumMs)}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_consecutive_failures Current consecutive failure count.",
    "# TYPE artist_guild_cryptographic_consecutive_failures gauge",
  );
  for (const service of SERVICES) {
    lines.push(
      `artist_guild_cryptographic_consecutive_failures{service="${service}"} ${status.services[service].consecutiveFailures}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_last_success_time_seconds Last successful operation time as a Unix timestamp, or zero.",
    "# TYPE artist_guild_cryptographic_last_success_time_seconds gauge",
  );
  for (const service of SERVICES) {
    const observed = status.services[service];
    lines.push(
      `artist_guild_cryptographic_last_success_time_seconds{service="${service}"} ${observed.lastSuccessAt ? timestampSeconds(observed.lastSuccessAt) : 0}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_last_failure_time_seconds Last failed operation time as a Unix timestamp, or zero.",
    "# TYPE artist_guild_cryptographic_last_failure_time_seconds gauge",
  );
  for (const service of SERVICES) {
    const observed = status.services[service];
    lines.push(
      `artist_guild_cryptographic_last_failure_time_seconds{service="${service}"} ${observed.lastFailure ? timestampSeconds(observed.lastFailure.at) : 0}`,
    );
  }
  lines.push(
    "# HELP artist_guild_cryptographic_alert_status Current process-local alert status as a one-hot gauge.",
    "# TYPE artist_guild_cryptographic_alert_status gauge",
  );
  for (const severity of ["ok", "warning", "critical"] as const) {
    lines.push(
      `artist_guild_cryptographic_alert_status{severity="${severity}"} ${status.alerts.status === severity ? 1 : 0}`,
    );
  }
  return `${lines.join("\n")}\n`;
}

function millisecondsToSeconds(value: number): string {
  return (value / 1_000).toFixed(6).replace(/\.?0+$/u, "") || "0";
}

function timestampSeconds(value: string): string {
  const milliseconds = Date.parse(value);
  if (!Number.isFinite(milliseconds)) {
    throw new Error("암호 서비스 metric 시각이 올바르지 않습니다.");
  }
  return (milliseconds / 1_000).toFixed(3).replace(/\.?0+$/u, "");
}
