import { describe, expect, it } from "vitest";

import {
  accessProblems,
  archiveName,
  claimedTotal,
  forbiddenPaths,
  secretFindings,
} from "../scripts/submission-package.mjs";

// Built at runtime so this file never trips the scan it tests.
const privateKey = ["-----BEGIN", "RSA PRIVATE KEY-----"].join(" ");
const providerKey = "sk-" + "a1B2c3D4e5F6g7H8i9J0k1L2";

describe("submission package checks", () => {
  it("names the archive after the three student IDs and the claimed total", () => {
    expect(archiveName("87.5")).toBe("23120205-23120207-23120231_87.5.zip");
    expect(archiveName("100")).toBe("23120205-23120207-23120231_100.zip");
    for (const total of ["", "87,5", "101", "-1", "87.555", "Pending"])
      expect(() => archiveName(total), total).toThrow();
  });

  it("reads the total from the self-assessment and treats pending as missing", () => {
    expect(
      claimedTotal(
        "| Criterion | Claim |\n| --- | --: |\n| Total | 87.5 / 100 | Evidence |",
      ),
    ).toBe("87.5");
    expect(claimedTotal("| **Total** | **92 / 100** | |")).toBe("92");
    // The report has an owner column between the label and the claim.
    expect(
      claimedTotal(
        "| C6 | All | 10 / 10 | |\n| Total |  | 87.5 / 100 | Sum | |",
      ),
    ).toBe("87.5");
    expect(claimedTotal("| Total |  | Pending / 100 | Sum |")).toBeNull();
    expect(claimedTotal("| Total | Pending / 100 | Finalize |")).toBeNull();
    expect(claimedTotal("No table")).toBeNull();
  });

  it("refuses tracked secrets and the access file", () => {
    expect(
      forbiddenPaths([
        "README.md",
        ".env.example",
        ".env",
        "backend/.env.production",
        "marking.env",
        "ACCESS.md",
        "deploy/server.pem",
        "keys/id_rsa",
      ]),
    ).toEqual([
      ".env",
      "backend/.env.production",
      "marking.env",
      "ACCESS.md",
      "deploy/server.pem",
      "keys/id_rsa",
    ]);
  });

  it("finds key material and configured secrets but not documentation", () => {
    expect(secretFindings(`${privateKey}\nMIIE`)).toEqual(["private key"]);
    expect(secretFindings(`OPENAI_API_KEY=${providerKey}`)).toEqual([
      "provider API key",
    ]);
    expect(
      secretFindings("ACCESS_CODE_SECRET=4f9a1c0e8b7d6a5f4e3d2c1b0a9f8e7d6c5"),
    ).toEqual(["configured secret"]);
    expect(
      secretFindings(
        [
          "Set a private ACCESS_CODE_SECRET for the API.",
          "ACCESS_CODE_SECRET=... node scripts/access-code.mjs ta:demo-ta",
          "const secret = process.env.ACCESS_CODE_SECRET;",
        ].join("\n"),
      ),
    ).toEqual([]);
  });

  it("requires a complete access file", () => {
    expect(accessProblems("")).toEqual(["ACCESS.md is empty"]);
    expect(accessProblems("Admin: TODO\nViewer: <code>")).toEqual([
      "ACCESS.md still contains TODO",
      "ACCESS.md still contains a <placeholder>",
    ]);
    expect(
      accessProblems(
        "Admin: marker-admin / pw\nViewer code: viewer:marker.abc",
      ),
    ).toEqual([]);
  });
});
