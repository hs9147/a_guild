import { randomUUID } from "node:crypto";

import type { Clock, IdGenerator } from "@artist-guild/domain";

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}

export class RandomIdGenerator implements IdGenerator {
  next(): string {
    return randomUUID();
  }
}
