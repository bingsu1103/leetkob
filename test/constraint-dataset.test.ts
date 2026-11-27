import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelCallAudit } from "../backend/src/constraints/application/model-call-audit.port.js";
import {
  isDatasetSubmission,
  readConstraintDataset,
  runConstraintDatasetCommand,
} from "../backend/src/constraints/presentation/constraint-dataset.command.js";

const statement = "# Sum two integers\n\nPrint their sum.\n";
const source = "int main() { return 0; }\n";
const constraints = [
  { id: "C1", text: "Use a single addition expression.", deduction: 1 },
];

describe("constraint dataset command", () => {
  let directory: string;
  let dataset: string;
  let report: string;
  let log: string;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "leetkob-constraints-test-"));
    dataset = join(directory, "dataset");
    report = join(directory, "predictions.jsonl");
    log = join(directory, "calls.jsonl");
    const problem = join(dataset, "problems", "sum");
    const solutions = join(dataset, "solutions", "sum");
    await Promise.all([
      mkdir(problem, { recursive: true }),
      mkdir(solutions, { recursive: true }),
    ]);
    await Promise.all([
      writeFile(join(problem, "statement.md"), statement),
      writeFile(join(problem, "constraints.json"), JSON.stringify(constraints)),
      writeFile(join(solutions, "s01.cpp"), source),
      writeFile(join(dataset, "labels.jsonl"), "intentionally not JSONL\n"),
    ]);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("passes statement and submission context to the checker without reading labels", async () => {
    const checker = vi.fn(() =>
      Promise.resolve([
        {
          constraint: "C1",
          method: "model-off",
          verdict: "unsure",
          evidence: [],
        } as const,
      ]),
    );

    await runConstraintDatasetCommand([dataset, report, log], checker);

    expect(checker).toHaveBeenCalledExactlyOnceWith(source, constraints, {
      statement,
      labId: "sum",
      submissionId: "sum/s01",
    });
    expect(await readFile(report, "utf8")).toBe(
      '{"solution":"sum/s01","constraint":"C1","verdict":"unsure","evidence":[]}\n',
    );
    expect(await readFile(log, "utf8")).toBe(
      '{"solution":"sum/s01","constraint":"C1","method":"model-off","modelCalled":false}\n',
    );
  });

  it("does not invoke the checker for a problem with duplicate constraint IDs", async () => {
    const checker = vi.fn(() => Promise.resolve([]));
    await writeFile(
      join(dataset, "problems", "sum", "constraints.json"),
      JSON.stringify([constraints[0], constraints[0]]),
    );

    await expect(
      runConstraintDatasetCommand([dataset, report], checker),
    ).rejects.toThrow("Duplicate constraint ID");
    expect(checker).not.toHaveBeenCalled();
  });

  it("preserves labels when an existing report path is a hard link to them", async () => {
    const labels = join(dataset, "labels.jsonl");
    const original = await readFile(labels, "utf8");
    await link(labels, report);
    const checker = vi.fn(() =>
      Promise.resolve([
        {
          constraint: "C1",
          method: "model-off",
          verdict: "unsure",
          evidence: [],
        } as const,
      ]),
    );

    await runConstraintDatasetCommand([dataset, report], checker);

    expect(await readFile(labels, "utf8")).toBe(original);
    expect(await readFile(report, "utf8")).toContain('"solution":"sum/s01"');
  });

  it("replaces a report symlink without writing to its target", async () => {
    const existing = join(directory, "keep.txt");
    await writeFile(existing, "keep this file");
    await symlink(existing, report);

    await runConstraintDatasetCommand([dataset, report], () =>
      Promise.resolve([]),
    );

    expect(await readFile(existing, "utf8")).toBe("keep this file");
    expect(await readFile(report, "utf8")).toBe("\n");
  });

  it("keeps outputs outside the dataset even when the input uses an internal alias", async () => {
    const input = join(dataset, "shared-constraints.json");
    const original = JSON.stringify(constraints);
    const path = join(dataset, "problems", "sum", "constraints.json");
    await writeFile(input, original);
    await rm(path);
    await symlink(input, path);
    const checker = vi.fn(() => Promise.resolve([]));

    await expect(
      runConstraintDatasetCommand([dataset, input], checker),
    ).rejects.toThrow("Report paths must be outside the dataset directory.");
    expect(checker).not.toHaveBeenCalled();
    expect(await readFile(input, "utf8")).toBe(original);
  });

  it.each([false, true])(
    "keeps audit metadata independent of prompt recording (%s)",
    async (recordPrompts) => {
      const checker = vi.fn(() =>
        Promise.resolve([
          {
            constraint: "C1",
            method: "model",
            verdict: "unsure",
            evidence: [],
          } as const,
        ]),
      );
      const audit: ModelCallAudit = {
        labId: "sum",
        submissionId: "sum/s01",
        constraint: "C1",
        prompt: {
          instructions: "synthetic instructions",
          input: "sanitized input",
        },
        providerRequestId: "req_synthetic",
        model: "fake",
        inputTokens: null,
        outputTokens: null,
        latencyMs: 25,
        costUsd: null,
        modelCalled: true,
        status: "timeout",
      };
      const takeModelAudit = vi.fn(() => audit);

      await runConstraintDatasetCommand([dataset, report, log], checker, {
        takeModelAudit,
        recordPrompts,
      });

      expect(takeModelAudit).toHaveBeenCalledExactlyOnceWith("sum/s01", "C1");
      const record: unknown = JSON.parse(await readFile(log, "utf8"));
      expect(record).toEqual({
        solution: "sum/s01",
        constraint: "C1",
        method: "model",
        providerRequestId: "req_synthetic",
        model: "fake",
        inputTokens: null,
        outputTokens: null,
        latencyMs: 25,
        costUsd: null,
        modelCalled: true,
        status: "timeout",
        ...(recordPrompts && { prompt: audit.prompt }),
      });
    },
  );

  it("validates the same read-only dataset shape received by the offline image", async () => {
    const [submission] = await readConstraintDataset(dataset);

    expect(isDatasetSubmission(submission)).toBe(true);
    expect(isDatasetSubmission({ ...submission, constraints: [null] })).toBe(
      false,
    );
    expect(isDatasetSubmission({ ...submission, source: 7 })).toBe(false);
  });
});
