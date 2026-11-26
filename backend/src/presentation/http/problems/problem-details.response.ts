export const PROBLEM_BASE = "https://leetkob.example/problems";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
}

export function createProblemDetails(
  slug: string,
  title: string,
  status: number,
  detail: string,
  instance: string,
): ProblemDetails {
  return {
    type: `${PROBLEM_BASE}/${slug}`,
    title,
    status,
    detail,
    instance,
  };
}
export function requestPath(url: string): string {
  return url.split("?", 1)[0] ?? url;
}
