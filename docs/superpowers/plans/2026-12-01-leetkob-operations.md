# LeeTKOB Notifications and Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Theo dõi nhiều lớp qua một học kỳ bằng lịch và thông báo, số liệu chấm/chi phí/eval, thử tải, sao lưu và khôi phục.

**Architecture:** Notifications đọc outbox server và thêm reminder theo giờ UTC. Operations chỉ dùng projection tổng hợp, instrument API và worker bằng request/trace IDs cùng metadata an toàn. Benchmark và backup là lệnh riêng, dùng cùng ứng dụng qua môi trường tổng hợp.

**Tech Stack:** NestJS, SQLite, React/Vite, Vitest, Playwright, Node.js scripts, Docker C++17. Chốt adapter telemetry và collector khi triển khai với chính sách dependency hiện hành.

**Spec:** [Kế hoạch sản phẩm](2026-12-01-leetkob-product.md), [đợt C](2026-12-01-leetkob-grading-and-appeals.md), [class brief](<../../LeeTKOB — class project brief.pdf>), [dev-set](../../../dev-set/README.md) và [CI hiện tại](../../../.github/workflows/ci.yml).

## Global Constraints

Thông báo trong app link vào dữ liệu đã kiểm tra quyền. Tài khoản quản trị có quyền vận hành được cấu hình chỉ thấy số liệu tổng hợp. Chạy load trên local hoặc môi trường thử đã cấp phép, dữ liệu tổng hợp, 80 request hợp lệ và giới hạn thời gian rõ. Giữ riêng suite deterministic và eval có provider thật. Đo với cùng commit, sandbox image, cấu hình worker và máy tham chiếu.

## Review Focus

Worker hoặc notifier chết giữa thao tác thì sự kiện có thể được xử lý lại mà không nhân bản dữ liệu. Mất SQLite hoặc restore từ backup cũ phải được phát hiện bằng dữ liệu đối chiếu. Kết quả eval lỗi không có đường báo thành công cho merge.

## Bản đồ file

| Chủ sở hữu                         | File và trách nhiệm                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1 · Calendar và inbox             | Thêm `backend/src/notifications/{notifications.module.ts,application/deliver-notifications.use-case.ts,application/read-calendar.use-case.ts,infrastructure/sqlite-notification.repository.ts,presentation/notifications.controller.ts,presentation/calendar.controller.ts}`, `frontend/src/{NotificationInboxPage,CalendarPage}.tsx`. |
| D2 · Telemetry và vận hành         | Thêm `backend/src/operations/{operations.module.ts,application/read-operations.use-case.ts,infrastructure/telemetry.adapter.ts,presentation/operations.controller.ts}`, `frontend/src/{OperationsPage,GradingMetricsPage}.tsx`. Sửa hai bootstrap entrypoint để phát sự kiện qua adapter.                                              |
| D3 · Thử tải và soak ngắn          | Thêm `scripts/load-submissions.mjs`, `test/load-report.test.ts`, `docs/operations/load-test.md`, `frontend/src/LoadReportPage.tsx`.                                                                                                                                                                                                    |
| D4 · Eval CI và chất lượng checker | Thêm `scripts/run-ci-eval.mjs`, `backend/src/operations/application/read-eval-reports.use-case.ts`, `frontend/src/EvaluationReportPage.tsx`, `docs/operations/eval.md`. Bổ sung job độc lập trong `.github/workflows/ci.yml` sau review.                                                                                               |
| D5 · Backup, restore và sự cố      | Thêm `scripts/{backup-judge-db,verify-judge-restore}.mjs`, `docs/operations/{backup-and-restore,incident-template}.md`, `frontend/src/RecoveryStatusPage.tsx`.                                                                                                                                                                         |

## Task D1 — Lịch và thông báo trong ứng dụng

**Interface.** `GET /me/calendar?from&to&classId` trả mốc `lab-deadline` và `appeal-deadline` có quyền xem. `GET /me/notifications?cursor&unread` trả `Page<Notification>` với `{ id, kind, createdAt, readAt, target }`. `PUT /me/notifications/:id/read` đánh dấu idempotent. Reminder 24 giờ trước hạn nộp cho student chưa nộp, và 24 giờ trước hạn khiếu nại cho student có khoản trừ còn khả năng khiếu nại. `lab.published` và `appeal.resolved` do C phát. Notification key là `(recipientId, eventId)` hoặc `(recipientId, kind, labId, dueAt)` với reminder.

