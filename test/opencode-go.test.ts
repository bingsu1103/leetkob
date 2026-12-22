import { describe, expect, it } from "vitest";
import type { ModelCallAudit } from "../backend/src/constraints/application/model-call-audit.port.js";
import { createConfiguredModel } from "../backend/src/constraints/infrastructure/openai-constraint-model.adapter.js";

const env = {
  MODEL_PROVIDER: "opencode-go",
  MODEL_NAME: "glm-5.3-flash",
  OPENCODE_API_KEY: "go-fixture",
  MODEL_API_KEY: "other-fixture",
  MODEL_9ROUTER_ENDPOINT: "https://example.invalid/v1/chat/completions",
  MODEL_SPENDING_CAP_USD_PER_LAB: "0.50",
  MODEL_MONTHLY_SPENDING_CAP_USD: "5",
};
const constraint = { id: "linear", text: "Use a loop.", deduction: 2 };
const context = {
  labId: "lab",
  submissionId: "example",
  statement: "Count items.",
};
describe("OpenCode Go", () => {
  it("keeps the off switch and never reuses another provider's key", () => {
    const options = { databasePath: ":memory:" };
    expect(
      createConfiguredModel({ ...options, env: { ...env, MODEL_OFF: "1" } }),
    ).toBeUndefined();
    expect(() =>
      createConfiguredModel({
        ...options,
        env: { ...env, OPENCODE_API_KEY: " " },
      }),
    ).toThrow(/API key/);
    expect(() =>
      createConfiguredModel({
        ...options,
        env: { ...env, MODEL_NAME: "other" },
      }),
    ).toThrow(/pricing/);
  });
  it("bounds and audits a direct call, keeping session IDs opaque and scoped to the submission", async () => {
    const calls: ModelCallAudit[] = [];
    const sessions: (string | null)[] = [];
    const model = createConfiguredModel({
      env,
      databasePath: ":memory:",
      audit: (r) => calls.push(r),
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        sessions.push(headers.get("x-opencode-session"));
        expect(url).toBe(
          "https://opencode.ai/inference/go/openai/v1/chat/completions",
        );
        expect(headers.get("authorization")).toBe("Bearer go-fixture");
        expect(headers.get("user-agent")).toMatch(/^LeeTKOB\//);
        expect(init?.redirect).toBe("error");
        if (typeof init?.body !== "string") throw new Error("Expected JSON");
        expect(JSON.parse(init.body)).toMatchObject({
          model: env.MODEL_NAME,
          max_tokens: 2048,
          response_format: { type: "json_schema" },
          messages: [{ role: "system" }, { role: "user" }],
        });
        return Promise.resolve(
          Response.json(
            {
              model: env.MODEL_NAME,
              choices: [
                {
                  finish_reason: "stop",
                  message: {
                    content: '{"verdict":"violation","evidenceLines":[1]}',
                  },
                },
              ],
              usage: {
                cost: 0,
                opencode: { allowance: 0.0000256 },
                prompt_tokens: 120,
                prompt_tokens_details: { cached_tokens: 20 },
                completion_tokens: 20,
              },
            },
            {
              headers:
                sessions.length === 3 ? {} : { "x-opencode-log-id": "req_go" },
            },
          ),
        );
      },
    });
    try {
      for (const submissionId of ["example", "example", "another"]) {
        const result = await model?.check("return 0;", constraint, {
          ...context,
          submissionId,
        });
        expect(result?.verdict).toBe(
          submissionId === "another" ? "unsure" : "violation",
        );
      }
      expect(sessions[0]).toMatch(/^ses_[a-f0-9]{64}$/);
      expect(sessions[1]).toBe(sessions[0]);
      expect(sessions[2]).not.toBe(sessions[0]);
      expect(calls[0]).toMatchObject({
        providerRequestId: "req_go",
        costUsd: 0.000026,
        balanceChargeUsd: 0,
        allowanceUsd: 0.0000256,
        status: "ok",
      });
      expect(calls[2]).toMatchObject({
        providerRequestId: null,
        status: "invalid-response",
      });
    } finally {
      model?.close();
    }
  });

  it("reserves peak DeepSeek rates and settles reported Go usage separately from balance", async () => {
    const modelName = "deepseek-v4.1-flash";
    const calls: ModelCallAudit[] = [];
    let requests = 0;
    const model = createConfiguredModel({
      env: {
        ...env,
        MODEL_NAME: modelName,
        MODEL_SPENDING_CAP_USD_PER_LAB: "0.0565",
      },
      databasePath: ":memory:",
      audit: (r) => calls.push(r),
      fetch: (_, init) => {
        requests++;
        if (typeof init?.body !== "string") throw new Error("Expected JSON");
        expect(init.body).toContain("empty evidenceLines");
        expect(JSON.parse(init.body)).toMatchObject({
          model: modelName,
          messages: [
            {
              role: "system",
            },
            { role: "user" },
          ],
        });
        return Promise.resolve(
          Response.json(
            {
              model: modelName,
              choices: [
                {
                  finish_reason: "stop",
                  message: { content: '{"verdict":"pass","evidenceLines":[]}' },
                },
              ],
              usage: {
                prompt_tokens: 120,
                completion_tokens: 20,
                prompt_tokens_details: { cached_tokens: 20 },
                cost: 0,
                opencode: { list_cost: 0.00002706, allowance: 0.00005412 },
              },
            },
            { headers: { "x-opencode-log-id": "req_deepseek" } },
          ),
        );
      },
    });
    try {
      expect(
        (await model?.check("return 0;", constraint, context))?.verdict,
      ).toBe("pass");
      expect(calls[0]).toMatchObject({
        status: "ok",
        model: modelName,
        providerRequestId: "req_deepseek",
        costUsd: 0.000055,
        balanceChargeUsd: 0,
        allowanceUsd: 0.00005412,
      });
      expect(
        (await model?.check("return 0;", constraint, context))?.reason,
      ).toBe("model-budget-exhausted");
      expect(requests).toBe(1);
    } finally {
      model?.close();
    }
  });
});
