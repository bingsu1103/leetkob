import type {
  LabRepository,
  SubmissionRepository,
} from "./application/ports.js";

export interface AppOptions {
  store: LabRepository;
  now?: () => Date;
  logger?: boolean;
  queue?: SubmissionRepository;
  staticRoot?: string;
}
