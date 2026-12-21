export const source = `#include <iostream>

int main() {
  int value = 0;
  if (std::cin >> value) std::cout << value << '\\n';
}`;
export const verdictNames = new Set(["AC", "WA", "TLE", "MLE", "RE", "CE"]);

export function receiptId(body, location) {
  const id = body?.id;
  if (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id) &&
    body.status === "queued" &&
    location === "/submissions/" + id
  )
    return id;
}

export function finalVerdict(body, id) {
  if (body?.id !== id || body.status !== "judged") return;
  const { verdict, tests } = body.result ?? {};
  if (!verdictNames.has(verdict) || !Array.isArray(tests)) return;
  if (verdict === "CE") return tests.length === 0 ? "CE" : undefined;
  if (
    !tests.length ||
    tests.some((t) => !verdictNames.has(t?.verdict) || t.verdict === "CE")
  )
    return;
  const firstFailure = tests.find((t) => t.verdict !== "AC");
  if ((firstFailure?.verdict ?? "AC") === verdict) return verdict;
}
