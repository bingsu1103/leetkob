# LeeTKOB Grading and Appeals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** TA có thể duyệt bài của cả lớp, công bố đúng lúc, xuất sổ điểm và xử lý khiếu nại có bằng chứng. Sinh viên theo dõi được điểm của mình.

**Architecture:** Reviews phụ trách phân công và quyết định trước Publish, Labs quản lý trạng thái Publish, Grades tạo bản điểm phát hành có lịch sử điều chỉnh, Appeals xử lý yêu cầu sau Publish. SQLite cập nhật trạng thái, audit và outbox trong cùng transaction nghiệp vụ.

**Tech Stack:** NestJS/SQLite, React/Vite, Vitest, React Testing Library, Playwright, CSV UTF-8.

**Spec:** [Kế hoạch sản phẩm](2026-12-01-leetkob-product.md), [đợt B](2026-12-01-leetkob-labs-and-submissions.md), [contract Publish](../../contract/publish-lab.md), [review và grade](../../contract/pa3-review.md), [FAQ-12 đến FAQ-14](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md#faq-12-khi-n%C3%A0o-%C4%91%C6%B0%E1%BB%A3c-c%C3%B4ng-b%E1%BB%91-%C4%91i%E1%BB%83m-v%C3%A0-sau-khi-c%C3%B4ng-b%E1%BB%91-c%C3%B2n-s%E1%BB%ADa-%C4%91i%E1%BB%83m-%C4%91%C6%B0%E1%BB%A3c-kh%C3%B4ng).

## Global Constraints

Grade chỉ sinh cho lần nộp được tính theo quy tắc hiện hành. Giữ điểm gốc AC 10, không AC 0, deduction do TA xác nhận và mức từ rubric có hiệu lực. Một constraint trừ một lần. Khoản trừ và appeal gắn với bản điểm đã công bố. Mỗi khoản chỉ khiếu nại một lần, thành viên đúng phạm vi và trong 7 ngày kể từ công bố.

## Review Focus

Phân công một mục không giải phóng human gate. Hai client cùng ghi trên version 1 chỉ có một quyết định có hiệu lực. Retry Publish không đổi tác giả/thời điểm. Hai TA cùng tiếp nhận khiếu nại không thể gỡ cùng một khoản hai lần.

## Bản đồ file

| Chủ sở hữu                   | File và trách nhiệm                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1 · Trang việc cần duyệt    | Thêm `backend/src/reviews/application/read-review-worklist.use-case.ts`, `backend/src/reviews/presentation/review-worklist.controller.ts`, `frontend/src/{TaDashboard,LabSubmissionsPage,ReviewInboxPage}.tsx`.                                                                                                                                                                                                                    |
| C2 · Phân công và quyết định | Thêm `backend/src/reviews/application/assign-review.use-case.ts`, `backend/src/reviews/presentation/review-assignment.controller.ts`, `frontend/src/ReviewWorklist.tsx`. Sửa `backend/src/reviews/application/review-workflow.service.ts`, `backend/src/reviews/infrastructure/sqlite-review.repository.ts`, `frontend/src/ReviewLab.tsx`.                                                                                         |
| C3 · Publish và snapshot     | Sửa `backend/src/labs/application/publish-lab.use-case.ts` và `backend/src/labs/infrastructure/sqlite-lab.repository.ts`. Thêm `backend/src/labs/presentation/publication-readiness.controller.ts`, `backend/src/grades/{grades.module.ts,application/publish-grade-snapshot.port.ts,infrastructure/sqlite-grade.repository.ts}`, `backend/src/shared/application/domain-event.port.ts`, `frontend/src/PublishReadinessPanel.tsx`. |
| C4 · Gradebook               | Thêm `backend/src/grades/application/read-gradebook.use-case.ts`, `backend/src/grades/presentation/gradebook.controller.ts`, `frontend/src/{GradebookPage,MyGradesPage}.tsx`. Sửa `backend/src/submissions/application/submission-workflow.service.ts` để route grade cũ đọc grade snapshot tương thích.                                                                                                                           |
| C5 · Khiếu nại               | Thêm `backend/src/appeals/{appeals.module.ts,application/appeal-workflow.service.ts,infrastructure/sqlite-appeal.repository.ts,presentation/appeals.controller.ts}`, `frontend/src/{AppealInboxPage,AppealDetailPage,MyAppealsPage}.tsx`.                                                                                                                                                                                          |

## Task C1 — Tổng quan TA và danh sách bài

**Interface.** `GET /me/review-tasks?classId&state&cursor` trả `Page<ReviewTask>` với `{ labId, submissionId, constraintId, required, proposedVerdict, state, assigneeId, version }`. `GET /labs/:labId/submission-overview?verdict&cursor` trả bài của lớp và thống kê đã nộp/chưa nộp theo roster, kèm lần cũ và dấu counted. `GET /me/ta-dashboard` tổng hợp `{ classes, upcomingLabs, countsByLab }` trong lớp được gán. Lọc bằng class/lab từ server.

- [ ] **Backend RED.** `test/ta-worklist.test.ts` dùng 2 lớp, một TA chỉ thuộc lớp A. Assert chỉ thấy hàng của A, gồm cả bài non-AC và lần cũ ở overview, đếm “chưa nộp” theo roster. Worklist lọc `unsure` và pending. Từ chối student gọi worklist/overview. ClassId ngoài scope trả 404. Kiểm tra pagination không lặp mục và sort ổn định khi deadline trùng.
- [ ] **Frontend RED.** `frontend/test/ta-worklist.test.tsx` từ dashboard vào **Cần duyệt**, lọc lớp/trạng thái, bấm một bài sang đúng bằng chứng. Refresh giữ filter trên URL. Empty state phân biệt chưa có mục với filter không khớp. Trang quản lý bài nộp mở lần cũ từ hàng của sinh viên thay cho nhập ID.
- [ ] Chạy RED, bổ sung projection/module và các trang. Dùng vai trò/thành viên từ A, trạng thái lần nộp từ B. Giữ đường dẫn trực tiếp khi chuyển lớp và hủy request đã cũ.
- [ ] Chạy GREEN và `e2e/ta-worklist.spec.ts`. Commit `feat: add teaching assistant dashboards and review worklists`.

## Task C2 — Phân công và chống ghi đè quyết định

**Interface.** `PUT /labs/:labId/review-assignments/:submissionId/:constraintId` nhận `{ assigneeId: string | null, expectedVersion }`. `PUT /labs/:labId/reviews/:submissionId/:constraintId/decision` nhận review body đã có và `expectedVersion`, trả quyết định kèm version mới. Cùng phạm vi lớp. Quyết định cũ từ endpoint legacy cũng làm thay đổi version. Bất đồng version trả 409 problem type `stale-review`. TA có thể mở mục không bắt buộc trước Publish để sửa verdict có lý do/bằng chứng theo FAQ-10.

- [ ] **Backend RED.** `test/review-collaboration.test.ts` gán một TA trong lớp, từ chối assignee ngoài lớp, viết audit khi đổi. Hai request version 1 cùng ghi trả một quyết định và một 409, snapshot/audit đúng. Một ghi qua route legacy làm version client mới thành stale. Vi phạm xác nhận cần dòng bằng chứng hợp lệ. Sửa bài sau Publish trả 409. Kiểm tra mẫu pass hiện có vẫn do server chọn và assignment không làm hàng pending biến mất.
- [ ] **Frontend RED.** `frontend/test/review-desk.test.tsx` nhảy vào dòng highlight, hiển thị nguyên nhân `unsure`, gửi quyết định có lý do, **Lưu rồi chuyển mục tiếp theo** chỉ chuyển khi lưu thành công. Khi 409, giữ nháp lý do, tải version mới và cho TA đối chiếu trước khi thử lại. Bộ lọc/phím Tab có thứ tự dễ theo dõi.
- [ ] Chạy RED. Triển khai CAS theo version trong một transaction và audit trong cùng write. Thêm nhóm **Được giao cho tôi**, giao/bỏ giao theo quyền lớp và form quyết định dựa trên backend. Giữ review gate và thứ tự bằng chứng thuộc revision hiện hành.
- [ ] Chạy GREEN và `e2e/review-concurrency.spec.ts` với hai TA dùng hai context. Commit `feat: assign review work and preserve concurrent human decisions`.

## Task C3 — Readiness và ghi nhận điểm khi Publish

**Interface.** `GET /labs/:labId/publication-readiness` cho TA trả `{ deadline, countedPendingJudge, pendingReviews, pendingRechecks, canPublish, publishedAt }`. `POST /labs/:labId/publish` giữ contract. `PublishedGrade { labId, submissionId, studentId, score, deductions, revision, publishedAt }` được chốt khi Publish thành công. `DomainEvent { id, kind, occurredAt, subjectId }` cho `lab.published` và `appeal.resolved`. Event row lưu scope/người nhận tối thiểu quanh transaction. D1 xử lý delivery từ outbox.

- [ ] **Backend RED.** `test/publication-readiness.test.ts` mô phỏng bốn trạng thái trước deadline, chờ judged, chờ review/recheck và đủ điều kiện. Thử trực tiếp Publish vẫn trả lỗi domain khi precondition chưa qua. Khi hai Publish đến cùng lúc, một publication, một snapshot mỗi bài, một event. Trả cùng tác giả/thời điểm. Khi ghi snapshot lỗi, rollback publication và event. Student/TA lớp khác không đọc readiness. Chạy contract cũ với cả SQLite và in-memory harness.
- [ ] **Frontend RED.** `frontend/test/publish-readiness.test.tsx` hiển thị rõ hết hạn lúc nào, số bài chờ chấm, số mục cần duyệt. Confirm chỉ gọi API khi UI báo có thể. Race trả 409 thì refresh readiness và hiện lý do, không báo thành công. Sau Publish có audit timestamp và link sổ điểm.
- [ ] Chạy RED. Đưa kiểm tra nhạy thời điểm và ghi snapshot vào transaction cùng dữ liệu review hiện hành. Trên DB cũ dựng grade snapshot đúng dữ liệu từ lab đã Publish, giữ time/author và điểm đã tính. Tránh bắn event công bố lại từ migration. Âm điểm lấy floor zero từ policy hiện tại.
- [ ] Chạy GREEN, `test/publish-contract.test.ts`, `test/published-grade.test.ts` và `e2e/publish-lab.spec.ts`. Commit `feat: explain publish blockers and snapshot published grades`.

## Task C4 — Trang điểm, bảng điểm lớp và CSV

**Interface.** `GET /me/grades?classId&cursor` trả điểm đã công bố của chủ phiên. `GET /submissions/:submissionId/grade` tiếp tục trả shape cũ với điểm hiệu lực. `GET /classes/:classId/gradebook?labId&cursor` trả `Page<GradebookRow>` cho TA của lớp, gồm `{ studentId, labId, submissionId, score, gradeRevision, publishedAt }`. `GET /classes/:classId/gradebook.csv?labId` áp dụng cùng quyền/phạm vi. CSV gồm mã sinh viên, tên hiển thị, mã lab, điểm, ngày công bố và revision. Trường text dùng quy tắc escape CSV và bảo vệ công thức bảng tính.

- [ ] **Backend RED.** `test/gradebook.test.ts` dùng AC có khoản trừ 3 và 4, assert điểm 3. Bài non-AC là 0 và bài chưa Publish vắng khỏi list. CSV chứa đúng hàng lớp, kiểm tra dấu phẩy, newline và trường text được xuất an toàn. Student/TA lớp khác không lấy được CSV. Grade detail của bài bị supersede vẫn 404 theo contract.
- [ ] **Frontend RED.** `frontend/test/gradebook-and-my-grades.test.tsx` kiểm tra filter theo lớp/lab, export file phản ánh filter đang chọn và lỗi tải có retry. Student mở điểm thấy breakdown, lý do, dòng bằng chứng, mốc được công bố. Trước Publish không render khối khoản trừ.
- [ ] Chạy RED. Triển khai projection nhân sự/điểm tách student và TA, bảng có phân trang, export cùng query scope, response grade giữ client cũ. C5 nâng revision sẽ được nhìn thấy trên cả hai projection.
- [ ] Chạy GREEN, `e2e/gradebook-export.spec.ts` kiểm tra file tải và số hàng/kết quả chính xác với profile tổng hợp. Commit `feat: add published gradebook and csv export`.

## Task C5 — Khiếu nại từng khoản trừ và nhật ký điều chỉnh

**Interface.** `POST /submissions/:submissionId/deductions/:constraintId/appeals` nhận `{ reason }`. `GET /me/appeals`, `GET /classes/:classId/appeals`, `GET /appeals/:appealId` chọn projection theo quyền. `PUT /appeals/:appealId/decision` nhận `{ decision: "accepted" | "rejected", reason, expectedVersion }`. `AppealState = "pending" | "accepted" | "rejected"`. Cửa sổ `[publishedAt, publishedAt + 168 giờ)` theo đồng hồ server. Một appeal cho một `(submissionId, constraintId)`. Retry cùng payload trả lại appeal/quyết định đã ghi. Payload mâu thuẫn trả 409.

- [ ] **Backend RED.** `test/appeal-workflow.test.ts` thử ngay sau công bố, 167 giờ 59 phút 59 giây, đúng 168 giờ, trước Publish và chủ sở hữu khác. Reject lưu lý do và giữ điểm cũ. Accept khoản trừ 3 trên điểm 6 khi còn khoản trừ 1, chuyển sang 9 và tăng revision đúng một lần. Audit lưu 6 → 9, reason, TA. Hai request đồng thời chỉ tạo một bản điều chỉnh và một event. Lỗi ghi audit/grade/outbox rollback cả quyết định. Từ chối gửi trùng lý do khác hoặc mở lại. TA khác lớp trả 404.
- [ ] **Frontend RED.** `frontend/test/appeals.test.tsx` kiểm tra lý do bắt buộc, mốc hạn dễ đọc, gửi bị lặp do retry hiển thị một appeal, danh sách pending/accepted/rejected, view TA có bằng chứng và reason. Student accept xong reload thấy điểm mới và lịch sử. Reject thấy lý do, điểm giữ nguyên. Hai TA xử lý đồng thời hiện trạng thái mới ở client thua.
- [ ] Chạy RED. Triển khai `AppealWorkflowService`, versioned write, unique key và grade revision/audit/event trong một transaction. Tính lại từ các khoản trừ còn hiệu lực, pin vào bài và revision công bố. Kiểm tra điều kiện archive ở A3 dựa trên hạn và appeal pending.
- [ ] Chạy GREEN và `e2e/appeal-journey.spec.ts`: student nộp → TA duyệt → Publish → student khiếu nại → TA chấp nhận → student thấy điểm cập nhật → TA xuất CSV thấy điểm mới. Tách kiểm tra reject và role deny ở backend/frontend. Chạy gate đợt C. Commit `feat: handle deduction appeals with audited grade revisions`.
