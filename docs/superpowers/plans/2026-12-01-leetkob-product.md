# LeeTKOB Product Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Vận hành trọn một học kỳ lab C++ với giao diện theo vai trò, kiểm định đề, chấm và duyệt có bằng chứng, công bố, khiếu nại và theo dõi vận hành.

**Architecture:** NestJS API và judging worker giữ hai entrypoint, dùng một SQLite local. Mỗi đợt bổ sung module theo feature, thêm dữ liệu đọc tối thiểu cho frontend và đưa tác vụ nặng vào worker. React dùng cùng origin, routing theo vai trò và HTTP client hiện có. Quyền và trạng thái lấy từ server.

**Tech Stack:** Node.js 22.12+, npm, strict TypeScript, NestJS/Express, React/Vite, SQLite, GCC C++17 trong Docker, Vitest. Đề xuất React Testing Library với jsdom cho component và Playwright cho end-to-end.

**Spec:** Roadmap sản phẩm được yêu cầu trong trao đổi ngày 01/12/2026 và được cụ thể hóa ở mục Phạm vi dưới đây. Nguồn nghiệp vụ gồm [class brief](<../../LeeTKOB — class project brief.pdf>), [kiến trúc](../../architecture.md), [contract hiện tại](../../contract/) và [FAQ của product owner](https://github.com/tkob-team/LeeTKOB-FAQ/blob/main/FAQ.md).

## Global Constraints

- Tuyến phát hành giữ Node.js 22.12+, C++17, SQLite local, React/Vite và NestJS/Express. Chỉ đánh giá đổi database hoặc tăng worker sau khi có benchmark và số liệu vận hành.
- Dùng static relative import có đuôi `.js` ở backend, tách presentation/application/domain/infrastructure, các adapter do entrypoint hoặc module composition cấp.
- Áp dụng RFC 9457, cùng `404` cho ID thiếu hoặc nằm ngoài phạm vi, phân quyền theo role và membership. Student trước Publish chỉ thấy judge verdict và verdict từng test. Sau Publish chỉ thấy điểm, khoản trừ đã xác nhận và thông tin khiếu nại của mình.
- Giữ submit idempotent theo student/lab, thời gian server, snapshot test và ràng buộc. Lần nộp cuối hợp lệ được tính dù verdict thấp hơn hoặc đang chờ. Giữ lease, reclaim và commit theo claim token.
- Publish một lần, sau deadline và qua human gate gồm mọi violation, unsure và mẫu pass ngẫu nhiên 10% làm tròn lên. Model chỉ đề xuất verdict và bằng chứng cho ràng buộc semantic. Duy trì hard rules, timeout, validate bằng chứng và ngân sách trước khi gọi model.
- C++ và phân tích cú pháp luôn trong sandbox đã giới hạn tài nguyên, không network/secret/host mount. Chỉ dùng tài khoản và dữ liệu tổng hợp để test. Tôn trọng [SECURITY.md](../../../SECURITY.md), gồm phê duyệt trước khi thêm dependency, sửa contract/fixture đã duyệt, dùng model thật, đổi GitHub state hoặc deploy.
- Các route, bảng, giá trị cố định và test mới là đề xuất thiết kế cho đợt triển khai. Contract đang có được giữ tương thích, mọi mở rộng contract theo quy trình review của repo.

## Review Focus

- **Học kỳ cũ và tài khoản cùng ID:** giữ bài nộp, quyền và phân biệt role khi nhập dữ liệu cũ (ca A3).
- **Hai lần nộp sát hạn và kết nối bị đứt:** retry nhận cùng receipt, lần mới nhất hợp lệ luôn được đánh dấu đúng (ca B4 và B5).
- **Sửa rubric lúc worker đang chạy:** đề xuất cũ không ghi đè revision đang dùng hoặc mở khóa Publish sớm (ca B3 và C3).
- **Hai TA cùng duyệt hoặc xử lý khiếu nại:** hiện phiên bản mới và tránh sinh hai khoản điều chỉnh (ca C2 và C5).
- **Khởi động lại worker, notifier hoặc API:** không mất receipt đã nhận, không nhân đôi quyết định, thông báo hoặc grade revision (ca D1, D3 và D5).

## Phạm vi và thứ tự phát hành

| Đợt | Giá trị sử dụng                                 | Phần triển khai và nghiệm thu                                                                                                                                                             |
| --- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | Admin và TA có thể chuẩn bị một lớp             | Test harness, phiên đăng nhập và quản lý tài khoản, học kỳ/lớp, phân công TA, danh sách thành viên/CSV và khung UI theo vai trò. [Kế hoạch A](2026-12-01-leetkob-foundation.md)           |
| B   | Sinh viên có thể tìm lab và nộp bài từ máy khác | Danh sách lab, kho đề, soạn và sao chép, preview, preflight trong sandbox, phiên bản rubric, đề và lịch sử bài nộp từ server. [Kế hoạch B](2026-12-01-leetkob-labs-and-submissions.md)    |
| C   | TA có thể chốt và giải thích điểm của một lớp   | Tổng quan việc cần duyệt, danh sách bài, phân công, quyết định có version, Publish, sổ điểm/CSV, khiếu nại và nhật ký điều chỉnh. [Kế hoạch C](2026-12-01-leetkob-grading-and-appeals.md) |
| D   | Một đội có thể vận hành nhiều lớp xuyên học kỳ  | Thông báo/lịch, logs/metrics/traces, ngân sách và eval, thử tải 80 lượt nộp, sao lưu/khôi phục, cảnh báo và incident report. [Kế hoạch D](2026-12-01-leetkob-operations.md)               |

A → B → C → D cho bản phát hành. Có thể chuẩn bị công cụ eval và benchmark ngay sau A1, riêng thông báo điểm và khiếu nại dùng event của C. Ưu tiên pilot A + B + C trước khi nhập nhiều lớp. Bộ trang gồm các mục chung cho sinh viên, TA, quản trị và vận hành. Tab trong cùng một lab được dùng cho các thao tác liền mạch và có URL trực tiếp khi cần quay lại.

### Kiểm đủ chức năng trước nghiệm thu

| Nhóm tính năng đã đề xuất                                            | Task sở hữu        |
| -------------------------------------------------------------------- | ------------------ |
| Tài khoản, phiên hết hạn và thu hồi, vai trò, nhật ký quyền          | A2                 |
| Học kỳ, lớp, nhiều TA, roster và nhập CSV có preview                 | A3–A4              |
| Sidebar, bộ chọn lớp, breadcrumb, layout responsive                  | A4, B5, C2         |
| Lab theo lớp, lọc/tìm, nháp, kho mẫu, nhập thư mục và sao chép       | B1                 |
| Xem trước như sinh viên, đáp án chuẩn, mẫu sai, cảnh báo bộ test yếu | B1–B2              |
| Phiên bản rubric, diff và soát lại                                   | B3                 |
| Dán/tải C++, verdict, lịch sử liên thiết bị và bài được tính         | B4–B5              |
| Tổng quan TA, bài nộp của lớp, tiến độ nộp và lần nộp cũ             | C1                 |
| Duyệt theo bộ lọc, phân công, dòng bằng chứng và lưu/chuyển mục      | C2                 |
| Điều kiện Publish, điểm có thể giải thích và sổ điểm CSV             | C3–C4              |
| Khiếu nại từng khoản, quyết định của TA và lịch sử điểm              | C5                 |
| Trang chủ sinh viên, lab sắp hạn, lịch theo lớp, thông báo có link   | A4, B1, B4, C4, D1 |
| Queue/worker, retry, chi phí theo lab, log/trace và cảnh báo         | D2                 |
| Đo tải 80 lượt nộp, kết quả eval theo phiên bản, sao lưu và incident | D3–D5              |

## Quyết định chung để các đợt ghép được

- **Dữ liệu API.** Dùng JSON với timestamps ISO 8601 UTC. List trả `Page<T> = { items: T[]; nextCursor: string | null }`, giới hạn 25 mặc định, tối đa 100, sắp xếp theo trường chuyên biệt và ID làm khóa phụ. DTO theo vai trò dùng allowlist. Metadata phân trang luôn nằm trong cùng phạm vi truy cập. Vẫn giữ hash routes để tránh xung đột API cùng origin.
- **Migration.** Thêm schema theo phiên bản trên DB thử nghiệm từ mô hình PA#3. Kiểm thử chạy migration hai lần và mở bằng API/worker trên cùng file. Giữ ID, thời gian, receipt, membership và dữ liệu điểm hiện có. Bản sao SQLite dùng API backup nhất quán với WAL, quyền đọc hạn chế, kiểm tra restore trước khi chạy migration thật.
- **Thiết kế UI.** Sidebar và bộ chọn lớp dùng chung. Trang danh sách dùng lọc/phân trang. Workspace soạn, nộp và duyệt có bố cục hai vùng ở desktop, chuyển tab hoặc xếp dọc ở mobile. Dùng status có chữ, focus rõ, nhãn form, empty/loading/error/success, định dạng vi-VN và cùng múi giờ hiển thị. Test ba mốc 375, 768 và 1440 px ở luồng chính.
- **Quản trị dữ liệu.** Nhật ký ghi người, hành động, đối tượng, thời gian và lý do cần thiết. Role quản trị vận hành xem số liệu tổng hợp. Quyền đọc mã nguồn, bằng chứng và điểm vẫn theo lớp hoặc chủ sở hữu. Chức năng audit và telemetry dùng DTO riêng, không đưa source hoặc credential vào log/trace.
- **Mốc đo.** Số throughput và thời gian được đo trên máy tham chiếu, có cấu hình và commit kèm theo. 80 lượt nộp là mục tiêu bắt buộc của brief. Mục tiêu nội bộ đề xuất cho pilot là p95 nhận receipt ≤ 2 giây, được chốt cùng môi trường trước khi dùng làm gate.

## Chiến lược test và lệnh

| Tầng                       | Vị trí                                                    | Tiêu chí                                                                                                                                                                                                             |
| -------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend domain/application | `test/*.test.ts` với Vitest Node                          | Quy tắc thời gian, quyền, chuyển trạng thái, giới hạn và idempotency, đồng hồ cố định và provider giả.                                                                                                               |
| Backend HTTP/persistence   | `test/*.test.ts` với `test/helpers/app.ts`                | Nest thật, SQLite tạm, kiểm tra status/problem body, projection, migration, hiệu ứng ghi và request đồng thời.                                                                                                       |
| Frontend unit/component    | `test/frontend.test.ts` và `frontend/test/*.test.tsx`     | Unit cho parse/request. React Testing Library kiểm tra thao tác nhìn thấy được, focus, lỗi và retry. jsdom chỉ áp dụng cho component tests. Mock tại HTTP, kiểm chứng dữ liệu render và thao tác thực của component. |
| Browser E2E                | `e2e/*.spec.ts` với Playwright                            | React build + Nest thật và DB riêng, context tách biệt theo vai trò, worker xác định trước trên suite thường. Suite riêng chạy worker Docker thật. Dùng locator theo role/label và web-first assertions.             |
| Hệ thống                   | `JUDGE_SANDBOX_TEST=1 npm test`, benchmark, restore, eval | Test sandbox hiện có, preload 80 request hợp lệ chỉ vào local/staging được phép với dữ liệu tổng hợp, đo kết quả queue và phục hồi.                                                                                  |

Tài liệu công cụ đã đối chiếu. [Vitest environments](https://vitest.dev/guide/environment.html) · [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/) · [Playwright web server](https://playwright.dev/docs/test-webserver)

Sau A1, `npm run test:backend -- test/<file>.test.ts`, `npm run test:frontend -- frontend/test/<file>.test.tsx` và `npm run test:e2e -- e2e/<file>.spec.ts` là lệnh theo task. Có thể thêm `-t 'tên ca'` cho RED/GREEN. `npm test` là gate coverage gồm backend, frontend unit/component. `npm run test:e2e` là gate trình duyệt riêng. Từ A1 giữ ngưỡng hiện tại 90% lines/statements/functions, 85% branches. Chạy lint, format, typecheck và build trước khi chốt mỗi đợt. Chạy lại Docker khi đổi worker hoặc sandbox.

## Quy trình triển khai

- [ ] Review thiết kế và danh sách contract đề xuất trước khi sửa các contract đã được review. Khi tới A1, chốt bộ dependency test và môi trường trình duyệt với chủ repo.
- [ ] Mỗi task có commit riêng. Viết assertion trước, chạy RED và xác nhận sai đúng hành vi cần thêm, triển khai phần tối thiểu, chạy GREEN, sau đó chạy gate của đợt. Ghi bằng chứng và thay đổi/rejected suggestion vào [AI-LOG.md](../../../AI-LOG.md) khi triển khai.
- [ ] Trước phát hành, một người rà lại quyền trực tiếp qua API và kiểm tra E2E luồng tương ứng, xác nhận có thể sao lưu/khôi phục và đối chiếu số liệu quan sát.

Kế hoạch giả định phiên local bằng cookie và một role chính cho mỗi tài khoản, chữ ký mã truy cập cũ dành cho ngữ cảnh tương thích được cấu hình rõ, phân công TA theo lớp, và sửa điểm ứng với khoản trừ qua khiếu nại. Tách triển khai thành bốn đợt để có bản dùng được sau từng phần. Khi bắt đầu viết code, ưu tiên chạy từng task theo thứ tự vì các module cùng dùng quyền theo lớp và trạng thái lab.

## Kết quả triển khai local

| Đợt | Luồng đã kiểm chứng                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| A   | Đăng nhập, thu hồi phiên, tạo lớp, phân công TA và nhập roster qua các phiên trình duyệt tách riêng.                                             |
| B   | Nháp riêng tư, cảnh báo preflight, mở lab với retry, nộp C++ và đọc lịch sử từ trình duyệt thứ hai. Ca nộp bài cũng chạy qua worker Docker thực. |
| C   | Hai TA gửi quyết định trên cùng phiên bản, kiểm tra điều kiện Publish, khiếu nại từng khoản trừ và tải CSV kèm điểm mới.                         |
| D   | Thông báo và deeplink, phân quyền dashboard khôi phục, tải 80 lượt nộp, đánh giá offline hai bộ dữ liệu và sao lưu SQLite.                       |

Gate local trên Node 22.23.5 gồm lint, format, typecheck và build. Suite Vitest
offline chạy 363 ca qua và 47 ca Docker được kích hoạt ở lần chạy riêng. Suite
Docker qua đủ 410 ca. Coverage offline đạt 92.93% lines và 85.17% branches,
đạt cả bốn ngưỡng hiện tại. Chromium qua bảy luồng, gồm biến thể dùng worker
thật cho bài C++.

Eval offline có 0 khoản trừ sai trên hai bộ dữ liệu. Recall đạt 40.5% ở dev-set,
42.9% ở eval-cases, unsure lần lượt 46.1% và 50.0%. Bước bật model thật,
chạy CI từ nhánh remote và diễn tập staging vẫn cần một quyết định phát hành
riêng. [Kết quả eval](../../operations/eval.md) · [Báo cáo tải](../../operations/load-test.md) · [Diễn tập khôi phục](../../operations/recovery-drill.md)