- [ ] **Backend RED.** `test/notifications-workflow.test.ts` clock cố định chạy cùng event hai lần chỉ có một notification. Crash giữa delivery và commit, chạy lại có đúng một mục. Test đúng ranh 24 giờ, deadline bị đổi, sinh viên đã nộp hoặc đã rời lớp, target bị thu hồi quyền và mark read hai lần. Lịch của hai lớp phân biệt membership và giờ UTC khớp.
- [ ] **Frontend RED.** `frontend/test/calendar-notifications.test.tsx` render deadline đúng vi-VN, lọc theo lớp, mở thông báo tới bài/điểm, unread count giảm sau thành công và giữ lại nếu mutation lỗi. Điều hướng target hết quyền cho trạng thái thích hợp. Mốc lab và khiếu nại phân biệt bằng nhãn, dùng được qua bàn phím.
- [ ] Chạy RED. Triển khai reminder/outbox idempotent, read model calendar, inbox và điểm gắn unread count trong shell. Chạy GREEN và `e2e/notification-journey.spec.ts`: Publish/resolve thật trong môi trường test, worker notifier xử lý, student thấy deep link đúng sau khi reload.
- [ ] Commit `feat: add lab calendars and durable in-app notifications`.

## Task D2 — Logs, metrics, traces và dashboard

**Interface.** `GET /ops/overview` cho phép admin được cấp quyền vận hành trả `{ generation, observedAt, queueDepth, oldestQueuedMs, workers, retries, judgeErrors, providerSpend, alerts }`. `GET /ops/labs/:labId/budget` trả `{ reserved, spent, cap, unsureByReason }` theo quyền TA của lab hoặc quyền vận hành. Health công khai chỉ trả liveness. Thống nhất trường log tối thiểu `{ time, level, event, requestId?, traceId?, durationMs?, outcome }`. Liên kết API receipt → queue claim → verdict bằng metadata nội bộ, metric labels hữu hạn theo event/status.

- [ ] **Backend RED.** `test/operations-telemetry.test.ts` tạo 3 queued và 1 judged, assert queueDepth 3, oldest theo clock, spent/reserved/cap đúng, lỗi hạ tầng tăng retry counter. Truy cập ops bằng student hoặc TA thường trả 403, TA budget lab ngoài scope trả 404. Sink test chỉ nhận field theo allowlist, không chứa source, testcase, evidence hoặc thông tin xác thực. Heartbeat già hơn ngưỡng cấu hình làm hiện alert **Worker không phản hồi**.
- [ ] **Frontend RED.** `frontend/test/operations-dashboard.test.tsx` thấy cảnh báo queue/worker, lọc budget lab, chỉ rõ thời điểm dữ liệu và trạng thái stale khi polling lỗi. Link log/trace dùng ID từ nguồn cho phép, điều hướng keyboard được và cleanup timer khi tab đóng.
- [ ] Chạy RED. Lắp port telemetry ở bootstrap, thu nhận heartbeat theo worker và projection SQLite an toàn. Nếu dùng collector cần chốt đích, quyền và dữ liệu gửi. Frontend chỉ hiển thị metadata tổng hợp theo scope. Thiết lập cảnh báo dựa trên tuổi queue, lỗi hạ tầng và ngưỡng ngân sách cấu hình.
- [ ] Chạy GREEN, `e2e/operations-dashboard.spec.ts`, gate build và worker vì có thay đổi bootstrap. Commit `feat: expose queue model budgets and operational health`.

## Task D3 — Thử tải 80 lượt nộp và restart worker

**Interface.** `npm run perf:submissions` chạy `scripts/load-submissions.mjs` với `--base-url`, `--deadline`, `--out`. Seed 80 student tổng hợp cho lab có deadline đủ xa, mỗi student gửi một request hợp lệ đồng thời. Báo cáo JSON `{ commit, environment, attempted, accepted, distinctReceipts, p95AcceptMs, p95QueueMs, p95JudgeMs, retryCount, finalVerdicts }`. `GET /ops/load-reports` đọc report đã được duyệt từ artifact nội bộ, trả tóm tắt cùng phiên bản/môi trường.

- [ ] **Backend RED.** `test/load-report.test.ts` tạo receipt và timestamp xác định trước, assert cách tính p95 theo nearest-rank, tổng receipt và ID distinct, báo failed nếu 79/80 accepted hoặc một receipt trùng. Với response test có một worker restart, xác nhận lease hết hạn được xử lý đúng một verdict cuối và trạng thái infra retry tách khỏi verdict. HTTP tests dùng hai request tổng hợp để test parser/report. 80 request chạy ở gate riêng sau đó.
- [ ] **Frontend RED.** `frontend/test/load-report.test.tsx` thấy tách thời gian nhận, chờ và chấm, máy tham chiếu/commit, giá trị thiếu hiển thị trạng thái chưa đo. Khi 79/80, report UI hiển thị thất bại ngay cả khi p95 đạt.
- [ ] Chạy RED, triển khai parser, command có timeout, allowlist đích đã cấp phép, idempotency key ổn định và tách trigger ngừng/khởi động lại worker của môi trường thử. Sử dụng C++ mẫu lành tính chạy trong Docker. Ghi acceptance 80/80 receipt riêng, mỗi receipt có một verdict cuối, không mất bài. Đối chiếu riêng mục tiêu p95 đã chốt.
- [ ] Chạy GREEN và benchmark trên môi trường tham chiếu, lưu report tổng hợp, đính kèm thời điểm/commit/cấu hình worker. Khi vượt ngưỡng, đo lại queue depth và SQLite contention trước khi đề xuất tăng worker. Commit `test: benchmark simultaneous submissions and worker recovery`.

