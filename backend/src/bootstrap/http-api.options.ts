import type { LabRepository } from "../application/labs/lab-repository.port.js";
import type { SubmissionRepository } from "../application/submissions/submission-repository.port.js";

export interface HttpApiOptions {
  store: LabRepository;
  now?: () => Date;
  logger?: boolean;
  queue?: SubmissionRepository;
  staticRoot?: string;
}
