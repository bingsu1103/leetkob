# Web lab workspace implementation plan

> **For agentic workers:** Use Superpowers subagent-driven-development and test-driven-development.

**Goal:** Deliver Bảo An's WEB-05, WEB-06 and WEB-07 together.

**Architecture:** Keep the existing class and draft routes. Extend JSON definitions and summaries with optional difficulty and topics. Compute each student's counts across the entire class on the server. Keep source drafts inside the current browser tab.

**Tech Stack:** Node 22, NestJS, SQLite, React, TypeScript, Vitest and Playwright.

**Spec:** [WEB-PLAN](../../WEB-PLAN.md)

## Global constraints

Preserve old labs, ownership checks, hidden data, grading and retry behavior. Add no dependencies. Render only text and safe React elements.

## Review focus

Check unauthorized drafts, changes during navigation, pagination, selection of the counted submission and tab cleanup on expiry.

### Task 1: WEB-05

- [x] Test both authoring paths, missing classes and failed requests. Route through the same editor, select active assignments by name and ID and lock existing drafts.
- [x] Guard unsaved changes on navigation and clear the guard after saves. Verify preview and open retries.

### Task 2: WEB-06 API

- [x] Test optional difficulty and normalized topics across creation, import, drafts, previews and opened labs. Preserve existing validation and grading.
- [x] Filter before pagination. Compute unfiltered class progress for the current student only. Verify latest attempt semantics and cross-class visibility. Update the HTTP contract.

### Task 3: WEB-06 UI

- [x] Render headings, lists, inline code and fenced examples consistently. Test plain text, empty statements and inert HTML.
- [x] Connect metadata editing, search, combined filters and four progress groups. Exercise the complete route in Playwright.

### Task 4: WEB-07

- [x] Test debounced tab storage, navigation flush, restore, logout, session expiry, account changes, storage failures and file confirmation.
- [x] Add deadline countdown and a clear distinction between a verdict and a published grade. Verify result privacy and retry behavior.

## Verification

Run npm run check and npm run test:e2e with Node 22. Verify the built interface, then record evidence in AI-LOG.md.
