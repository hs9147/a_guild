import type {
  LicenseTemplateResponse,
  UpdateLicenseTemplateRequest,
} from "@artist-guild/contracts";

import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  LicenseTemplate,
  type CreateLicenseTemplateCommand,
} from "../model/license-template.js";
import type { WorkDependencies } from "../model/work.js";
import type { LicenseTemplateRepository } from "../ports/license-template-repository.js";

export class LicenseTemplateService {
  constructor(
    private readonly repository: LicenseTemplateRepository,
    private readonly dependencies: WorkDependencies,
  ) {}

  async create(
    command: CreateLicenseTemplateCommand,
  ): Promise<LicenseTemplateResponse> {
    const template = LicenseTemplate.create(command, this.dependencies);
    const snapshot = template.snapshot();
    await this.repository.save(template, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "license_template",
          occurredAt: snapshot.createdAt,
          payload: { revisionNumber: 1 },
          type: "license.template.created",
          workspaceId: snapshot.workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }

  async list(workspaceId: string): Promise<LicenseTemplateResponse[]> {
    return this.repository.findAllByWorkspace(workspaceId);
  }

  async get(
    workspaceId: string,
    templateId: string,
  ): Promise<LicenseTemplateResponse> {
    const template = await this.repository.findById(workspaceId, templateId);
    if (!template) {
      throw new DomainNotFoundError("라이선스 템플릿을 찾을 수 없습니다.");
    }
    return template;
  }

  async revise(
    workspaceId: string,
    templateId: string,
    input: UpdateLicenseTemplateRequest,
    changedBySubject: string,
  ): Promise<LicenseTemplateResponse> {
    const before = await this.get(workspaceId, templateId);
    const template = LicenseTemplate.restore(before);
    if (!template.revise(input, changedBySubject, this.dependencies)) {
      return before;
    }
    const snapshot = template.snapshot();
    await this.repository.save(template, [
      createOutboxEvent(
        {
          aggregateId: snapshot.id,
          aggregateType: "license_template",
          occurredAt: snapshot.updatedAt,
          payload: {
            revisionNumber: snapshot.currentRevisionNumber,
            revisedBySubject: changedBySubject,
          },
          type: "license.template.revised",
          workspaceId,
        },
        this.dependencies,
      ),
    ]);
    return snapshot;
  }
}
