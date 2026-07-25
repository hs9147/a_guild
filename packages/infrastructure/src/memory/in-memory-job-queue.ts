import type { JobEnvelope } from "@artist-guild/contracts";
import type { JobQueue } from "@artist-guild/domain";

export class InMemoryJobQueue implements JobQueue {
  private readonly jobs: JobEnvelope[] = [];

  async publish(job: JobEnvelope): Promise<void> {
    this.jobs.push(structuredClone(job));
  }

  drain(): JobEnvelope[] {
    return this.jobs.splice(0).map((job) => structuredClone(job));
  }
}
