# LeeTKOB Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cung cấp test harness, tài khoản, học kỳ, lớp, danh sách thành viên và điều hướng theo vai trò để một lớp có thể dùng luồng lab hiện có.

**Architecture:** Thêm `identity/` và `classes/` theo feature. Module Labs dùng chung phạm vi thành viên từ SQLite. React giữ lớp điều hướng và cập nhật session qua server.

**Tech Stack:** Node.js 22.12+, NestJS/Express, SQLite, React/Vite, Vitest. Đề xuất React Testing Library, jsdom và Playwright.

**Spec:** [Phạm vi sản phẩm, Global Constraints và Review Focus](2026-12-01-leetkob-product.md).

## Global Constraints

Áp dụng ràng buộc và lệnh chung trong kế hoạch tổng. Giữ PA#2 in-memory harness, API/Bearer PA#3 và hash links cho khách hàng cũ theo cấu hình tương thích. Học kỳ và lớp hoạt động là ngữ cảnh mặc định sau đăng nhập.

## Review Focus

Hai tài khoản khác role có cùng ID cũ vẫn tách biệt. Thu hồi phiên có hiệu lực ngay ở tab đang mở. Preview CSV phải được xác minh lại khi commit, kể cả khi dữ liệu lớp đổi giữa hai lần gọi.

## Bản đồ file

| Chủ sở hữu               | File và trách nhiệm                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1 · Test harness        | Sửa `package.json`, `vitest.config.ts`, `frontend/tsconfig.json`. Thêm `playwright.config.ts`, `tsconfig.e2e.json`, `frontend/test/setup.ts`, `e2e/support/test-server.ts` để kiểm tra type, chuẩn bị browser và DB tạm.                                                                                                                                                                                                                                                                                            |
| A2 · Identity            | Thêm `backend/src/identity/identity.module.ts`, `application/session.service.ts`, `application/account-management.service.ts`, `infrastructure/sqlite-identity.repository.ts`, `presentation/session.controller.ts`, `presentation/accounts.controller.ts` trong feature identity và `frontend/src/AccountManagementPage.tsx`. Sửa `backend/src/shared/presentation/http/http-server.configuration.ts`, `backend/src/bootstrap/http-api.factory.ts`, `frontend/src/{api,session}.ts`, `frontend/src/LoginPage.tsx`. |
| A3 · Lớp và học kỳ       | Thêm `backend/src/classes/classes.module.ts`, `application/class-management.service.ts`, `infrastructure/sqlite-class.repository.ts`, `presentation/classes.controller.ts` trong feature classes, `backend/src/bootstrap/sqlite-migrations.ts`, và `frontend/src/ClassManagementPage.tsx`. Chuyển membership qua cùng adapter ở `backend/src/labs/infrastructure/sqlite-lab.repository.ts` tại điểm composition.                                                                                                    |
| A4 · Roster và workspace | Thêm `backend/src/classes/application/roster-import.use-case.ts`, `backend/src/classes/presentation/roster.controller.ts`, `frontend/src/RosterPage.tsx`, `frontend/src/WorkspaceShell.tsx`. Sửa `frontend/src/{App,HomePage,ui}.tsx`, `frontend/src/style.css`.                                                                                                                                                                                                                                                    |

## Task A1 — Test harness theo môi trường

**Interface.** `test:backend` chạy Vitest project `backend` với `test/**/*.test.ts`. `test:frontend` chạy project `frontend` với `frontend/test/**/*.test.tsx`. `npm test` chạy cả hai project với coverage. `test:e2e` chạy Playwright với `e2e/**/*.spec.ts` và server riêng phục vụ frontend build và API. Setup cũ `test/frontend.test.ts` chạy trong project Node.

