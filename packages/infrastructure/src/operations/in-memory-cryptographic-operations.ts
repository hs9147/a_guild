import type {
  CryptographicOperationName,
  CryptographicOperationService,
  CryptographicOperationsAlertReason,
  CryptographicOperationsStatusResponse,
} from "@artist-guild/contracts";
import type {
  CryptographicOperationObservation,
  CryptographicOperationObserver,
  CryptographicOperationsQuery,
} from "@artist-guild/domain";

export interface InMemoryCryptographicOperationsOptions {
  configured?: Partial<Record<CryptographicOperationService, boolean>>;
  criticalConsecutiveFailures?: number;
  failureWindowMs?: number;
  maxEntries?: number;
  now?: () => Date;
}

type Aggregate = {
  attempted: number;
  consecutiveFailures: number;
  failed: number;
  lastFailure: CryptographicOperationObservation | null;
  lastSuccessAt: string | null;
  maximumDurationMs: number;
  succeeded: number;
  totalDurationMs: number;
};

const SERVICES = ["kms", "tsa"] as const;

export class InMemoryCryptographicOperations
  implements CryptographicOperationObserver, CryptographicOperationsQuery
{
  private readonly aggregates: Record<CryptographicOperationService, Aggregate> = {
    kms: emptyAggregate(),
    tsa: emptyAggregate(),
  };
  private readonly configured: Record<CryptographicOperationService, boolean>;
  private readonly criticalConsecutiveFailures: number;
  private readonly entries: CryptographicOperationObservation[] = [];
  private readonly failureWindowMs: number;
  private readonly maxEntries: number;
  private readonly now: () => Date;
  private readonly processStartedAt: string;

  constructor(options: InMemoryCryptographicOperationsOptions = {}) {
    this.configured = {
      kms: options.configured?.kms ?? false,
      tsa: options.configured?.tsa ?? false,
    };
    this.criticalConsecutiveFailures = positiveInteger(
      options.criticalConsecutiveFailures,
      3,
      100,
      "암호 서비스 연속 실패 임계값",
    );
    this.failureWindowMs = positiveInteger(
      options.failureWindowMs,
      15 * 60_000,
      7 * 86_400_000,
      "암호 서비스 실패 관측 구간",
    );
    this.maxEntries = positiveInteger(
      options.maxEntries,
      1_000,
      100_000,
      "암호 서비스 관측 보존 건수",
    );
    this.now = options.now ?? (() => new Date());
    this.processStartedAt = this.now().toISOString();
  }

  record(observation: CryptographicOperationObservation): void {
    const normalized = normalizeObservation(observation);
    const aggregate = this.aggregates[normalized.service];
    aggregate.attempted += 1;
    aggregate.totalDurationMs += normalized.durationMs;
    aggregate.maximumDurationMs = Math.max(
      aggregate.maximumDurationMs,
      normalized.durationMs,
    );
    if (normalized.outcome === "succeeded") {
      aggregate.succeeded += 1;
      aggregate.consecutiveFailures = 0;
      aggregate.lastSuccessAt = normalized.at;
    } else {
      aggregate.failed += 1;
      aggregate.consecutiveFailures += 1;
      aggregate.lastFailure = normalized;
    }
    this.entries.push(normalized);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
  }

  status(): CryptographicOperationsStatusResponse {
    const measuredAt = this.now().toISOString();
    const cutoff = Date.parse(measuredAt) - this.failureWindowMs;
    const reasons: CryptographicOperationsAlertReason[] = [];
    for (const service of SERVICES) {
      if (!this.configured[service]) continue;
      const aggregate = this.aggregates[service];
      if (
        aggregate.consecutiveFailures >=
        this.criticalConsecutiveFailures
      ) {
        reasons.push(`${service}_consecutive_failures`);
      } else if (
        aggregate.lastFailure &&
        Date.parse(aggregate.lastFailure.at) >= cutoff
      ) {
        reasons.push(`${service}_recent_failures`);
      }
    }
    const status = reasons.some((reason) =>
      reason.endsWith("_consecutive_failures"),
    )
      ? "critical"
      : reasons.length > 0
        ? "warning"
        : "ok";

    return {
      alerts: {
        criticalConsecutiveFailures:
          this.criticalConsecutiveFailures,
        failureWindowMs: this.failureWindowMs,
        reasons,
        status,
      },
      measuredAt,
      processStartedAt: this.processStartedAt,
      services: {
        kms: this.serviceStatus("kms"),
        tsa: this.serviceStatus("tsa"),
      },
    };
  }

  private serviceStatus(service: CryptographicOperationService) {
    const aggregate = this.aggregates[service];
    return {
      configured: this.configured[service],
      consecutiveFailures: aggregate.consecutiveFailures,
      counts: {
        attempted: aggregate.attempted,
        failed: aggregate.failed,
        succeeded: aggregate.succeeded,
      },
      latency: {
        averageMs:
          aggregate.attempted === 0
            ? 0
            : rounded(
                aggregate.totalDurationMs / aggregate.attempted,
              ),
        maximumMs: rounded(aggregate.maximumDurationMs),
        totalMs: rounded(aggregate.totalDurationMs),
      },
      lastFailure: aggregate.lastFailure
        ? {
            at: aggregate.lastFailure.at,
            code: aggregate.lastFailure.failureCode!,
            operation: aggregate.lastFailure.operation,
          }
        : null,
      lastSuccessAt: aggregate.lastSuccessAt,
    };
  }
}

