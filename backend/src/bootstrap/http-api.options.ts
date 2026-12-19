import type { LabRepository } from "../labs/application/lab-repository.port.js";
import type { ReviewRepository } from "../reviews/application/review-repository.port.js";
import type { SubmissionRepository } from "../submissions/application/submission-repository.port.js";
import type { SubmissionHistoryRepository } from "../submissions/application/read-submission-history.use-case.js";

export interface HttpApiOptions {
  store: LabRepository;
  now?: () => Date;
  logger?: boolean;
  revision?: string;
  queue?: SubmissionRepository;
  reviews?: ReviewRepository;
  staticRoot?: string;
  accessCodeSecret?: string;
  identityDatabasePath?: string;
  identitySecureCookies?: boolean;
  classDatabasePath?: string;
  submissionHistory?: SubmissionHistoryRepository;
  operationsReportDirectory?: string;
  labBudgetCapUsd?: number;
  // Omit to leave the SLO alert unevaluated, as in contract tests.
  sloIntervalMs?: number;
  writeLog?: (line: string) => void;
}
