import type { LicenseTerms } from "@artist-guild/contracts";
import {
  DomainConflictError,
  DomainForbiddenError,
  DomainValidationError,
  LicenseAcceptanceService,
  LicenseService,
  WorkService,
} from "@artist-guild/domain";
import { describe, expect, it } from "vitest";

import {
  InMemoryLicenseAcceptanceSessionRepository,
  InMemoryLicenseRepository,
  InMemoryWorkRepository,
  NodeLicenseAcceptanceSecurity,
} from "../src/index.js";

const terms: LicenseTerms = {
  allowAiTraining: false,
  allowMerchandise: false,
  allowModification: false,
  allowRedistribution: false,
  allowSublicensing: false,
  amountMicros: "1000000",
  creditRequired: true,
  currency: "KRW",
  exclusive: false,
  media: ["웹"],
  paymentStatus: "paid",
  territories: ["KR"],
  usageType: "commercial",
};

describe("license acceptance workflow", () => {
  it("uses a hashed bearer token and atomically accepts the issued license", async () => {
    let now = new Date("2026-08-08T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `acceptance-flow-${++sequence}` },
    };
    const licenseRepository = new InMemoryLicenseRepository();
    const workRepository = new InMemoryWorkRepository();
    const sessionRepository =
      new InMemoryLicenseAcceptanceSessionRepository(licenseRepository);
    const security = new NodeLicenseAcceptanceSecurity();
    const workService = new WorkService(workRepository, dependencies);
    const licenseService = new LicenseService(
      licenseRepository,
      workRepository,
      dependencies,
    );
    const acceptance = new LicenseAcceptanceService(
      sessionRepository,
      licenseRepository,
      workRepository,
      security,
      dependencies,
    );
    const work = await workService.create({
      title: "수락 흐름 작품",
      workspaceId: "workspace-acceptance",
    });
    const license = await licenseService.create({
      buyerEmail: "buyer@example.com",
      buyerName: "구매자",
      createdBySubject: "artist-1",
      terms,
      validFrom: "2026-08-01T00:00:00.000Z",
      validUntil: "2027-08-01T00:00:00.000Z",
      workId: work.id,
      workspaceId: work.workspaceId,
    });
    await licenseService.changeStatus(
      work.workspaceId,
      license.id,
      { status: "issued" },
      "artist-1",
    );

    const created = await acceptance.create(
      work.workspaceId,
      license.id,
      "artist-1",
      3_600,
    );
    const stored = await sessionRepository.findById(
      work.workspaceId,
      created.id,
    );
    const listed = await acceptance.list(work.workspaceId, license.id);

    expect(created.accessToken).toHaveLength(43);
    expect(stored?.tokenHash).toBe(security.sha256(created.accessToken));
    expect(stored?.tokenHash).not.toBe(created.accessToken);
    expect(JSON.stringify(listed)).not.toContain(created.accessToken);
    expect(listed[0]).not.toHaveProperty("tokenHash");
    await expect(
      acceptance.viewPublic(work.workspaceId, created.id, "wrong-token"),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(
      acceptance.create(work.workspaceId, license.id, "artist-1", 3_600),
    ).rejects.toBeInstanceOf(DomainConflictError);
    await expect(
      acceptance.acceptPublic({
        accessToken: created.accessToken,
        clientIp: "127.0.0.1",
        consent: true,
        sessionId: created.id,
        signerEmail: "other@example.com",
        signerName: "다른 사람",
        userAgent: "vitest",
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainValidationError);

    now = new Date("2026-08-08T00:10:00.000Z");
    const accepted = await acceptance.acceptPublic({
      accessToken: created.accessToken,
      clientIp: "127.0.0.1",
      consent: true,
      sessionId: created.id,
      signerEmail: "BUYER@example.com",
      signerName: "구매자",
      userAgent: "vitest",
      workspaceId: work.workspaceId,
    });
    const acceptedLicense = await licenseService.get(
      work.workspaceId,
      license.id,
    );
    const replayed = await acceptance.acceptPublic({
      accessToken: created.accessToken,
      clientIp: "127.0.0.2",
      consent: true,
      sessionId: created.id,
      signerEmail: "buyer@example.com",
      signerName: "재시도",
      userAgent: "vitest-retry",
      workspaceId: work.workspaceId,
    });

    expect(accepted.session).toMatchObject({
      acceptedAt: now.toISOString(),
      acceptedByEmail: "buyer@example.com",
      acceptedByName: "구매자",
      status: "accepted",
    });
    expect(acceptedLicense).toMatchObject({
      acceptedAt: now.toISOString(),
      acceptedBySubject: `license-acceptance-session:${created.id}`,
      status: "accepted",
    });
    expect(replayed.session).toEqual(accepted.session);
    await expect(
      acceptance.create(work.workspaceId, license.id, "artist-1", 3_600),
    ).rejects.toBeInstanceOf(DomainConflictError);
  });

  it("issues unguessable tokens that do not verify against another session", () => {
    const security = new NodeLicenseAcceptanceSecurity();
    const first = security.issueToken();
    const second = security.issueToken();

    expect(first.token).not.toBe(second.token);
    expect(first.tokenHash).not.toBe(second.tokenHash);
    expect(security.verifyToken(first.token, first.tokenHash)).toBe(true);
    expect(security.verifyToken(first.token, second.tokenHash)).toBe(false);
    expect(security.verifyToken("short", first.tokenHash)).toBe(false);
  });

  it("cancels pending sessions and replaces expired sessions without accepting them", async () => {
    let now = new Date("2026-08-08T00:00:00.000Z");
    let sequence = 0;
    const dependencies = {
      clock: { now: () => now },
      ids: { next: () => `acceptance-terminal-${++sequence}` },
    };
    const licenseRepository = new InMemoryLicenseRepository();
    const workRepository = new InMemoryWorkRepository();
    const sessionRepository =
      new InMemoryLicenseAcceptanceSessionRepository(licenseRepository);
    const workService = new WorkService(workRepository, dependencies);
    const licenseService = new LicenseService(
      licenseRepository,
      workRepository,
      dependencies,
    );
    const acceptance = new LicenseAcceptanceService(
      sessionRepository,
      licenseRepository,
      workRepository,
      new NodeLicenseAcceptanceSecurity(),
      dependencies,
    );
    const work = await workService.create({
      title: "종료 세션 작품",
      workspaceId: "workspace-terminal",
    });
    const issue = async (buyerName: string) => {
      const license = await licenseService.create({
        buyerEmail: "buyer@example.com",
        buyerName,
        createdBySubject: "artist-1",
        terms,
        validFrom: "2026-08-01T00:00:00.000Z",
        validUntil: "2027-08-01T00:00:00.000Z",
        workId: work.id,
        workspaceId: work.workspaceId,
      });
      await licenseService.changeStatus(
        work.workspaceId,
        license.id,
        { status: "issued" },
        "artist-1",
      );
      return license;
    };
    const cancelledLicense = await issue("취소 구매자");
    const cancelledSession = await acceptance.create(
      work.workspaceId,
      cancelledLicense.id,
      "artist-1",
      3_600,
    );
    const cancelled = await acceptance.cancel(
      work.workspaceId,
      cancelledSession.id,
    );
    const repeatedCancel = await acceptance.cancel(
      work.workspaceId,
      cancelledSession.id,
    );

    expect(cancelled.status).toBe("cancelled");
    expect(repeatedCancel).toEqual(cancelled);
    await expect(
      acceptance.acceptPublic({
        accessToken: cancelledSession.accessToken,
        clientIp: "127.0.0.1",
        consent: true,
        sessionId: cancelledSession.id,
        signerEmail: "buyer@example.com",
        signerName: "취소 구매자",
        userAgent: "vitest",
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainForbiddenError);

    const expiredLicense = await issue("만료 구매자");
    const expiredSession = await acceptance.create(
      work.workspaceId,
      expiredLicense.id,
      "artist-1",
      300,
    );
    now = new Date("2026-08-08T00:05:00.000Z");

    await expect(
      acceptance.viewPublic(
        work.workspaceId,
        expiredSession.id,
        expiredSession.accessToken,
      ),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    await expect(
      acceptance.acceptPublic({
        accessToken: expiredSession.accessToken,
        clientIp: "127.0.0.1",
        consent: true,
        sessionId: expiredSession.id,
        signerEmail: "buyer@example.com",
        signerName: "만료 구매자",
        userAgent: "vitest",
        workspaceId: work.workspaceId,
      }),
    ).rejects.toBeInstanceOf(DomainForbiddenError);
    const replacement = await acceptance.create(
      work.workspaceId,
      expiredLicense.id,
      "artist-1",
      300,
    );
    expect(replacement.id).not.toBe(expiredSession.id);
    expect(
      (await acceptance.list(work.workspaceId, expiredLicense.id)).map(
        (session) => session.status,
      ),
    ).toEqual(["pending", "expired"]);
  });
});
