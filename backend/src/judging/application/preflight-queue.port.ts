import type { AuthenticatedUser } from "../../shared/domain/user.model.js";
import type {
  JudgeCase,
  JudgeResult,
  TestVerdict,
} from "../domain/judge.model.js";

export interface PreflightDraftSnapshot {
  version: number;
  classArchived?: boolean;
  tests: readonly JudgeCase[];
}

export type PreflightDraftReader = (
  user: AuthenticatedUser,
  draftId: string,
) => PreflightDraftSnapshot | undefined;

export interface PreflightRequest {
  draftVersion: number;
  referenceSource: string;
  incorrectSamples: readonly { label: string; source: string }[];
}

export interface PreflightVerdicts {
  verdict: JudgeResult["verdict"];
  tests: readonly { test: number; verdict: TestVerdict }[];
}

export interface PreflightReport {
  referenceVerdicts: PreflightVerdicts;
  samples: readonly (PreflightVerdicts & { label: string })[];
  warnings: readonly { code: "incorrect-sample-passed"; label: string }[];
}

export interface PreflightRun {
  draftVersion: number;
  status: "queued" | "running" | "retrying" | "completed";
  report?: PreflightReport;
}

export interface PreflightReceipt {
  id: string;
  matches: boolean;
}

export interface ClaimedPreflight {
  id: string;
  token: string;
  request: PreflightRequest;
  tests: readonly JudgeCase[];
}

export interface PreflightQueue {
  findRequest(
    draftId: string,
    authorId: string,
    key: string,
    request: PreflightRequest,
  ): PreflightReceipt | undefined;
  enqueue(
    draftId: string,
    authorId: string,
    key: string,
    request: PreflightRequest,
    tests: readonly JudgeCase[],
  ): PreflightReceipt;
  read(draftId: string, id: string, now: number): PreflightRun | undefined;
  claim(now: number, leaseMs: number): ClaimedPreflight | undefined;
  renew(claim: ClaimedPreflight, now: number, leaseMs: number): boolean;
  complete(
    claim: ClaimedPreflight,
    report: PreflightReport,
    now: number,
  ): boolean;
  retry(claim: ClaimedPreflight, now: number, delayMs: number): boolean;
}