## Task D4 — Eval CI, chất lượng và chi phí checker

**Interface.** Job độc lập tạo predictions trong job, chạy scorer hiện có cho bộ đã công bố và bộ mở rộng đã được team review, exit khác 0 làm job fail. `EvalReport { commit, checkerVersion, dataset, runAt, metrics, exitCode, cost, repeatSummary? }`. `GET /ops/eval-reports` trả báo cáo tổng hợp cho quyền vận hành. Ngưỡng brief là **0 wrongful deductions, recall ≥ 90%, unsure ≤ 20%**. Báo cáo 3 run của cùng commit ghi số cặp thay verdict và khoảng recall/unsure, cùng chi phí một run.

- [ ] **Backend/tooling RED.** `test/ci-eval-gate.test.ts` chạy script với fake deterministic tạo dữ liệu test tạm, kiểm tra pass khi scorer 0, fail khi scorer 1/2, fail khi output thiếu hoặc invalid, và giá trị tổng hợp dựa trên run mới. Giữ các test guardrail có fake provider cho schema, exact evidence, timeout, cost cap, hard rules và deduction không do model quyết định. Đối chiếu dev-set byte-for-byte với baseline đã review. Suite offline không gọi provider thật.
- [ ] **Frontend RED.** `frontend/test/evaluation-report.test.tsx` chọn hai commit, render recall và unsure kèm denominator, báo job fail đúng ngưỡng và lý do thiếu số liệu, hiện lịch sử ba run với chi phí. Người không có quyền không lấy được report.
- [ ] Chạy RED. Triển khai wrapper và projection report. Dùng job CI được phép với fake ở gate thông thường, cấu hình job provider thật tách riêng sau phê duyệt. Xác định đường duyệt PR từ fork theo secret policy và required check do repo owner cho phép. Lưu lần fail/phiên bản sửa và exit code, giữ dataset/scorer nguyên bản và không hard-code output dự đoán.
- [ ] Chạy GREEN, kiểm thử job trên môi trường giả lập trước, deploy job thật sau khi được duyệt và đối chiếu run IDs cùng chi phí. Commit `ci: gate checker releases on fresh eval reports`.

## Task D5 — Sao lưu, phục hồi và incident drill

**Interface.** `npm run ops:backup` tạo snapshot SQLite nhất quán và manifest `{ createdAt, schemaVersion, digest }`. `npm run ops:verify-restore` phục hồi vào DB riêng và tạo `RecoveryReport { backupAt, restoreCheckedAt, integrity, migrationVersion, sampleChecks }`. `GET /ops/recovery` chỉ trả summary, không trả đường dẫn nội bộ hoặc nội dung DB. Runbook quy định cách đặt lịch backup, quyền file và ngưỡng RPO/RTO do owner chốt trước pilot.

- [ ] **Backend RED.** `test/recovery-workflow.test.ts` snapshot SQLite đang có WAL, restore kiểm tra `integrity_check`, lớp, lần nộp, grade revision và appeal trong fixture. Manifest digest lệch thì fail trước restore. Verify command từ chối đích đang dùng, không ghi đè DB active. Diễn tập kill worker sau receipt, API restart, notifier restart và kiểm tra lại receipt/grade/notification.
- [ ] **Frontend RED.** `frontend/test/recovery-status.test.tsx` phân biệt “có bản sao lưu” và “đã thử phục hồi”, hiện thời điểm từng lần, báo manifest bị hỏng bằng trạng thái lỗi rõ ràng. Role khác nhận UI từ chối truy cập.
- [ ] Chạy RED. Triển khai backup và verify restore trên DB tạm, runbook rollback theo bản sao kiểm chứng, tách policy lưu trữ bản sao khỏi UI. Diễn tập một tình huống queue/worker trên staging tổng hợp và lập post-mortem với timeline, ảnh hưởng, tín hiệu phát hiện và người phụ trách hành động khắc phục.
- [ ] Chạy GREEN, `e2e/recovery-status.spec.ts`, verify restore trên bản sao test và gate đợt D. Commit `feat: add verifiable SQLite recovery and incident runbooks`.
