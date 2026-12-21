# PA5 product and load implementation plan

> **For agentic workers:** Use Superpowers executing-plans or subagent-driven-development.

**Goal:** Demonstrate the PA5 C2 lifecycle and measure C4 with 80 distinct students.

**Architecture:** Use the existing UI and HTTP contracts for two independent deductions per FAQ-14. Keep synthetic setup separate from the HTTP-only client. Reconcile observed receipts with the operator's trace and spend data.

**Tech Stack:** Node 22, Playwright, Vitest, Docker.

**Spec:** [Bảo An's assignment](../../PA5-PLAN.md)

## Global constraints

No real credentials, production writes, model calls or sandbox changes. Keep the local fixture drill compatible.

## Review focus

Check early and foreign appeals, rejected appeals, duplicate identities, throttling and incomplete runs.

### Task 1: Product acceptance

- [x] Exercise authoring and two students in browser or HTTP tests. Check early and foreign appeals, rejection, repeat filing, acceptance, audit and revised score.
- [x] Run the appeal and authoring suites against the built API. Link FAQ decisions and script the continuous HTTPS recording in PA5.md.

### Task 2: Synthetic setup

- [x] Test a separate setup utility for a fresh class, an open identity-function lab and 80 dedicated students. Verify distinct accounts and lab membership against a temporary API.
- [x] Produce private input for the client as JSON with labId and students (username and password), outside Git.

### Task 3: HTTP client

- [x] Add offline tests for prelogin, repeated identities, stable keys on 429, duplicate receipts, timeouts, malformed results and 5xx.
- [x] Implement load/client.mjs and Dockerfile. Read origin from argv and JSON from stdin. Submit within 10 seconds and poll within 15 minutes. Verify counts and latency percentiles.
- [x] Build and exercise locally with the sandbox. Record observations, commands, limits and remaining live evidence in load/RESULT.md and AI-LOG.md.

## Verification

Run npm run check, npm run test:e2e and JUDGE_SANDBOX_TEST=1 npm test. Keep public results pending until the team supplies the actual run, deployment and tag.
