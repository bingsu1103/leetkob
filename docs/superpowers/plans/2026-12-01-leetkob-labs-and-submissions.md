# LeeTKOB Labs and Submissions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** TA có thể soạn, thử và giao lab. Sinh viên thấy lab và lịch sử đầy đủ trên thiết bị mới.

**Architecture:** Tách draft, định nghĩa đã giao và review revision. Tác vụ preflight và tái soát có job type riêng trên worker, dùng sandbox và checker hiện có. Submissions bổ sung DTO đọc student-safe.

**Tech Stack:** NestJS/SQLite, React/Vite, TypeScript, Vitest, React Testing Library, Playwright và C++17 sandbox.

**Spec:** [Kế hoạch sản phẩm](2026-12-01-leetkob-product.md), [đợt A](2026-12-01-leetkob-foundation.md), [contract nộp bài](../../contract/submissions.md) và [FAQ-07](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-07-ta-c%C3%B3-%C4%91%C6%B0%E1%BB%A3c-s%E1%BB%ADa-r%C3%A0ng-bu%E1%BB%99c-sau-khi-lab-%C4%91%C3%A3-b%E1%BA%AFt-%C4%91%E1%BA%A7u-nh%E1%BA%ADn-b%C3%A0i-n%E1%BB%99p-kh%C3%B4ng).

## Global Constraints

Dùng các quyền và DTO A. Test ẩn, expected output và thông tin preflight ở projection TA. Kiểm tra deadline lúc API nhận request. Giữ key và receipt cũ sau hạn. Template, draft và report nguồn dùng cùng giới hạn đầu vào hiện hành.

## Review Focus

Preflight của bản nháp cũ phải được nhận ra khi mở lại. Lần nộp mới nhất đang queued vẫn đáng được đánh dấu trước lần AC cũ. Khi recheck đến muộn, version hiện tại và Publish gate phải nhất quán.

## Bản đồ file

| Chủ sở hữu                 | File và trách nhiệm                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1 · Soạn lab              | Thêm `backend/src/labs/application/lab-draft.service.ts`, `infrastructure/sqlite-lab-draft.repository.ts`, `presentation/lab-draft.controller.ts` trong Labs. Sửa `frontend/src/CreateLabPage.tsx`, thêm `frontend/src/{ClassLabsPage,LabTemplatesPage}.tsx`. Tái dùng `frontend/src/problem-files.ts`.                                                                 |
| B2 · Preflight             | Thêm `backend/src/judging/application/{preflight-queue.port,judge-preflight.use-case}.ts`, `backend/src/judging/infrastructure/sqlite-preflight.adapter.ts`, `backend/src/labs/presentation/lab-preflight.controller.ts`, `frontend/src/LabPreflightPanel.tsx`. Sửa `backend/src/bootstrap/judge-worker.bootstrap.ts`.                                                  |
| B3 · Phiên bản rubric      | Thêm `backend/src/labs/application/revise-lab-rubric.use-case.ts`, `backend/src/labs/presentation/lab-rubric.controller.ts`, `backend/src/judging/application/recheck-constraints.use-case.ts`, `backend/src/judging/infrastructure/sqlite-rubric-recheck.adapter.ts`, `frontend/src/LabRubricHistory.tsx`. Sửa repository review và dữ liệu readiness ở Publish.       |
| B4–B5 · Lịch sử và nộp bài | Thêm `backend/src/submissions/application/read-submission-history.use-case.ts`, `backend/src/submissions/presentation/submission-history.controller.ts`, `frontend/src/{StudentDashboard,MySubmissionsPage,SubmissionHistory,SubmissionWorkspace}.tsx`. Sửa `frontend/src/{StudentLab,App}.tsx`, `frontend/src/{api,session}.ts` và queue adapter để truy vấn có index. |

## Task B1 — Danh sách, kho đề, draft và preview

**Interface.** `GET /classes/:classId/labs?q&status&dueBefore&cursor` trả `Page<LabSummary>` với `{ id, classId, title, deadline, status: "draft" | "open" | "closed" | "published" }`. Sinh viên chỉ nhận lab đã mở thuộc lớp mình. `GET /me/labs?status&dueBefore&cursor` cho sinh viên liệt kê lab của mọi lớp đã tham gia, sắp deadline tăng dần. `POST /classes/:classId/lab-drafts`, `GET/PATCH /lab-drafts/:draftId`, `GET /lab-drafts/:draftId/student-preview`, `POST /lab-drafts/:draftId/open`. `Draft { id, classId, version, definition }`. Save và open yêu cầu `expectedVersion`. `GET /lab-templates?q&cursor`, `POST /lab-templates` nhận nguồn lab/draft thuộc lớp quản lý, `POST /classes/:classId/lab-drafts` có thể nhận `{ templateId }`. Kiểm tra quyền với nguồn và lớp đích.

