import type { LabRepository } from "../labs/application/lab-repository.port.js";
import type { SubmissionRepository } from "../submissions/application/submission-repository.port.js";

export interface HttpApiOptions {
  store: LabRepository;
  now?: () => Date;
  logger?: boolean;
  queue?: SubmissionRepository;
  staticRoot?: string;
}
