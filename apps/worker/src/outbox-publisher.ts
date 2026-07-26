import type {
  OutboxEvent,
  OutboxPublisher,
} from "@artist-guild/domain";

export class JsonLineOutboxPublisher implements OutboxPublisher {
  async publish(event: OutboxEvent): Promise<void> {
    process.stdout.write(
      `${JSON.stringify({
        event: "outbox_event_published",
        message: event,
      })}\n`,
    );
  }
}