function emptyAggregate(): Aggregate {
  return {
    attempted: 0,
    consecutiveFailures: 0,
    failed: 0,
    lastFailure: null,
    lastSuccessAt: null,
    maximumDurationMs: 0,
    succeeded: 0,
    totalDurationMs: 0,
  };
}

function normalizeObservation(
  value: CryptographicOperationObservation,
): CryptographicOperationObservation {
  if (!validOperation(value.service, value.operation)) {
    throw new Error("암호 서비스 관측 operation이 올바르지 않습니다.");
  }
  if (
    !Number.isFinite(value.durationMs) ||
    value.durationMs < 0 ||
    value.durationMs > 24 * 60 * 60_000 ||
    Number.isNaN(Date.parse(value.at))
  ) {
    throw new Error("암호 서비스 관측 값이 올바르지 않습니다.");
  }
  const failureCode =
    value.outcome === "failed"
      ? normalizeFailureCode(value.failureCode)
      : undefined;
  return {
    at: new Date(value.at).toISOString(),
    durationMs: rounded(value.durationMs),
    ...(failureCode ? { failureCode } : {}),
    operation: value.operation,
    outcome: value.outcome,
    service: value.service,
  };
}

function validOperation(
  service: CryptographicOperationService,
  operation: CryptographicOperationName,
): boolean {
  return service === "kms"
    ? operation === "kms_get_public_key" || operation === "kms_sign"
    : operation === "tsa_query" ||
        operation === "tsa_certificate_status" ||
        operation === "tsa_submit" ||
        operation === "tsa_verify";
}

function normalizeFailureCode(value: string | undefined): string {
  const normalized = (value ?? "unknown_failure")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9:_-]+/gu, "_")
    .slice(0, 100);
  if (/^http_[45]\d{2}$/u.test(normalized)) return normalized;
  return SAFE_FAILURE_CODES.has(normalized)
    ? normalized
    : "other_failure";
}

const SAFE_FAILURE_CODES = new Set([
  "accessdeniedexception",
  "dependencytimeoutexception",
  "disabledexception",
  "error",
  "certificate_status_invalid",
  "certificate_status_revoked",
  "certificate_status_stale",
  "invalid_content_type",
  "invalid_metadata",
  "invalid_query",
  "invalid_trusted_time",
  "invalidkmssigningkeyconfiguration",
  "invalidkmssignatureresponse",
  "kmsinternalexception",
  "kmsinvalidstateexception",
  "notfoundexception",
  "throttlingexception",
  "timeout",
  "unknown_failure",
]);

function rounded(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function positiveInteger(
  value: number | undefined,
  fallback: number,
  max: number,
  label: string,
): number {
  const resolved = value ?? fallback;
  if (!Number.isSafeInteger(resolved) || resolved < 1 || resolved > max) {
    throw new Error(`${label}이 올바르지 않습니다.`);
  }
  return resolved;
}
