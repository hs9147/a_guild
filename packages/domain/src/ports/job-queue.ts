import type { JobEnvelope } from "@artist-guild/contracts";

export interface JobQueue {
  publish(job: JobEnvelope): Promise<void>;
}
