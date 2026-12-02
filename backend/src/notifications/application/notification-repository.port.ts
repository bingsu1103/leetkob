import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  CalendarMilestone,
  CalendarRange,
  Notification,
} from "../domain/notification.model.js";

export interface NotificationCursor {
  createdAt: string;
  id: string;
}

export interface NotificationRepository {
  deliver(
    now: string,
    reminderThrough: string,
  ): { events: number; reminders: number };
  calendar(
    identity: AuthenticatedUser,
    range: CalendarRange,
  ): CalendarMilestone[];
  list(
    identity: AuthenticatedUser,
    cursor: NotificationCursor | undefined,
    unread: boolean,
    limit: number,
  ): Notification[];
  unreadCount(recipientId: string): number;
  markRead(
    identity: AuthenticatedUser,
    id: string,
    now: string,
  ): Notification | undefined;
}