- [ ] **Backend RED.** `test/lab-drafts-contract.test.ts` lưu draft, preview bỏ test/output ẩn, student nhận 404 khi đọc draft và tìm draft không thấy trong lớp, hai lần open cùng request trả chung lab ID. Sửa từ version 1 sau khi đã lên 2 nhận 409. Sao chép template sang lớp thứ hai tạo test và rubric độc lập, không chép điểm/bài nộp. TA chỉ có quyền nguồn nhưng thiếu quyền lớp đích nhận 404.
- [ ] **Frontend RED.** `frontend/test/lab-authoring.test.tsx` chọn lớp, nhập thư mục đề tổng hợp qua parser hiện có, lưu/refresh draft, mở chế độ xem sinh viên và báo lỗi import theo tệp, phân biệt **Mở nhận bài** với **Công bố điểm**. Tìm theo tiêu đề và lọc theo thời hạn/trạng thái cập nhật URL và danh sách. Lỗi version giữ thay đổi chưa lưu.
- [ ] Chạy RED. Triển khai `LabDraftService`, version integer, preview tái dùng DTO student-safe, open atomically tạo lab và gắn `openedLabId` để replay. Cập nhật các màn theo class context và API client. Giữ `POST /classes/:classId/labs` cũ theo contract trong thời gian chuyển đổi.
- [ ] Chạy GREEN và `e2e/create-and-open-lab.spec.ts`, trong đó sinh viên nhìn thấy lab sau open nhưng không thấy lúc draft. Commit `feat: add lab catalog drafts templates and previews`.

## Task B2 — Kiểm định bộ test trong sandbox

**Interface.** `POST /lab-drafts/:draftId/preflight-runs` nhận `{ draftVersion, referenceSource, incorrectSamples: [{ label, source }] }` và `Idempotency-Key`, trả 202 `{ id, status: "queued" }`. `GET /lab-drafts/:draftId/preflight-runs/:runId` trả `{ status, draftVersion, stale, referenceVerdicts, samples, warnings }` theo tiến trình. Có ít nhất một test case. Mỗi bài mẫu sai qua hết test sinh cảnh báo. Kết quả hạ tầng thất bại có trạng thái retry thay vì verdict sinh viên. Cho phép mở lab mà không có preflight, UI ghi rõ chưa kiểm định hoặc báo cáo đã cũ.

- [ ] **Backend RED.** `test/lab-preflight.test.ts` dùng fake judge có bảng kết quả độc lập: reference qua hai test, mẫu sai thứ nhất bị một WA, mẫu sai thứ hai qua cả hai nên có đúng một warning. Ca reference có WA chỉ đúng test lỗi. Version draft thay đổi làm report `stale: true`. Retry cùng payload replay, payload khác với cùng key 409. Hai worker reclaim thì chỉ claim hiện hành ghi report. Không có row student submission sinh ra và không gọi constraint model.
- [ ] **Frontend RED.** `frontend/test/lab-preflight-panel.test.tsx` chọn lời giải chuẩn và mẫu sai, hiển thị queued → report, xác định từng mẫu không bị test bắt, đánh dấu report cũ sau khi sửa draft, dừng polling khi rời trang và hiển thị retry khi mất kết nối.
- [ ] Chạy RED. Triển khai `PreflightQueue` với snapshot draft, lease và giới hạn giống lần chấm bình thường. Dùng `JudgeSubmission` từ adapter hiện có. Worker ưu tiên job sinh viên trong giới hạn để tác vụ TA không bão hòa hàng đợi. Truy vấn preflight kiểm tra quyền lớp trước khi đọc report.
- [ ] Chạy GREEN, build image, `JUDGE_SANDBOX_TEST=1 npm test` và `e2e/lab-preflight.spec.ts` với worker fake ở suite thường. Có test Docker cho reference/mẫu sai tổng hợp chạy qua đường worker thật. Commit `feat: verify lab test sets before opening`.

## Task B3 — Lịch sử rubric và soát lại khi có thay đổi

**Interface.** `GET /labs/:labId/rubric-revisions` trả lịch sử rubric công khai của lab cho thành viên. `PATCH /labs/:labId/rubric` nhận `{ expectedVersion, changes, reason }` từ TA. Khi lab đã mở và chưa Publish, cho làm rõ câu chữ, giảm mức trừ hoặc xóa. Chặn thêm constraint mới, tăng deduction hoặc đổi nghĩa đã xác định qua quy trình TA. Khi đã Publish, mutation trả 409. `ReviewRevision { labId, version, changedAt, changedBy, reason }`. Mỗi review job gắn version, readiness đếm recheck của các bài được tính.

