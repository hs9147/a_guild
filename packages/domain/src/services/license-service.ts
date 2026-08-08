import type {
  ChangeLicenseStatusRequest,
  CreateLicenseRequest,
  LicenseDomainRule,
  LicenseResponse,
} from "@artist-guild/contracts";

import {
  DomainNotFoundError,
  DomainValidationError,
} from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  License,
  licenseEffectivity,
  presentLicense,
  type CreateLicenseCommand,
} from "../model/license.js";
import {
  monitoringDomainMatches,
  normalizeMonitoringDomain,
} from "../model/monitoring-allowlist-entry.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseRepository } from "../ports/license-repository.js";
import type { LicenseTemplateRepository } from "../ports/license-template-repository.js";
import type { WorkRepository } from "../ports/work-repository.js";

export interface LicenseDomainAuthorization {
  domain: string;
  licenseId: string;
  reason: string;
}

export interface CreateLicenseServiceCommand extends CreateLicenseRequest {
  createdBySubject: string;
  workspaceId: string;
}

export class LicenseService {
  constructor(
    private readonly licenses: LicenseRepository,
    private readonly works: WorkRepository,
    private readonly dependencies: WorkDependencies,
    private readonly templates?: LicenseTemplateRepository,
  ) {}

  async create(command: CreateLicenseServiceCommand): Promise<LicenseResponse> {
    const work = await this.works.findById(
      command.workspaceId,
      command.workId,
    );

    if (!work) {
      throw new DomainNotFoundError(
        "라이선스를 발급할 작품을 찾을 수 없습니다.",
      );
    }

    const template = command.templateId
      ? await this.templates?.findById(command.workspaceId, command.templateId)
      : undefined;
    if (command.templateId && !template) {
      throw new DomainNotFoundError("라이선스 템플릿을 찾을 수 없습니다.");
    }
    if (command.templateId && command.terms) {
      throw new DomainValidationError(
        "템플릿과 직접 라이선스 조건을 동시에 지정할 수 없습니다.",
      );
    }
    if (command.templateId && command.domains !== undefined) {
      throw new DomainValidationError(
        "템플릿과 직접 허용 도메인을 동시에 지정할 수 없습니다.",
      );
    }
    if (!template && !command.terms) {
      throw new DomainValidationError(
        "라이선스 조건 또는 템플릿이 필요합니다.",
      );
    }
    const validUntil =
      command.validUntil ??
      (template
        ? addUtcDays(command.validFrom, template.defaultValidityDays)
        : undefined);
    if (!validUntil) {
      throw new DomainValidationError(
        "직접 조건 라이선스에는 종료 시각이 필요합니다.",
      );
    }
    const licenseCommand: CreateLicenseCommand = {
      ...command,
      ...((template?.domains ?? command.domains) !== undefined
        ? { domains: template?.domains ?? command.domains! }
        : {}),
      terms: template?.terms ?? command.terms!,
      validUntil,
      ...(template
        ? { templateRevisionNumber: template.currentRevisionNumber }
        : {}),
    };
    const license = License.create(licenseCommand, this.dependencies);
    const snapshot = license.snapshot();
    const event = createOutboxEvent(
      {
        aggregateId: snapshot.id,
        aggregateType: "license",
        occurredAt: snapshot.createdAt,
        payload: {
          revisionNumber: snapshot.revisionNumber,
          status: snapshot.status,
          workId: snapshot.workId,
        },
        type: "license.created",
        workspaceId: snapshot.workspaceId,
      },
      this.dependencies,
    );

    await this.licenses.save(license, [event]);
    return presentLicense(snapshot, this.dependencies.clock.now());
  }

  async get(
    workspaceId: string,
    licenseId: string,
  ): Promise<LicenseResponse> {
    const snapshot = await this.licenses.findById(workspaceId, licenseId);

    if (!snapshot) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }

    return presentLicense(snapshot, this.dependencies.clock.now());
  }

  async list(
    workspaceId: string,
    workId?: string,
  ): Promise<LicenseResponse[]> {
    const snapshots = await this.licenses.findAllByWorkspace(
      workspaceId,
      workId,
    );
    const now = this.dependencies.clock.now();

    return snapshots.map((snapshot) => presentLicense(snapshot, now));
  }

  async changeStatus(
    workspaceId: string,
    licenseId: string,
    input: ChangeLicenseStatusRequest,
    changedBySubject: string,
  ): Promise<LicenseResponse> {
    const snapshot = await this.licenses.findById(workspaceId, licenseId);

    if (!snapshot) {
      throw new DomainNotFoundError("라이선스를 찾을 수 없습니다.");
    }

    const license = License.restore(snapshot);
    license.changeStatus(
      {
        changedBySubject,
        ...(input.note ? { note: input.note } : {}),
        status: input.status,
      },
      this.dependencies,
    );
    const updated = license.snapshot();
    const events =
      snapshot.status === updated.status
        ? []
        : [
            createOutboxEvent(
              {
                aggregateId: updated.id,
                aggregateType: "license",
                occurredAt: updated.updatedAt,
                payload: {
                  fromStatus: snapshot.status,
                  toStatus: updated.status,
                  workId: updated.workId,
                },
                type: "license.status.changed",
                workspaceId: updated.workspaceId,
              },
              this.dependencies,
            ),
          ];

    await this.licenses.save(license, events);
    return presentLicense(updated, this.dependencies.clock.now());
  }

  async matchDomain(
    workspaceId: string,
    workId: string,
    candidateDomain: string,
  ): Promise<LicenseDomainAuthorization | null> {
    const domain = normalizeMonitoringDomain(candidateDomain);
    const licenses = await this.licenses.findAllByWorkspace(
      workspaceId,
      workId,
    );
    const now = this.dependencies.clock.now();

    for (const license of licenses) {
      if (licenseEffectivity(license, now) !== "active") {
        continue;
      }

      const rule = bestDomainMatch(domain, license.domains);

      if (rule) {
        return {
          domain: rule.domain,
          licenseId: license.id,
          reason: `유효한 라이선스 자동 판정: ${license.id} (${rule.domain})`,
        };
      }
    }

    return null;
  }
}

function addUtcDays(start: string, days: number): string {
  const value = new Date(start);
  if (Number.isNaN(value.getTime())) {
    throw new DomainValidationError("라이선스 시작 시각이 올바르지 않습니다.");
  }
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString();
}

function bestDomainMatch(
  domain: string,
  rules: LicenseDomainRule[],
): LicenseDomainRule | undefined {
  return rules
    .filter((rule) => monitoringDomainMatches(domain, rule))
    .sort(
      (left, right) =>
        right.domain.length - left.domain.length ||
        Number(left.includeSubdomains) -
          Number(right.includeSubdomains),
    )[0];
}
