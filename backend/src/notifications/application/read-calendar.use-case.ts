import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type { NotificationRepository } from "./notification-repository.port.js";

const maxRangeMs = 366 * 24 * 60 * 60 * 1000;

function parseDate(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d))?$/.test(
      value,
    )
  )
    throw new ApplicationError("invalid-notification-query");
  const parsed = new Date(value);
  const day = value.slice(0, 10);
  const utcDay = new Date(`${day}T00:00:00.000Z`);
  if (
    !Number.isFinite(parsed.getTime()) ||
    !Number.isFinite(utcDay.getTime()) ||
    utcDay.toISOString().slice(0, 10) !== day
  ) {
    throw new ApplicationError("invalid-notification-query");
  }
  return parsed;
}

export class ReadCalendar {
  constructor(private readonly notifications: NotificationRepository) {}

  execute(
    identity: AuthenticatedUser | null,
    fromInput: unknown,
    toInput: unknown,
    classId?: unknown,
  ) {
    if (!identity) throw new ApplicationError("authentication-required");
    const from = parseDate(fromInput);
    const to = parseDate(toInput);
    const duration = to.getTime() - from.getTime();
    if (
      duration <= 0 ||
      duration > maxRangeMs ||
      (classId !== undefined &&
        (typeof classId !== "string" || !classId || classId.length > 256))
    ) {
      throw new ApplicationError("invalid-notification-query");
    }
    return {
      items: this.notifications.calendar(identity, {
        from: from.toISOString(),
        to: to.toISOString(),
        ...(classId === undefined ? {} : { classId }),
      }),
    };
  }
}
