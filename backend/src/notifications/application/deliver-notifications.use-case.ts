import type { NotificationRepository } from "./notification-repository.port.js";

const reminderWindowMs = 24 * 60 * 60 * 1000;

export class DeliverNotifications {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly now: () => Date,
  ) {}

  execute() {
    const now = this.now();
    return this.notifications.deliver(
      now.toISOString(),
      new Date(now.getTime() + reminderWindowMs).toISOString(),
    );
  }
}
