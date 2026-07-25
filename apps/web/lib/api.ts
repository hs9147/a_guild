import type {
  CapabilitiesResponse,
  HealthResponse,
  ListCasesResponse,
  ListDetectionsResponse,
  ListWorksResponse,
} from "@artist-guild/contracts";

const apiBaseUrl = process.env.API_BASE_URL ?? "http://127.0.0.1:4000";

export interface DashboardData {
  capabilities: CapabilitiesResponse | null;
  cases: ListCasesResponse;
  detections: ListDetectionsResponse;
  health: HealthResponse | null;
  reachable: boolean;
  works: ListWorksResponse;
}

export async function getDashboardData(
  workspaceId: string,
): Promise<DashboardData> {
  try {
    const [health, capabilities, works, detections, cases] =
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
    ]);

    return {
      capabilities,
      cases,
      detections,
      health,
      reachable: true,
      works,
    };
  } catch {
    return {
      capabilities: null,
      cases: { items: [], nextCursor: null },
      detections: { items: [], nextCursor: null },
      health: null,
      reachable: false,
      works: { items: [], nextCursor: null },
    };
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`API request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}
