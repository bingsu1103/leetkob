import { Controller, Get, Header, Inject } from "@nestjs/common";

@Controller()
export class HealthController {
  constructor(@Inject("RELEASE_REVISION") private readonly revision: string) {}

  @Get("version")
  @Header("Cache-Control", "no-store")
  version() {
    return {
      commit: /^[a-f0-9]{40}$/.test(this.revision) ? this.revision : null,
    };
  }

  @Get("health")
  check() {
    return { status: "ok" };
  }
}
