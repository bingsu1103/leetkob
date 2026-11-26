export type Verdict = "AC" | "WA" | "TLE" | "MLE" | "RE";

export type Submission =
  | { id: string; status: "queued" | "running" }
  | {
      id: string;
      status: "judged";
      result: { verdict: Verdict | "CE"; tests: { verdict: Verdict }[] };
    };

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    if (
      response.headers.get("content-type")?.includes("application/problem+json")
    ) {
      const problem = (await response.json()) as { detail: string };
      throw new Error(problem.detail);
    }
    throw new Error("Không kết nối được với API chấm bài.");
  }
  return (await response.json()) as T;
}

export async function submitCode(
  lab: string,
  token: string,
  source: string,
  key: string,
) {
  const response = await fetch(`/labs/${encodeURIComponent(lab)}/submissions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
    },
    body: JSON.stringify({ source }),
    signal: AbortSignal.timeout(10_000),
  });
  return readJson<Submission>(response);
}

export async function readSubmission(
  id: string,
  token: string,
  signal: AbortSignal,
) {
  const response = await fetch(`/submissions/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  });
  return readJson<Submission>(response);
}
