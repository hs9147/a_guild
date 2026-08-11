import type { OutboxEvent } from "../events/outbox-event.js";
import type { LicenseTemplate } from "../model/license-template.js";
import type { LicenseTemplateResponse } from "@artist-guild/contracts";

export interface LicenseTemplateRepository {
  findAllByWorkspace(workspaceId: string): Promise<LicenseTemplateResponse[]>;
  findById(
    workspaceId: string,
    templateId: string,
  ): Promise<LicenseTemplateResponse | null>;
  save(
    template: LicenseTemplate,
    events?: readonly OutboxEvent[],
  ): Promise<void>;
}
