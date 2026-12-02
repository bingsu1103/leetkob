import { ApplicationError } from "../../shared/application/application.error.js";
import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import { isValidSource } from "../../submissions/domain/submission.policy.js";
import type { JudgeResult } from "../domain/judge.model.js";
import { summarizeJudgeTests } from "../domain/judge-result.policy.js";
import type {
  ClaimedPreflight,
  PreflightDraftReader,
  PreflightQueue,
  PreflightReport,
  PreflightRequest,
  PreflightVerdicts,
} from "./preflight-queue.port.js";
import type { JudgeSubmission } from "./submission-judge.port.js";

const LEASE_MS = 60_000;
const RETRY_DELAY_MS = 5_000;
const MAX_INCORRECT_SAMPLES = 4;
const MAX_SAMPLE_LABEL_BYTES = 80;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseRequest(body: unknown): PreflightRequest {
  if (!isRecord(body) || Object.keys(body).length !== 3) {
    throw new ApplicationError("invalid-preflight");
  }
  const { draftVersion, referenceSource, incorrectSamples } = body;
  if (
    typeof draftVersion !== "number" ||
    !Number.isSafeInteger(draftVersion) ||
    draftVersion < 1 ||
    typeof referenceSource !== "string" ||
    !isValidSource(referenceSource) ||
    !Array.isArray(incorrectSamples) ||
    incorrectSamples.length > MAX_INCORRECT_SAMPLES
  ) {
    throw new ApplicationError("invalid-preflight");
  }
  const labels = new Set<string>();
  const samples = (incorrectSamples as unknown[]).map((sample) => {
    if (!isRecord(sample) || Object.keys(sample).length !== 2) {
      throw new ApplicationError("invalid-preflight");
    }
    const { label, source } = sample;
    if (
      typeof label !== "string" ||
      label.trim() === "" ||
      new TextEncoder().encode(label).length > MAX_SAMPLE_LABEL_BYTES ||
      typeof source !== "string" ||
      !isValidSource(source) ||
      labels.has(label.trim())
    ) {
      throw new ApplicationError("invalid-preflight");
    }
    labels.add(label.trim());
    return { label, source };
  });
  return { draftVersion, referenceSource, incorrectSamples: samples };
}

export class LabPreflightService {
  constructor(
    private readonly readDraft: PreflightDraftReader,
    private readonly queue: PreflightQueue,
    private readonly now: () => number = Date.now,
  ) {}

  submit(
    user: AuthenticatedUser | null,
    draftId: string,
    key: unknown,
    body: unknown,
  ) {
    const { author, draft } = this.requireDraft(user, draftId);
    if (typeof key !== "string" || !/^[a-zA-Z0-9._-]{1,128}$/.test(key)) {
      throw new ApplicationError("invalid-preflight");
    }
    const request = parseRequest(body);
    let receipt = this.queue.findRequest(draftId, author.id, key, request);
    if (receipt === undefined) {
      if (draft.classArchived) throw new ApplicationError("class-archived");
      if (draft.version !== request.draftVersion)
        throw new ApplicationError("draft-version-conflict");
      if (draft.tests.length === 0)
        throw new ApplicationError("invalid-preflight");
      receipt = this.queue.enqueue(
        draftId,
        author.id,
        key,
        request,
        draft.tests,
      );
    }
    if (!receipt.matches) throw new ApplicationError("idempotency-conflict");
    return { id: receipt.id, status: "queued" as const };
  }

  read(user: AuthenticatedUser | null, draftId: string, id: string) {
    const { draft } = this.requireDraft(user, draftId);
    const run = this.queue.read(draftId, id, this.now());
    if (run === undefined) throw new ApplicationError("preflight-not-found");

    return {
      status: run.status,
      draftVersion: run.draftVersion,
      stale: draft.version !== run.draftVersion,
      referenceVerdicts: run.report?.referenceVerdicts ?? null,
      samples: run.report?.samples ?? [],
      warnings: run.report?.warnings ?? [],
    };
  }

  private requireDraft(user: AuthenticatedUser | null, draftId: string) {
    if (user === null) throw new ApplicationError("authentication-required");
    const draft =
      user.role === "ta" ? this.readDraft(user, draftId) : undefined;
    if (draft === undefined) throw new ApplicationError("preflight-not-found");
    return { author: user, draft };
  }
}

function privateVerdicts(
  result: JudgeResult,
  caseCount: number,
): PreflightVerdicts {
  const complete =
    result.verdict === "CE"
      ? result.tests.length === 0
      : result.tests.length === caseCount &&
        summarizeJudgeTests(result.tests).verdict === result.verdict;
  if (!complete)
    throw new Error("Preflight judge returned incomplete results.");

  return {
    verdict: result.verdict,
    tests: result.tests.map(({ verdict }, index) => ({
      test: index + 1,
      verdict,
    })),
  };
}

async function evaluatePreflight(
  claim: ClaimedPreflight,
  judge: JudgeSubmission,
  requireLease: () => void,
): Promise<PreflightReport> {
  const { referenceSource, incorrectSamples } = claim.request;
  const evaluate = async (source: string) => {
    requireLease();
    const result = await judge(source, claim.tests);
    requireLease();
    return privateVerdicts(result, claim.tests.length);
  };
  const referenceVerdicts = await evaluate(referenceSource);
  const samples: PreflightReport["samples"][number][] = [];
  for (const { label, source } of incorrectSamples) {
    samples.push({ label, ...(await evaluate(source)) });
  }
  const warnings = samples
    .filter(({ verdict }) => verdict === "AC")
    .map(({ label }) => ({ code: "incorrect-sample-passed" as const, label }));
  return { referenceVerdicts, samples, warnings };
}

export async function judgeNextPreflight(
  queue: PreflightQueue,
  judge: JudgeSubmission,
  now: () => number = Date.now,
): Promise<boolean> {
  const claim = queue.claim(now(), LEASE_MS);
  if (claim === undefined) return false;

  let leaseLost = false;
  const renewal = setInterval(() => {
    try {
      leaseLost = !queue.renew(claim, now(), LEASE_MS);
    } catch {
      leaseLost = true;
    }
    if (leaseLost) clearInterval(renewal);
  }, LEASE_MS / 3);
  const requireLease = () => {
    if (leaseLost) throw new Error("Preflight lease lost.");
  };

  let report: PreflightReport;
  try {
    report = await evaluatePreflight(claim, judge, requireLease);
  } catch {
    if (!leaseLost) queue.retry(claim, now(), RETRY_DELAY_MS);
    return true;
  } finally {
    clearInterval(renewal);
  }
  queue.complete(claim, report, now());
  return true;
}
