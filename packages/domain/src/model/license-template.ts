import type {
  CreateLicenseTemplateRequest,
  LicenseTemplateResponse,
  UpdateLicenseTemplateRequest,
} from "@artist-guild/contracts";

import { DomainValidationError } from "../errors.js";
import {
  normalizeLicenseDomains,
  normalizeLicenseTerms,
} from "./license.js";
import type { WorkDependencies } from "./work.js";

export interface CreateLicenseTemplateCommand
  extends CreateLicenseTemplateRequest {
  createdBySubject: string;
  workspaceId: string;
}

export class LicenseTemplate {
  private constructor(private readonly state: LicenseTemplateResponse) {}

  static create(
    command: CreateLicenseTemplateCommand,
    dependencies: WorkDependencies,
  ): LicenseTemplate {
    const now = dependencies.clock.now().toISOString();
    const state: LicenseTemplateResponse = {
      createdAt: now,
      createdBySubject: text(command.createdBySubject, "생성 주체", 500),
      currentRevisionNumber: 1,
      defaultValidityDays: validityDays(command.defaultValidityDays),
      domains: normalizeLicenseDomains(command.domains ?? []),
      id: dependencies.ids.next(),
      name: text(command.name, "템플릿 이름", 200),
      revisions: [],
      terms: normalizeLicenseTerms(command.terms),
      updatedAt: now,
      workspaceId: text(command.workspaceId, "작업공간 식별자", 200),
    };
    const description = optionalText(command.description, 2_000);
    if (description) state.description = description;
    state.revisions.push(revision(state, 1, state.createdBySubject, now));
    return new LicenseTemplate(state);
  }

  static restore(snapshot: LicenseTemplateResponse): LicenseTemplate {
    return new LicenseTemplate(structuredClone(snapshot));
  }

  revise(
    input: UpdateLicenseTemplateRequest,
    changedBySubject: string,
    dependencies: WorkDependencies,
  ): boolean {
    const next = this.snapshot();
    if (input.name !== undefined) {
      next.name = text(input.name, "템플릿 이름", 200);
    }
    if (input.description !== undefined) {
      const description = optionalText(input.description ?? undefined, 2_000);
      if (description) next.description = description;
      else delete next.description;
    }
    if (input.defaultValidityDays !== undefined) {
      next.defaultValidityDays = validityDays(input.defaultValidityDays);
    }
    if (input.domains !== undefined) {
      next.domains = normalizeLicenseDomains(input.domains);
    }
    if (input.terms !== undefined) {
      next.terms = normalizeLicenseTerms(input.terms);
    }
    if (sameCurrent(this.state, next)) return false;

    const now = dependencies.clock.now().toISOString();
    this.state.name = next.name;
    this.state.defaultValidityDays = next.defaultValidityDays;
    this.state.domains = next.domains;
    this.state.terms = next.terms;
    if (next.description) this.state.description = next.description;
    else delete this.state.description;
    this.state.currentRevisionNumber += 1;
    this.state.updatedAt = now;
    this.state.revisions.push(
      revision(
        this.state,
        this.state.currentRevisionNumber,
        text(changedBySubject, "변경 주체", 500),
        now,
      ),
    );
    return true;
  }

  snapshot(): LicenseTemplateResponse {
    return structuredClone(this.state);
  }
}

function revision(
  template: LicenseTemplateResponse,
  revisionNumber: number,
  changedBySubject: string,
  changedAt: string,
): LicenseTemplateResponse["revisions"][number] {
  return {
    changedAt,
    changedBySubject,
    defaultValidityDays: template.defaultValidityDays,
    domains: structuredClone(template.domains),
    name: template.name,
    revisionNumber,
    terms: structuredClone(template.terms),
    ...(template.description ? { description: template.description } : {}),
  };
}

function validityDays(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > 3_650) {
    throw new DomainValidationError(
      "기본 이용 기간은 1~3650일 정수여야 합니다.",
    );
  }
  return value;
}

function text(value: string, field: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) {
    throw new DomainValidationError(`${field}이 올바르지 않습니다.`);
  }
  return normalized;
}

function optionalText(
  value: string | undefined,
  maximum: number,
): string | undefined {
  const normalized = value?.trim();
  if (!normalized) return undefined;
  if (normalized.length > maximum) {
    throw new DomainValidationError("템플릿 설명이 너무 깁니다.");
  }
  return normalized;
}

function sameCurrent(
  left: LicenseTemplateResponse,
  right: LicenseTemplateResponse,
): boolean {
  return (
    left.name === right.name &&
    left.description === right.description &&
    left.defaultValidityDays === right.defaultValidityDays &&
    JSON.stringify(left.domains) === JSON.stringify(right.domains) &&
    JSON.stringify(left.terms) === JSON.stringify(right.terms)
  );
}