- [ ] Viết `frontend/test/login-smoke.test.tsx` mở form thật và assert `expect(screen.getByRole("button", { name: "Đăng nhập" })).toBeVisible()`. Viết `e2e/smoke.spec.ts` assert login page và response `GET /health` có `{ status: "ok" }` từ cùng origin. Kiểm chứng runner chạy tất cả suite nguồn và bản sao dưới `tmp/` nằm ngoài discovery.
- [ ] Chạy `npm run test:frontend -- frontend/test/login-smoke.test.tsx` và `npm run test:e2e -- e2e/smoke.spec.ts`. RED do project/runner hoặc setup còn thiếu. Sau khi runner hoạt động, mọi ca RED ở các task sau phải fail do hành vi thiếu.
- [ ] Chốt phê duyệt dependency lúc triển khai. Đề xuất `@testing-library/react`, `@testing-library/dom`, `@testing-library/user-event`, `@testing-library/jest-dom`, `jsdom` và `@playwright/test`. Cấu hình mapping file, nạp jest-dom matcher trong frontend setup, đưa component tests và E2E vào typecheck, giữ dependencies pinned. Test web server chỉ bind loopback, dùng DB tạm, seed tổng hợp và tắt model. Khi cần kiểm tra trên Node 26, tái hiện khác biệt Web Storage rồi stub rõ ràng tình huống “không có storage” với assertion hiện có. Cài browser nhị phân ở bước chuẩn bị môi trường sau khi được phép.
- [ ] Chạy hai smoke và đầy đủ `npm run check`, `npm run build`, `npm run test:e2e`. Kỳ vọng tất cả gate xanh trên Node 22, coverage giữ ngưỡng đã có.
- [ ] Commit `test: establish backend component and browser test projects`.

## Task A2 — Tài khoản, phiên đăng nhập và quản trị quyền

**Interface.** `POST /auth/sessions` nhận `{ username, password }`, trả `SessionProfile { id, role, displayName, expiresAt }` và cookie. `GET /auth/session` đọc cùng profile. `DELETE /auth/session` thu hồi phiên hiện tại. `GET/POST /admin/accounts` liệt kê và cấp tài khoản. `PATCH /admin/accounts/:accountId` sửa `role` hoặc `active`. `POST /admin/accounts/:accountId/revoke-sessions` thu hồi mọi phiên. Tài khoản mới nhận thông tin kích hoạt một lần, hết hạn sau 24 giờ. `POST /auth/activate` nhận `{ code, password }`. Phiên có hạn tuyệt đối 8 giờ, cookie `HttpOnly`, `Secure` dưới TLS và `SameSite=Lax`. Quan hệ role ↔ ID do server xác nhận.

- [ ] **Backend RED.** `test/identity-contract.test.ts` kiểm thử phiên tạo ở 08:00 UTC trả 200 tại 15:59:59, 401 tại 16:00:00. Kích hoạt lần hai bị từ chối. Thu hồi hoặc khóa làm phiên đang dùng trả 401. Ca `student_cannot_manage_accounts` assert 403 từ route admin. Ca thay role thu hồi phiên cũ và ghi audit, membership cũ giữ lịch sử. Test đăng nhập lỗi trả cùng kiểu 401 cho tên không tồn tại hoặc mật khẩu sai. Xác minh redirect mục tiêu chỉ nằm trong app.
- [ ] **Frontend RED.** `frontend/test/session-shell.test.tsx` assert refresh giữ session từ `GET /auth/session`, 401 chuyển về đăng nhập rồi quay lại deep link hợp lệ. `frontend/test/account-management.test.tsx` assert admin thấy nút **Thu hồi phiên**, có phản hồi thành công và không còn hiển thị lại mã kích hoạt sau khi đổi trang.
- [ ] Chạy hai test project theo file để thấy RED, rồi triển khai `SessionService` và `AccountManagementService` theo interface. Lưu hash mật khẩu bền vững bằng Node `scrypt` với salt và thông số được review, token ngẫu nhiên chỉ lưu digest. Unsafe request có cookie phải qua kiểm tra same-origin. Giới hạn lần đăng nhập và kích hoạt. Auth middleware trả `AuthenticatedUser` hiện có, middleware chính đọc identity server. Mã demo và access code cũ chỉ bật trong ngữ cảnh tương thích đã cấu hình, UI triển khai thật lấy role từ server.
- [ ] Chạy lại ca RED và `e2e/session.spec.ts` với hai browser contexts: admin thu hồi, tài khoản bị thu hồi reload về login. Commit `feat: add account activation sessions and admin controls`.

## Task A3 — Học kỳ, lớp và phạm vi quyền

**Interface.** `Term { id, name, status: "active" | "archived" }`. `ClassSummary { id, termId, name, status }`. `GET/POST /admin/terms`, `PATCH /admin/terms/:termId`, `POST /admin/classes`, `PATCH /admin/classes/:classId`, `PUT /admin/classes/:classId/ta/:accountId`, `DELETE /admin/classes/:classId/ta/:accountId`, `GET /classes`, `GET /classes/:classId`. Admin quản lý metadata lớp. TA chỉ lớp được gán, sinh viên chỉ lớp đã tham gia. Archived cho phép tra cứu lịch sử. Hành động làm thay đổi lớp bị chặn. Chặn archive còn lab chưa chốt hoặc còn khiếu nại mở/hạn khiếu nại chưa hết sau khi C kết nối readiness.

