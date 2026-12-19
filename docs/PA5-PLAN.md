# PA#5 · Phân công nhóm

Hạn nộp 22:00 ngày 23/12/2026 (giờ Việt Nam). Giữ HTTPS và đúng SHA của tag pa5 trong suốt 24–30/12 tới 22:00. Các mốc bên dưới là kế hoạch nội bộ. Mỗi người làm trên nhánh riêng từ main, gửi bằng chứng và mục AI-LOG cho Gia An khi tích hợp.

## Ngô Gia An · 23120205 · codex/pa5-release

- C1 (10) và C5 (20). Thêm GET /version, đối chiếu SHA với tag, cấu hình HTTPS, hướng dẫn deploy, sao lưu và rollback. Viết post-mortem bảy mục từ lần diễn tập CI có bằng chứng, thêm test phát hiện lỗi.
- Tổng hợp C6 (10 điểm chung), PA5.md và SELF_ASSESSMENT_REPORT.md. Chuẩn bị tài khoản chấm riêng cho admin, TA, hai sinh viên, tài khoản tải và quyền xem giám sát. Chỉ ghi thông tin đăng nhập vào ACCESS.md ngoài Git.
- 20/12 bàn giao endpoint và runbook. Ngày 22/12 phối hợp chạy tải, kiểm tra đăng nhập và đối chiếu SHA. Ngày 23/12 phát hành, đóng gói và theo dõi đến hết cửa sổ chấm.

## Nguyễn Bảo An · 23120207 · feat/pa5-product-load

- C2 (20). Kiểm tra màn hình và API đã có trong frontend/src, backend/src/{appeals,grades,reviews,submissions}. Đối chiếu FAQ chính thức và gửi link từng mục. Test TA tạo lab có test và hai loại ràng buộc kèm điểm trừ, hai SV nộp bài, tự cập nhật queued tới kết quả, từ chối khiếu nại sớm, review rồi Publish, xem điểm và mức trừ, bác có lý do, mở lại nếu FAQ cho phép, chấp nhận có lịch sử người/giờ/lý do và cập nhật điểm. Kiểm tra từ chối khiếu nại chéo đúng lỗi hợp đồng.
- C4 (20). Tận dụng scripts/load-submissions.mjs, tách client vào load/ với Dockerfile. Chỉ cần URL và thông tin đăng nhập, không mount, không truy cập DB. Chuẩn bị 80 tài khoản riêng và lab còn hạn cho lần chấm lại. Đăng nhập trước, gửi mỗi người một bài trong 10 giây vào cùng lab, giữ key khi retry 429. Giữ sandbox đầy đủ. Mục tiêu 80/80 final dưới 15 phút, không trùng, không 5xx.
- 20/12 thống nhất cách đếm trùng và chi phí theo lab với Đạt. 21/12 giao lệnh Docker và test offline. 22/12 ghi load/RESULT.md có thời gian, URL, SHA, stdout, accepted/final, lỗi theo status, trùng, p50/p95 tới kết quả, thời gian cạn hàng đợi, số bài qua model, chi phí và cap, ảnh dashboard lúc chạy, nút thắt đầu tiên, link commit cải thiện và kết quả chạy lại. Sau tag quay liên tục sáu bước trên HTTPS tối đa 10 phút.

## Trương Nhật Đạt · 23120231 · feat/pa5-observability

- C3 (20). Nối submission ID từ HTTP qua SQLite, worker, sandbox, hard rule, từng lần gọi model tới lưu verdict. Log có level/time/service/id. Trace có thời lượng từng bước và model, token hoặc chi phí. Không ghi prompt, mã nguồn, danh tính hay khóa.
- Dashboard có request rate/lỗi, độ sâu và tuổi job cũ nhất, thời gian judge, số lần gọi model, độ trễ, lỗi, timeout, tỷ lệ unsure, chi phí/cap theo lab. Cung cấp quyền chỉ đọc. Cung cấp số liệu theo lần chạy để Bảo An đối chiếu cả bài trùng và chi phí.
- 20/12 chốt giao diện số liệu với Bảo An. 21/12 giao URL, truy vấn theo ID và cảnh báo theo SLO trong PA5.md. 22/12 lưu một lần cảnh báo thật hoặc diễn tập có giờ khớp log, ảnh dashboard lúc chạy tải, tên model thực tế và số tiền đo được của một lab cho AI-LOG.

## Chốt bản nộp

- Cả ba ghi Changed / Rejected và phép kiểm tra thực tế từng phần. Gia An kiểm tra lại sáu dòng điểm và bằng chứng, ghi phần chưa đạt. Không dùng điểm PA#4.
- Trước 18:00 ngày 23/12 dành sẵn URL video để đưa vào PA5.md trước khi tag. Sau khi duyệt, đẩy tag pa5 lên repo public, deploy đúng tag, quay rồi đặt video vào URL đã dành. Kiểm tra bằng trình duyệt chưa đăng nhập.
- Trước 21:00 đóng gói từ clone sạch gồm .git và ACCESS.md ngoài Git, loại mọi secret khác. Tên 23120205-23120207-23120231\_<total>.zip khớp tổng tự chấm. Một người nộp bằng email MSSV @student.hcmus.edu.vn. Trễ tới 2 giờ mất 20%, trên 2 tới 24 giờ mất 50%, quá 24 giờ không nhận.
