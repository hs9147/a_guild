import type { JobEnvelope } from "@artist-guild/contracts";

export type JobHandler<TPayload = unknown> = (
  job: JobEnvelope<TPayload>,
) => Promise<void>;

export class WorkerRuntime {
  private readonly handlers = new Map<string, JobHandler>();

  register<TPayload>(type: string, handler: JobHandler<TPayload>): void {
    if (this.handlers.has(type)) {
      throw new Error(`A handler is already registered for ${type}`);
    }

    this.handlers.set(type, handler as JobHandler);
  }

  async process(job: JobEnvelope): Promise<void> {
    const handler = this.handlers.get(job.type);

    if (!handler) {
      throw new UnsupportedJobError(job.type);
    }

    await handler(job);
  }
}

export class UnsupportedJobError extends Error {
  override readonly name = "UnsupportedJobError";

  constructor(readonly jobType: string) {
    super(`No handler registered for ${jobType}`);
  }
}