- [ ] **Backend RED.** `test/classes-contract.test.ts` dùng một lớp gán hai TA và một TA thuộc hai lớp. Assert `GET /classes` theo quyền. Truy cập mã lớp khác và mã không tồn tại trả cùng 404. List phân trang với 26 lớp trả 25 + 1, không lặp ID. `test/sqlite-migrations.test.ts` mở DB tạo bằng schema cũ, seed cùng ID `same-id` cho TA và sinh viên, nâng hai lần và assert hai membership đúng role, receipt và publication giữ nguyên. Hai request gán cùng TA chỉ tạo một membership, có audit cho thay đổi hiệu lực.
- [ ] **Frontend RED.** `frontend/test/class-management.test.tsx` kiểm tra tạo học kỳ/lớp, gán hai TA, chuyển học kỳ và tra lớp archived. Backend 409 khi archive được hiển thị trong ngữ cảnh lớp, dữ liệu form còn để chỉnh.
- [ ] Chạy hai test project theo file thấy RED. Triển khai `ClassManagementService`, migration và adapter. Backfill metadata từ `lab_class_members` và `labs.class_id`. Đặt lớp cũ dưới học kỳ “Đã nhập từ PA#3”. Giữ khóa legacy `(role, userId)`. Tài khoản mới liên kết legacy qua thao tác admin có audit, không tự cấp quyền chỉ vì trùng tên hiển thị. Dùng cùng dữ liệu membership cho Labs, Submissions và Reviews.
- [ ] Chạy GREEN và `e2e/class-administration.spec.ts` để admin tạo lớp, gán TA rồi TA thấy lớp qua context riêng. Commit `feat: add terms classes membership and audit`.

## Task A4 — Nhập thành viên và khung giao diện

**Interface.** `GET /classes/:classId/members`, `PUT/DELETE /classes/:classId/students/:accountId`, `POST /classes/:classId/roster-imports/preview` nhận `{ csv }`, trả `{ previewId, rows: [{ line, username, status }] }`, status là `ready | duplicate | unknown-account | invalid`. `POST /classes/:classId/roster-imports/:previewId/commit` áp dụng một transaction và trả `{ inserted, skipped }`. CSV UTF-8 có header `username`. Commit chỉ áp dụng preview không còn lỗi chặn. Dòng đã có trong lớp được bỏ qua và đếm rõ. Menu theo vai trò, bộ chọn lớp và breadcrumb lấy dữ liệu từ `GET /classes`.

- [ ] **Backend RED.** `test/roster-import.test.ts` nhập CSV UTF-8 BOM/CRLF, assert lỗi đúng số dòng cho tài khoản không thấy, báo username lặp trong cùng file và trạng thái thành viên đã có. Preview không đổi DB. Hủy quyền TA hoặc khóa tài khoản sau preview thì commit thất bại với đúng status, không ghi dở. Commit lại trả cùng kết quả. Test TA lớp khác và sinh viên truy cập bị chặn.
- [ ] **Frontend RED.** `frontend/test/roster-workspace.test.tsx` kiểm tra preview hiển thị lỗi theo dòng, không cho xác nhận khi có lỗi chặn, submit chỉ một lần trong khi pending. Bộ chọn lớp điều hướng đúng, trạng thái rỗng có hành động phù hợp với TA hoặc sinh viên. Bấm Back giữ lớp trên URL, truy cập lại deep link chọn đúng lớp.
- [ ] Chạy RED theo file. Triển khai import với dữ liệu preview gắn lớp/người tạo, ràng buộc duy nhất, tái kiểm tra dữ liệu ở commit. Mỗi dòng đã tồn tại hoặc tài khoản bị đổi xử lý theo giao thức nêu trên. Tạo sidebar theo vai trò và responsive menu, ô mở bằng mã cũ là lối phụ. Liên kết `#/classes/:classId` và giữ `#/labs/:labId`.
- [ ] Chạy GREEN, `e2e/roster-and-navigation.spec.ts` với admin → TA → sinh viên, test keyboard và 375/768/1440 px. Chạy gate đợt A. Commit `feat: add roster import and role workspaces`.
