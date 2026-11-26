import { describe, expect, it } from "vitest";

import { parseDevelopmentBearerToken } from "../backend/src/shared/presentation/http/development-bearer-token.parser.js";

describe("parseDevelopmentBearerToken", () => {
  it.each([
    undefined,
    "",
    "Basic value",
    "Bearer ",
    "Bearer unknown:user",
    "Bearer ta:",
  ])("rejects malformed authorization %s", (authorization) => {
    expect(parseDevelopmentBearerToken(authorization)).toBeNull();
  });

  it("accepts a supported role and non-empty identifier", () => {
    expect(parseDevelopmentBearerToken("Bearer admin:admin-1")).toEqual({
      id: "admin-1",
      role: "admin",
    });
  });
});
