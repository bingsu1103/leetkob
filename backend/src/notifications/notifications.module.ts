import { Module, type DynamicModule } from "@nestjs/common";

import type { NotificationRepository } from "./application/notification-repository.port.js";
import { ReadCalendar } from "./application/read-calendar.use-case.js";
import { ReadNotifications } from "./application/read-notifications.use-case.js";
import { CalendarController } from "./presentation/calendar.controller.js";
import { NotificationsController } from "./presentation/notifications.controller.js";

@Module({ controllers: [NotificationsController, CalendarController] })
export class NotificationsModule {
  static register(
    repository: NotificationRepository,
    now: () => Date,
    onReadTick?: () => void,
  ): DynamicModule {
    return {
      module: NotificationsModule,
      providers: [
        {
          provide: ReadNotifications,
          useValue: new ReadNotifications(repository, now, onReadTick),
        },
        { provide: ReadCalendar, useValue: new ReadCalendar(repository) },
      ],
    };
  }
}
