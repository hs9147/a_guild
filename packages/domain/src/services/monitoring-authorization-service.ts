import type { LicenseService } from "./license-service.js";
import type { MonitoringAllowlistService } from "./monitoring-allowlist-service.js";

export interface MonitoringAuthorizationMatch {
  domain: string;
  reason?: string;
}

export interface MonitoringAuthorizationMatcher {
  match(
    workspaceId: string,
    workId: string,
    candidateDomain: string,
  ): Promise<MonitoringAuthorizationMatch | null>;
}

export class MonitoringAuthorizationService
  implements MonitoringAuthorizationMatcher
{
  constructor(
    private readonly allowlist: Pick<MonitoringAllowlistService, "match">,
    private readonly licenses: Pick<LicenseService, "matchDomain">,
  ) {}

  async match(
    workspaceId: string,
    workId: string,
    candidateDomain: string,
  ): Promise<MonitoringAuthorizationMatch | null> {
    const allowlistMatch = await this.allowlist.match(
      workspaceId,
      workId,
      candidateDomain,
    );

    if (allowlistMatch) {
      return allowlistMatch;
    }

    return this.licenses.matchDomain(
      workspaceId,
      workId,
      candidateDomain,
    );
  }
}
