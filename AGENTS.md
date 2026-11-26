# LeeTKOB assistant rules

## Stack

- Node.js 22, TypeScript in strict mode, NestJS with the Express adapter, React with Vite, Vitest, ESLint, and Prettier.
- PA#2 is an in-memory contract harness; production persistence and sandbox execution arrive in later milestones.

## Commands

- `npm run lint` - lint; `npm run format:check` - formatting; `npm run typecheck` - types; `npm test` - tests.
- `npm run check` runs the complete local gate. CI must use the same four individual commands.

## Conventions

- Group backend code by feature, with `presentation`, `application`, `domain`, and `infrastructure` directories where needed. Keep HTTP, Nest module wiring, and infrastructure dependencies outside application and domain code. ESLint checks backend layer imports. Name files by subject and role, such as `publish-lab.use-case.ts` or `judge-queue.port.ts`.
- Keep HTTP behavior in `docs/contract/` synchronized with implementation and contract tests.
- Return RFC 9457 Problem Details for every HTTP error and hide cross-class resources with `404`.
- Treat Publish as irreversible and naturally idempotent; preserve the first publication audit fields.
- Record material assistant use and the check that caught mistakes in `AI-LOG.md`.

## Never

- Never expose a secret to the submission sandbox or commit real student identity/code.
- Never make a real model call in unit or contract tests.
- Never change the published dev set, `eval.mjs`, or labels. Never loosen a test or eval case to make a check pass.
- Never tune prompts or hard rules to dev-set submission IDs or code.
- Never execute untrusted C++ on the host. The sandbox must have no network, secrets, root, host mounts, or Docker socket. Do not use privileged mode or pass environment files or a model API key to the sandbox.
- Never count a RAM probe that fails to read back its allocation, or claim a real-model run without provider request IDs.

The Problem Details rule and the fixed idempotent response were tightened after contract review; see the 2026-11-10 AI log.
