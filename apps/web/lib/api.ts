import type {
  CapabilitiesResponse,
  CaseCaptureOperationsStatusResponse,
  CryptographicOperationsStatusResponse,
  HealthResponse,
  ListCasesResponse,
  ListDetectionsResponse,
  ListLicensesResponse,
  ListNotificationsResponse,
  ListWorksResponse,
  NotificationPreferenceResponse,
  ListWorkspaceRetentionPoliciesResponse,
  ListVaultFilesResponse,
  VaultFileResponse,
  WorkspaceSubscriptionResponse,
} from "@artist-guild/contracts";

const apiBaseUrl = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";

export interface DashboardData {
  capabilities: CapabilitiesResponse | null;
  cases: ListCasesResponse;
  captureOperations: CaseCaptureOperationsStatusResponse | null;
  cryptographicOperations: CryptographicOperationsStatusResponse | null;
  detections: ListDetectionsResponse;
  health: HealthResponse | null;
  eventOperations: EventOperationsStatus | null;
  licenses: ListLicensesResponse;
  notifications: ListNotificationsResponse;
  notificationPreference: NotificationPreferenceResponse | null;
  retentionPolicies: ListWorkspaceRetentionPoliciesResponse;
  reachable: boolean;
  subscription: WorkspaceSubscriptionResponse | null;
  vaultFiles: VaultFileResponse[];
  works: ListWorksResponse;
}

export async function getDashboardData(
  workspaceId: string,
): Promise<DashboardData> {
  try {
    const [health, capabilities, works, detections, cases, licenses, notifications, notificationPreference, eventOperations, captureOperations, cryptographicOperations, retentionPolicies, subscription] =
      await Promise.all([
      apiFetch<HealthResponse>("/health"),
      apiFetch<CapabilitiesResponse>("/v1/system/capabilities"),
      apiFetch<ListWorksResponse>("/v1/works", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<ListDetectionsResponse>("/v1/detections", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<ListCasesResponse>("/v1/cases", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<ListLicensesResponse>("/v1/licenses", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<ListNotificationsResponse>("/v1/notifications?limit=20", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<NotificationPreferenceResponse>("/v1/notification-preferences/me", {
        headers: { "x-workspace-id": workspaceId },
      }),
      apiFetch<EventOperationsStatus>("/v1/operations/events/status", {
        headers: { "x-workspace-id": workspaceId },
      }).catch(() => null),
      apiFetch<CaseCaptureOperationsStatusResponse>(
        "/v1/operations/captures/status",
        { headers: { "x-workspace-id": workspaceId } },
      ).catch(() => null),
      apiFetch<CryptographicOperationsStatusResponse>(
        "/v1/operations/cryptography/status",
        { headers: { "x-workspace-id": workspaceId } },
      ).catch(() => null),
      apiFetch<ListWorkspaceRetentionPoliciesResponse>(`/v1/workspaces/${encodeURIComponent(workspaceId)}/retention-policies`),
      apiFetch<WorkspaceSubscriptionResponse>("/v1/subscription", {
        headers: { "x-workspace-id": workspaceId },
      }),
    ]);

    const vaultFiles = (
      await Promise.all(
        works.items.map((work) =>
          apiFetch<ListVaultFilesResponse>(
            `/v1/works/${encodeURIComponent(work.id)}/files`,
            { headers: { "x-workspace-id": workspaceId } },
          ).catch(() => ({ items: [], nextCursor: null })),
        ),
      )
    ).flatMap((page) => page.items);

    return {
      capabilities,
      cases,
      captureOperations,
      cryptographicOperations,
      detections,
      health,
      eventOperations,
      licenses,
      notifications,
      notificationPreference,
      reachable: true,
      retentionPolicies,
      subscription,
      vaultFiles,
      works,
    };
  } catch {
    return {
      capabilities: null,
      cases: { items: [], nextCursor: null },
      captureOperations: null,
      cryptographicOperations: null,
      detections: { items: [], nextCursor: null },
      health: null,
      eventOperations: null,
      licenses: { items: [], nextCursor: null },
      notifications: { items: [], nextCursor: null },
      notificationPreference: null,
      reachable: false,
      retentionPolicies: { items: [], nextCursor: null },
      subscription: null,
      vaultFiles: [],
      works: { items: [], nextCursor: null },
    };
  }
}

export interface EventOperationsStatus {
  alerts: { status: "critical" | "ok" | "warning" };
  delays: { inboxOldestMs: number; outboxOldestMs: number };
  inbox: { failed: number; processing: number };
  outbox: { failed: number; pending: number };
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  const accessToken = process.env.API_ACCESS_TOKEN;
  const developmentSubject = process.env.DEVELOPMENT_SUBJECT;
  if (accessToken) headers.set("authorization", `Bearer ${accessToken}`);
  if (developmentSubject) headers.set("x-development-subject", developmentSubject);
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`API request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}
