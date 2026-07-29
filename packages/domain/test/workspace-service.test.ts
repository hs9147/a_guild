import type {
  WorkspaceMembershipResponse,
  WorkspaceMembershipView,
  WorkspaceResponse,
} from "@artist-guild/contracts";
import { describe, expect, it } from "vitest";

import {
  DomainForbiddenError,
  type WorkspaceRepository,
  WorkspaceService,
} from "../src/index.js";

class TestWorkspaceRepository implements WorkspaceRepository {
  readonly memberships: WorkspaceMembershipResponse[] = [];
  readonly workspaces: WorkspaceResponse[] = [];

  async create(
    workspace: WorkspaceResponse,
    ownerMembership: WorkspaceMembershipResponse,
  ): Promise<void> {
    this.workspaces.push(workspace);
    this.memberships.push(ownerMembership);
  }

  async findById(workspaceId: string): Promise<WorkspaceResponse | null> {
    return (
      this.workspaces.find((workspace) => workspace.id === workspaceId) ??
      null
    );
  }

  async findMembership(
    workspaceId: string,
    subject: string,
  ): Promise<WorkspaceMembershipResponse | null> {
    return (
      this.memberships.find(
        (membership) =>
          membership.workspaceId === workspaceId &&
          membership.subject === subject,
      ) ?? null
    );
  }

  async listBySubject(subject: string): Promise<WorkspaceMembershipView[]> {
    return this.memberships
      .filter((membership) => membership.subject === subject)
      .map((membership) => ({
        membership,
        workspace: this.workspaces.find(
          (workspace) => workspace.id === membership.workspaceId,
        )!,
      }));
  }

  async listMemberships(
    workspaceId: string,
  ): Promise<WorkspaceMembershipResponse[]> {
    return this.memberships.filter(
      (membership) => membership.workspaceId === workspaceId,
    );
  }

  async saveMembership(
    membership: WorkspaceMembershipResponse,
  ): Promise<void> {
    const index = this.memberships.findIndex(
      (candidate) =>
        candidate.workspaceId === membership.workspaceId &&
        candidate.subject === membership.subject,
    );

    if (index === -1) {
      this.memberships.push(membership);
    } else {
      this.memberships[index] = membership;
    }
  }
}

const dependencies = {
  clock: {
    now: () => new Date("2026-07-26T00:00:00.000Z"),
  },
  ids: {
    next: () => "workspace-1",
  },
};

describe("WorkspaceService", () => {
  it("creates an owner membership and enforces role permissions", async () => {
    const repository = new TestWorkspaceRepository();
    const service = new WorkspaceService(repository, dependencies);
    const workspace = await service.create({
      name: "  아티스트 팀  ",
      subject: "owner-subject",
    });

    await service.upsertMembership(
      workspace.id,
      "owner-subject",
      "viewer-subject",
      "viewer",
    );
    await service.upsertMembership(
      workspace.id,
      "owner-subject",
      "editor-subject",
      "editor",
    );

    await expect(
      service.requirePermission(
        workspace.id,
        "viewer-subject",
        "read",
      ),
    ).resolves.toMatchObject({ role: "viewer" });
    await expect(
      service.requirePermission(
        workspace.id,
        "viewer-subject",
        "write",
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(
      service.requirePermission(
        workspace.id,
        "owner-subject",
        "manage_billing",
      ),
    ).resolves.toMatchObject({ role: "owner" });
    await expect(
      service.requirePermission(
        workspace.id,
        "editor-subject",
        "manage_billing",
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(
      service.requirePermission(workspace.id, "outsider", "read"),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    expect(workspace).toMatchObject({
      createdBySubject: "owner-subject",
      name: "아티스트 팀",
    });
  });

  it("prevents an admin from assigning or modifying an owner role", async () => {
    const repository = new TestWorkspaceRepository();
    const service = new WorkspaceService(repository, dependencies);
    const workspace = await service.create({
      name: "권한 테스트",
      subject: "owner-subject",
    });
    await service.upsertMembership(
      workspace.id,
      "owner-subject",
      "admin-subject",
      "admin",
    );

    await expect(
      service.upsertMembership(
        workspace.id,
        "admin-subject",
        "new-owner",
        "owner",
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(
      service.upsertMembership(
        workspace.id,
        "admin-subject",
        "owner-subject",
        "editor",
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
  });
});
