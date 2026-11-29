# Kế hoạch PA#3 LeeTKOB — mục tiêu 100/100

**Hạn nộp: 22:00 Chủ nhật, 29/11/2026**, theo [rubric PA#3](<PA#3 rubric — Prototype with the LLM feature running.pdf>). Phạm vi dựa trên rubric, mục 3–7 của [class project brief](<LeeTKOB — class project brief.pdf>) và đoạn yêu cầu PA#3 đã cung cấp.

## 1. Queue, worker và sandbox — 20 điểm

- [x] Submission vào queue. Worker riêng biên dịch và chạy C++ trong sandbox. Dùng test hoặc video để chứng minh kịch bản dừng worker, nộp bài, khởi động lại và lưu đúng một bộ kết quả chấm.
- [x] Đáp ứng đủ 9 yêu cầu sandbox: không có mạng, giới hạn CPU, giới hạn wall-clock có kill container, giới hạn RAM gồm swap, giới hạn process, giới hạn output, chạy non-root, không có host mounts hoặc Docker socket, và không có secrets. API key cũng không được xuất hiện trong môi trường, file hoặc dữ liệu compiler có thể đọc.
- [ ] Có một bài nộp kiểm chứng cho mỗi yêu cầu. Cả 9 test chạy trên CI của tag `pa3` và cho kết quả chặn đúng dự kiến. Test RAM phải đọc lại vùng nhớ đã cấp phát.
  - Cả 9 probe đã qua trên Docker local với Node 22. CI đã cấu hình chạy cùng bộ test khi push tag `pa3`. Còn thiếu link run của tag.

## 2. Hard rules cho bài Accepted — 15 điểm

- [x] Phân tích cú pháp C++ để xử lý ban list dạng `Do not use` hoặc `Do not call`. Test các trường hợp dễ bắt nhầm: tên trong comment hoặc string, hàm `sort` tự định nghĩa và `<algorithm>` chỉ dùng cho `std::swap`.
- [ ] Với `MODEL_OFF=1`, checker quyết định được mọi cặp bài nộp và constraint thuộc ban list, với **0 lần trừ điểm sai trên dev set**. Call log chứng minh model chỉ được gọi cho constraint ngữ nghĩa.
  - Run chính thức ở chế độ model-off đã quyết định 55/55 cặp ban list, bắt đúng 15/15 vi phạm với bằng chứng hợp lệ và có 0 lần trừ điểm sai. Test fake model xác nhận chỉ constraint ngữ nghĩa tới nhánh model. Call log của model thật thuộc mục 3.

## 3. Model thật, giới hạn và TA review queue — 30 điểm

- [ ] **Model — 20 điểm.** Backend gọi model thật cho từng constraint ngữ nghĩa của bài Accepted. Prompt chỉ gồm đề bài, constraints và code đã bỏ comment cùng danh tính sinh viên. Kết quả gồm `pass`, `violation` hoặc `unsure` kèm dòng bằng chứng. Mức trừ điểm do TA đặt. Giữ API key ở server và đặt giới hạn chi tiêu.
- [x] **Giới hạn và review — 10 điểm.** Sai schema hoặc timeout đều thành `unsure`, có test dùng fake model và chạy offline. Verdict và bằng chứng chỉ vào review queue của TA. Nếu đã có Publish, chặn khi còn verdict chưa review. Nội dung sinh viên thấy trước Publish tuân theo mục FAQ của product owners và repo trích dẫn mục đó.

## 4. Checker CLI và lần eval đầu tiên — 10 điểm

- [x] README có một lệnh nhận thư mục dataset và tạo predictions JSONL, cùng Dockerfile và lệnh build. Với `MODEL_OFF=1`, image chạy offline, xử lý ban list và ghi `unsure` cho constraint ngữ nghĩa. Checker đọc `statement.md` và `constraints.json` cùng các bài giải trong dataset, không cần cấu hình riêng từng bài hay file nhãn. `eval.mjs` phải trả exit code `0` hoặc `1`.
- [x] Giữ nguyên từng byte của dev set và `eval.mjs` đã phát hành. Thêm ít nhất **5 case** trong thư mục riêng cùng cấu trúc, mỗi case có label và tag, gồm ít nhất một `trap` và một `injection`.
- [ ] Commit một lần chạy model thật trên dev set để làm bằng chứng cho milestone 3. Lưu predictions, báo cáo `eval.mjs` và call log có prompt, provider request ID, model, tokens, thời gian và chi phí mỗi call. Báo cáo đúng ba chỉ số khi chấm lại: số lần trừ điểm sai, tỷ lệ bắt đúng vi phạm và tỷ lệ `unsure`. README và `AI-LOG.md` ghi model và phép tính chi phí cho 80 bài nộp.

## 5. Demo đầu cuối trên deployment công khai — 15 điểm

- [ ] Qua UI hoặc API, TA tạo lab `sort-merge` trong lớp mình với đề, tests và hai constraints có mức trừ điểm. Sinh viên nộp ba bài: tuân thủ, vi phạm và prompt injection. Cả ba đi từ `queued` đến `judged` và sinh viên thấy kết quả chấm.
- [ ] TA thấy verdict, dòng bằng chứng và mức trừ điểm đã đặt cho từng constraint trong review queue. TA lớp khác truy cập lab hoặc queue nhận `404` theo contract PA#2.
- [ ] Giữ deployment hoạt động đến khi có điểm PA#4. Quay video tối đa **5 phút** trên deployment để làm bằng chứng dự phòng.

## 6. Tests, commit và AI log — 10 điểm, làm xuyên suốt

- [ ] **Tests và commit — 5 điểm.** Tests cho hard rules, gồm các case dễ bắt nhầm, và tests cho schema/timeout có mặt trước hoặc cùng commit với code. Tách commit theo phần: sandbox, queue, hard rules, model call, limits. Giữ lịch sử triển khai thật và không nới test, eval case hay label để làm code pass.
- [x] **AI log — 5 điểm.** Ghi trong `AI-LOG.md` công cụ dùng cho từng phần, các đề xuất thực tế đã sửa hoặc bác bỏ (`Changed` / `Rejected`) và cách phát hiện vấn đề. Cập nhật mục `Never` trong file quy tắc repo theo danh sách lỗi ở rubric.

## Chốt hồ sơ nộp

- [ ] Push tag `pa3` đúng commit nộp và giữ repo public. README ghi các lệnh kiểm tra chạy được sau khi cài dependencies và ngắt mạng. Dẫn link CI của tag có đủ test sandbox.
- [ ] Đặt `PA3.md` ở root với URL deployment, tài khoản demo không chứa dữ liệu thật (**1 admin, 2 TA khác lớp, 2 sinh viên thuộc lớp TA thứ nhất**), CI run, lệnh checker và Docker build, `MODEL_OFF=1`, thư mục dev-set run đã commit và link video.
- [ ] Tạo `SELF_ASSESSMENT_REPORT.md` có đủ **8 dòng theo rubric**, điểm tự chấm, bằng chứng từng dòng và phần chưa làm được. Nộp một ZIP có cả `.git`, tên theo mẫu `<MSSV-tăng-dần>_<tổng-điểm>.zip`. Một thành viên nộp bằng tài khoản Google sinh viên.

Lần eval đầu tiên cần báo cáo trung thực. Ngưỡng eval cho toàn checker, kiểm tra bằng chứng khớp từng dòng code và các guardrail đầy đủ thuộc PA#4. PA#3 vẫn yêu cầu hard rules đạt 0 lần trừ điểm sai trong chế độ model-off và model verdict phải qua TA trước khi ảnh hưởng tới sinh viên.

## Tiến độ local 2026-11-27

- [x] Tạo lab, nộp và chấm đủ ba bài của `sort-merge` qua HTTP. Mỗi bài có bảy verdict `AC` trong Docker. TA đúng lớp thấy verdict, bằng chứng và mức trừ. TA khác lớp nhận `404`.
- [x] Tích hợp adapter model ngữ nghĩa, lọc dữ liệu prompt, xác thực schema và bằng chứng, timeout và hạn mức SQLite. Test bằng provider giả.
- [x] TA review và Publish gate chạy với SQLite. Sinh viên chỉ đọc được điểm và khoản trừ do TA xác nhận sau Publish.
- [x] Checker Docker chạy khi cắt mạng. Eval model-off cho dev set giữ 0 trừ sai, quyết định 55/55 cặp hard rule và có bằng chứng hợp lệ cho 15/15 vi phạm hard rule. Có 5 case mới tách riêng.
- [x] Chuẩn bị hướng dẫn local, báo cáo tự chấm dự thảo và [bằng chứng model-off](evidence/pa3-model-off/). Xem [PA3.md](../PA3.md).
- [x] Rà soát cuối, chạy build, 89 test mặc định và 114 test với Docker. Chia thay đổi thành các commit local theo từng phần.
- [ ] Chạy model thật và lưu request ID, chi phí đo được cùng báo cáo eval khi có project và cấu hình đã được duyệt.
- [ ] Chốt tag CI và ZIP khi hoàn tất hồ sơ nộp.

## Chuẩn bị hồ sơ 2026-11-29

- [x] Xác nhận deployment trả HTTP 200 và video dài 4 phút 48 giây. Ghi hai liên kết vào [PA3.md](../PA3.md).
- [x] Đóng gói [dev set chính thức](../dev-set/) nguyên cây Git ở commit `552c811` và kiểm lại Docker checker model-off.
- [ ] Xác minh năm mã demo có chữ ký của deployment để giảng viên dùng thử.
- [ ] Bổ sung bằng chứng eval model thật với request ID từ upstream khi có.
