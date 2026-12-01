import { Module, type DynamicModule } from "@nestjs/common";

import { AccountManagementService } from "./application/account-management.service.js";
import type {
  IdentityCrypto,
  IdentityRepository,
} from "./application/identity.port.js";
import { SessionService } from "./application/session.service.js";
import { AccountsController } from "./presentation/accounts.controller.js";
import {
  SECURE_SESSIONS,
  SessionController,
} from "./presentation/session.controller.js";

@Module({ controllers: [SessionController, AccountsController] })
export class IdentityModule {
  static register(
    repository: IdentityRepository,
    crypto: IdentityCrypto,
    sessions: SessionService,
    now: () => Date,
    secure: boolean,
  ): DynamicModule {
    return {
      module: IdentityModule,
      providers: [
        { provide: SessionService, useValue: sessions },
        {
          provide: AccountManagementService,
          useValue: new AccountManagementService(repository, crypto, now),
        },
        { provide: SECURE_SESSIONS, useValue: secure },
      ],
    };
  }
}
