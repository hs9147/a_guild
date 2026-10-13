import {
  DomainConflictError,
  WorkspaceDeletionService,
  WorkspaceService,
  type WorkspaceDeletionPlan,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryWorkspaceDeletionRepository,
  InMemoryWorkspaceRepository,
} from "../src/index.js";

describe("workspace deletion policy", () => {
  it("deletes only planned objects after the grace period and retains legal exceptions", async () => {
    const fixture = await setup(plan());
    const scheduled = await fixture.service.request(
      fixture.workspace.id,
      "owner-1",
      fixture.workspace.id,
    );

    await expect(
      fixture.service.execute(
        fixture.workspace.id,
        scheduled.id,
        "owner-1",
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);
    fixture.now = new Date("2026-08-09T00:00:00.000Z");
    const completed = await fixture.service.execute(
      fixture.workspace.id,
      scheduled.id,
      "owner-1",
    );

    expect(completed).toMatchObject({
      attempts: 1,
      inventory: {
        deletableObjects: 1,
        retainedObjects: 1,
        retainedWorks: 1,
      },
      status: "completed",
    });
    expect(fixture.deleted).toEqual(["vault/source-delete"]);
    expect(await fixture.workspaces.findMembership(fixture.workspace.id, "owner-1")).toBeNull();
    expect(await fixture.workspaces.findById(fixture.workspace.id)).toMatchObject({
      status: "deleted",
    });
    expect(
      await fixture.service.get(
        fixture.workspace.id,
        scheduled.id,
        "owner-1",
      ),
    ).toEqual(completed);
  });

  it("records an object-store failure and resumes idempotently", async () => {
    const fixture = await setup(plan(), true);
    const scheduled = await fixture.service.request(
      fixture.workspace.id,
      "owner-1",
      fixture.workspace.id,
    );
    fixture.now = new Date("2026-08-09T00:00:00.000Z");

    await expect(
      fixture.service.execute(
        fixture.workspace.id,
        scheduled.id,
        "owner-1",
      ),
    ).rejects.toBeInstanceOf(DomainConflictError);
    expect(
      await fixture.service.get(
        fixture.workspace.id,
        scheduled.id,
        "owner-1",
      ),
    ).toMatchObject({ attempts: 1, status: "failed" });

    fixture.fail = false;
    const completed = await fixture.service.execute(
      fixture.workspace.id,
      scheduled.id,
      "owner-1",
    );
    expect(completed).toMatchObject({ attempts: 2, status: "completed" });
    expect(fixture.deleted).toEqual(["vault/source-delete"]);
  });

  it("requires the owner and exact workspace confirmation", async () => {
    const fixture = await setup(plan());
    await expect(
      fixture.service.request(fixture.workspace.id, "owner-1", "wrong"),
    ).rejects.toThrow(/정확히 일치/u);
    await expect(
      fixture.service.request(
        fixture.workspace.id,
        "not-owner",
        fixture.workspace.id,
      ),
    ).rejects.toThrow(/소유자/u);
  });
});

async function setup(deletionPlan: WorkspaceDeletionPlan, fail = false) {
  let sequence = 0;
  const fixture = {
    deleted: [] as string[],
    fail,
    now: new Date("2026-08-01T00:00:00.000Z"),
  };
  const dependencies = {
    clock: { now: () => fixture.now },
    ids: { next: () => `deletion-${++sequence}` },
  };
  const workspaces = new InMemoryWorkspaceRepository();
  const workspaceService = new WorkspaceService(workspaces, dependencies);
  const workspace = await workspaceService.create({
    name: "삭제 정책 검증",
    partyRef: "test-party-deletion",
    subject: "owner-1",
  });
  const requests = new InMemoryWorkspaceDeletionRepository(
    workspaces,
    () => deletionPlan,
  );
  const service = new WorkspaceDeletionService(
    workspaces,
    requests,
    {
      vault_source: {
        deleteObject: async (objectKey) => {
          if (fixture.fail) throw new Error("temporary object store failure");
          fixture.deleted.push(objectKey);
        },
      },
    },
    dependencies,
  );
  return Object.assign(fixture, { service, workspace, workspaces });
}

function plan(): WorkspaceDeletionPlan {
  const at = "2026-08-01T00:00:00.000Z";
  return {
    heldWorkIds: ["held-work"],
    inventory: {
      deletableObjects: 1,
      deletableWorks: 1,
      retainedObjects: 1,
      retainedWorks: 1,
      totalObjects: 2,
      totalWorks: 2,
    },
    objects: [
      {
        action: "delete",
        attempts: 0,
        objectKey: "vault/source-delete",
        status: "pending",
        storeKind: "vault_source",
        updatedAt: at,
      },
      {
        action: "retain",
        attempts: 0,
        objectKey: "vault/source-retain",
        retentionReason: "license_document",
        status: "retained",
        storeKind: "vault_source",
        updatedAt: at,
      },
    ],
    retentionExceptions: [
      { objectCount: 1, reason: "license_document", workCount: 1 },
    ],
  };
}
