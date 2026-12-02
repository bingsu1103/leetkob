import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  NotificationCursor,
  NotificationRepository,
} from "./notification-repository.port.js";

const pageSize = 25;

function parseCursor(value: unknown): NotificationCursor | undefined {
  if (value === undefined) return undefined;
  const match =
    typeof value === "string" &&
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)\|([0-9a-f-]{36})$/.exec(value);
  if (!match || !match[1] || !match[2])
    throw new ApplicationError("invalid-notification-query");
  return { createdAt: match[1], id: match[2] };
}

export class ReadNotifications {
  constructor(
    private readonly notifications: NotificationRepository,
    private readonly now: () => Date,
    private readonly onReadTick?: () => void,
  ) {}

  list(
    identity: AuthenticatedUser | null,
    cursorInput?: unknown,
    unreadInput?: unknown,
  ) {
    if (!identity) throw new ApplicationError("authentication-required");
    if (
      unreadInput !== undefined &&
      unreadInput !== "true" &&
      unreadInput !== "false"
    ) {
      throw new ApplicationError("invalid-notification-query");
    }
    const cursor = parseCursor(cursorInput);
    if (identity.role !== "student")
      return { items: [], nextCursor: null, unreadCount: 0 };
    this.onReadTick?.();
    const rows = this.notifications.list(
      identity,
      cursor,
      unreadInput === "true",
      pageSize + 1,
    );
    const items = rows.slice(0, pageSize);
    const last = items.at(-1);
    return {
      items,
      nextCursor:
        rows.length > pageSize && last ? `${last.createdAt}|${last.id}` : null,
      unreadCount: this.notifications.unreadCount(identity.id),
    };
  }

  markRead(identity: AuthenticatedUser | null, id: string) {
    if (!identity) throw new ApplicationError("authentication-required");
    if (identity.role !== "student")
      throw new ApplicationError("notification-not-found");
    const notification = this.notifications.markRead(
      identity,
      id,
      this.now().toISOString(),
    );
    if (!notification) throw new ApplicationError("notification-not-found");
    return notification;
  }
}
