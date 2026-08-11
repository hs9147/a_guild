import type {
  LicenseTemplate,
  LicenseTemplateRepository,
} from "@artist-guild/domain";
import type { LicenseTemplateResponse } from "@artist-guild/contracts";

export class InMemoryLicenseTemplateRepository
  implements LicenseTemplateRepository
{
  private readonly templates = new Map<string, LicenseTemplateResponse>();

  async findAllByWorkspace(
    workspaceId: string,
  ): Promise<LicenseTemplateResponse[]> {
    return [...this.templates.values()]
      .filter((template) => template.workspaceId === workspaceId)
      .sort(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) ||
          right.id.localeCompare(left.id),
      )
      .map((template) => structuredClone(template));
  }

  async findById(
    workspaceId: string,
    templateId: string,
  ): Promise<LicenseTemplateResponse | null> {
    const template = this.templates.get(templateId);
    return template?.workspaceId === workspaceId
      ? structuredClone(template)
      : null;
  }

  async save(template: LicenseTemplate): Promise<void> {
    const snapshot = template.snapshot();
    this.templates.set(snapshot.id, snapshot);
  }
}
