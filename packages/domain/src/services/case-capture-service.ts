import { createHash } from "node:crypto";

import type { CaseCaptureResponse } from "@artist-guild/contracts";

import { DomainNotFoundError } from "../errors.js";
import { createOutboxEvent } from "../events/outbox-event.js";
import {
  CaseCapture,
  normalizeCaseCaptureUrl,
  presentCaseCapture,
} from "../model/case-capture.js";
import type { RightsCaseDependencies } from "../model/rights-case.js";
import type { CaseCaptureRepository } from "../ports/case-capture-repository.js";
import type { CaseRepository } from "../ports/case-repository.js";
import {
  WebCaptureFailure,
  type CaseCaptureObjectStore,
  type WebCaptureProvider,
} from "../ports/web-capture.js";

export interface CaseCaptureProcessor {
  objectStore: CaseCaptureObjectStore;
  provider: WebCaptureProvider;
}

export class CaseCaptureService {
  constructor(
    private readonly cases: CaseRepository,
    private readonly captures: CaseCaptureRepository,
    private readonly dependencies: RightsCaseDependencies,
    private readonly processor?: CaseCaptureProcessor,
  ) {}

  async request(
    workspaceId: string,
    caseId: string,
    requestedBySubject: string,
    sourceUrl?: string,
  ): Promise<CaseCaptureResponse> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);

    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const requestedAt = this.dependencies.clock.now().toISOString();
    const captureId = this.dependencies.ids.next();
    const normalizedUrl = normalizeCaseCaptureUrl(
      sourceUrl ?? rightsCase.subjectUrl,
    );
    const event = createOutboxEvent(
      {
        aggregateId: captureId,
        aggregateType: "case_capture",
        occurredAt: requestedAt,
        payload: { caseId: rightsCase.id },
        type: "case.capture.requested",
        workspaceId,
      },
      this.dependencies,
    );
    const snapshot = await this.captures.createRequested(
      {
        caseId: rightsCase.id,
        id: captureId,
        requestedAt,
        requestedBySubject,
        sourceUrl: normalizedUrl,
        workspaceId,
      },
      [event],
    );
    return presentCaseCapture(snapshot);
  }

  async list(
    workspaceId: string,
    caseId: string,
  ): Promise<CaseCaptureResponse[]> {
    const rightsCase = await this.cases.findById(workspaceId, caseId);

    if (!rightsCase) {
      throw new DomainNotFoundError("사건을 찾을 수 없습니다.");
    }

    const captures = await this.captures.findAllByCase(
      workspaceId,
      caseId,
    );
    return captures.map(presentCaseCapture);
  }

  async execute(
    workspaceId: string,
    captureId: string,
  ): Promise<CaseCaptureResponse> {
    const snapshot = await this.captures.findById(
      workspaceId,
      captureId,
    );

    if (!snapshot) {
      throw new DomainNotFoundError("캡처 요청을 찾을 수 없습니다.");
    }

    if (snapshot.status !== "requested") {
      return presentCaseCapture(snapshot);
    }

    if (!this.processor) {
      throw new Error("사건 URL 캡처 처리기가 구성되지 않았습니다.");
    }

    try {
      const result = await this.processor.provider.capture(
        snapshot.sourceUrl,
      );
      const sha256 = createHash("sha256")
        .update(result.bytes)
        .digest("hex");
      const objectKey = await this.processor.objectStore.store({
        bytes: result.bytes,
        captureId: snapshot.id,
        caseId: snapshot.caseId,
        contentType: result.contentType,
        sha256,
        workspaceId: snapshot.workspaceId,
      });
      const capture = CaseCapture.restore(snapshot);
      const capturedAt = this.dependencies.clock.now().toISOString();
      capture.complete({
        capturedAt,
        contentType: result.contentType,
        finalUrl: result.finalUrl,
        httpStatus: result.httpStatus,
        objectKey,
        sha256,
        sizeBytes: result.bytes.byteLength,
      });
      const completed = capture.snapshot();
      const event = createOutboxEvent(
        {
          aggregateId: completed.id,
          aggregateType: "case_capture",
          occurredAt: capturedAt,
          payload: {
            caseId: completed.caseId,
            contentType: completed.contentType,
            sha256: completed.sha256,
            sizeBytes: completed.sizeBytes,
          },
          type: "case.capture.completed",
          workspaceId,
        },
        this.dependencies,
      );
      await this.captures.save(capture, [event]);
      return presentCaseCapture(completed);
    } catch (error) {
      if (!(error instanceof WebCaptureFailure)) {
        throw error;
      }

      const capture = CaseCapture.restore(snapshot);
      const failedAt = this.dependencies.clock.now().toISOString();
      capture.fail(error.code, error.message, failedAt);
      const failed = capture.snapshot();
      const event = createOutboxEvent(
        {
          aggregateId: failed.id,
          aggregateType: "case_capture",
          occurredAt: failedAt,
          payload: {
            caseId: failed.caseId,
            errorCode: failed.errorCode,
          },
          type: "case.capture.failed",
          workspaceId,
        },
        this.dependencies,
      );
      await this.captures.save(capture, [event]);
      return presentCaseCapture(failed);
    }
  }
}