- [ ] **Backend RED.** `test/rubric-revision.test.ts` giảm C1 từ 3 xuống 2 trên lab mở, giữ snapshot cũ của lần nộp, hủy đề xuất/quyết định cũ của C1 ở read model hiện hành, xếp recheck cho bài AC được tính. Chặn tăng 3 → 4, thêm C2, sửa sau Publish và commit kết quả của worker revision cũ. Lab không Publish được trong khi có recheck cần thiết. Retry cùng job không tăng chi phí khi đã có kết quả ghi nhận, idempotency model theo khả năng adapter và giữ cap khi remote outcome chưa rõ.
- [ ] **Frontend RED.** `frontend/test/rubric-history.test.tsx` xác nhận student thấy thời điểm sửa và nội dung/mức trừ đã thay đổi, không có verdict nội bộ. TA thấy cảnh báo recheck, vẫn xem bản cũ, và cần tải revision mới khi thao tác trên version lỗi thời.
- [ ] Chạy RED. Triển khai sửa có audit, tạo revision và enqueues đồng giao dịch. Giữ dữ liệu lần nộp và bản review cũ để tra cứu. Recheck chỉ các constraint thay đổi còn hiệu lực. Kết nối worker với hard rules trước model và spend reservation, pin revision khi commit loại bỏ kết quả đã bị supersede. C3 đọc cùng readiness. Transaction Publish phải kiểm tra lại pending.
- [ ] Chạy GREEN, regression `test/publish-contract.test.ts` và `test/review-queue.test.ts`. Chạy build/sandbox gate cho worker. Commit `feat: version open lab rubrics and recheck affected decisions`.

## Task B4 — Nộp bài và lịch sử từ server

**Interface.** `GET /me/submissions?classId&labId&cursor` và `GET /labs/:labId/my-submissions` trả `Page<MySubmissionSummary>` với `{ id, labId, title, submittedAt, status, verdict?, isCounted }`. Cách tính bài mới nhất dùng thứ tự insert cố định khi timestamp trùng. Public detail của bài cũ giữ contract hiện có. `#/me/submissions` và `#/labs/:labId/history` đọc API client, retry giữ key riêng theo payload.

- [ ] **Backend RED.** `test/submission-history.test.ts` có một AC trước deadline, sau đó một queued rồi một WA là kết quả của cùng lần mới. API gắn `isCounted` cho lần mới ngay từ queued, chỉ một bài counted, order chính xác khi timestamp trùng. Replay key của AC sau deadline trả receipt cũ. Nguồn đổi trả 409. Sai scope trả 404 hoặc list theo phạm vi được cấp, response không có source, review, test input/expected output.
- [ ] **Frontend RED.** `frontend/test/student-submission-workspace.test.tsx` mở lab với storage rỗng, thấy lịch sử server. Tải tệp `.cpp`, hiển thị lỗi quá 64 KiB theo byte UTF-8, cho dán mã và giữ nội dung khi mạng lỗi. Kiểm tra retry gửi cùng key cho nội dung không đổi, payload mới có key khác. Lịch sử hiển thị rõ WA lần cuối đang được tính, status polling được hủy khi chuyển lab. `frontend/test/student-dashboard.test.tsx` mở trang chủ với hai lớp, hiển thị lab sắp đến hạn theo deadline và verdict mới nhất, vào đúng lớp/lab qua link.
- [ ] Chạy RED.
- [ ] Triển khai `readSubmissionHistory` và index theo student/lab/thứ tự. Dùng summary B1 và lịch sử để render `StudentDashboard`. C4 thêm điểm mới công bố, D1 thêm link lịch và thông báo trong cùng shell. Nối workspace desktop/mobile, feedback deadline dựa trên timestamp server, bảo đảm response cũ không ghi đè dữ liệu sau đổi trang. Duy trì API timeout và abort khi unmount.
- [ ] Chạy GREEN, regression `test/submissions.test.ts` và `test/frontend.test.ts`. Commit `feat: persist student submission history and add cpp upload`.

## Task B5 — Kiểm tra luồng sinh viên trọn vẹn

**Interface.** `e2e/student-lab.spec.ts` chạy qua Nest thật, React build, hai browser contexts của một student và fixture judge xác định trước từ harness A1. Thêm một run với Docker worker khi chốt đợt.

- [ ] Viết ca `student_reopens_counted_attempt_on_another_browser` bằng browser UI: mở lớp, tìm lab, xem ràng buộc, nộp AC, mất response trong test transport ở lần nộp thứ hai, retry thấy cùng receipt, nhận WA. Context mới đăng nhập và thấy WA được tính. Assert số submission rows chính xác thông qua history và trạng thái server, sau hạn vẫn xem được. Xác minh student không thấy dữ liệu test ẩn.
- [ ] Chạy `npm run test:e2e -- e2e/student-lab.spec.ts`. Nếu còn RED, sửa route/DTO/interaction đã được task trước quy định và chạy lại. Kiểm tra focus, click, không tràn ngang tại 375/768/1440 px.
- [ ] Chạy gate đợt B gồm build, test e2e và Docker, chốt báo cáo thử pilot nộp bài. Commit `test: exercise cross-device C++ submission workflow`.
