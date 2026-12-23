# PA#5 · Phân công nhóm

Hạn nộp 22:00 ngày 23/12/2026 (giờ Việt Nam). Giữ HTTPS và đúng SHA của tag pa5 trong suốt 24–30/12 tới 22:00. Các mốc bên dưới là kế hoạch nội bộ. Mỗi người làm trên nhánh riêng từ main, gửi bằng chứng và mục AI-LOG cho Nhật Đạt khi tích hợp.

## Bàn giao lúc 00:17 ngày 23/12/2026 (giờ Việt Nam)

**Link gửi nhóm và người chấm** — [https://leetkob.judge-labs.workers.dev/](https://leetkob.judge-labs.workers.dev/). [Health](https://leetkob.judge-labs.workers.dev/health) và [version](https://leetkob.judge-labs.workers.dev/version) đã xác nhận bản chạy thử `0845aa0`. Đây là SHA trước khi chốt tag. [Hướng dẫn triển khai và khôi phục](../PA5.md#deploy-and-verify) ghi cách kiểm tra lại khi phát hành.

| Phần | Đã kiểm tra                                                                                                                                                       | Việc còn lại                                                                                                 |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| C1   | Đăng nhập admin, TA, hai sinh viên và viewer trên HTTPS. EC2 chạy hai worker dùng OpenCode Go.                                                                    | Gia An bàn giao quyền truy cập riêng, triển khai đúng tag và xác minh SHA.                                   |
| C2   | [Hai sinh viên, công bố điểm và phúc khảo](evidence/pa5-c2.json). Điểm A từ 5 lên 8 sau lần chấp nhận, B giữ 10.                                                  | Bảo An chuẩn bị URL video trước khi chốt tag, quay sau khi triển khai tag.                                   |
| C3   | [Dashboard, cảnh báo mở và đóng cùng log](../PA5.md#operations-and-load).                                                                                         | Nhật Đạt ghi rõ cả hai lần tải đều hụt SLO 95% trong 60 giây.                                                |
| C4   | [Hai lượt tải công khai](../load/RESULT.md) đều đạt 80/80 AC trong 15 phút, không trùng, không lỗi HTTP. Thời gian xử lý giảm từ 341,608 giây xuống 190,125 giây. | Giữ riêng nhóm 80 tài khoản chưa sử dụng cho giảng viên chạy lại.                                            |
| C5   | [Post-mortem và kiểm tra hồi quy](postmortem/2026-12-01-semantic-recall.md).                                                                                      | Đã có bằng chứng.                                                                                            |
| C6   | [Nhật ký AI](../AI-LOG.md#pa5-ai-log) đã bổ sung chi phí, kết quả đo và lỗi phát hiện khi kiểm tra.                                                               | Nhật Đạt rà soát và chốt điểm từng mục cùng tổng điểm trong [bản tự đánh giá](../SELF_ASSESSMENT_REPORT.md). |

**Thứ tự còn lại**

1. Gia An bàn giao riêng thông tin chấm, quyền viewer và tài khoản chạy lại cho Nhật Đạt. Bảo An gửi URL dành cho video. Nhật Đạt hoàn thiện tài liệu trên `main`, kiểm tra liên kết và xác nhận commit được phép gắn tag.
2. Gia An tạo và đẩy tag `pa5` theo xác nhận của Nhật Đạt, triển khai đúng tag, đối chiếu SHA, kiểm tra lại tài khoản và duy trì dịch vụ đến 22:00 ngày 30/12.
3. Bảo An quay một mạch tối đa 10 phút trên bản đã gắn tag theo [kịch bản sáu bước](../PA5.md#walkthrough-and-faq). Nhật Đạt kiểm tra video bằng trình duyệt chưa đăng nhập. Tối 23/12 nhóm quyết định giữ [video đã quay trước tag](../PA5.md#walkthrough-and-faq), dài 14 phút 6 giây, và hạ điểm tự đánh giá C2.
4. Nhật Đạt tạo ZIP từ tag với `.git` và `ACCESS.md` riêng, đối chiếu tổng điểm và nộp trước hạn. Không đưa thông tin đăng nhập hoặc khóa model vào Git.

**Lưu ý khi tích hợp** — `main` yêu cầu `quality-gate` và `constraint-eval`. Demo mới dùng DeepSeek V4.1 Flash qua OpenCode Go trên cả hai worker. CI dùng GLM-5.3-Flash qua Go với secret riêng trong GitHub Actions. Số liệu tải ngày 22/12 được đo bằng GLM. Giữ 9Router trên EC2 ở trạng thái tắt. Kiểm tra kết quả của cả hai job trên đúng commit trước khi chốt.

## Ngô Gia An · 23120205 · codex/pa5-release

- C1 (10) và C5 (20). Thêm GET /version, đối chiếu SHA với tag, cấu hình HTTPS, hướng dẫn deploy, sao lưu và rollback. Viết post-mortem bảy mục từ lần diễn tập CI có bằng chứng, thêm test phát hiện lỗi.
- 20/12 bàn giao endpoint và runbook. Ngày 22/12 kiểm tra đăng nhập bằng tài khoản chấm riêng cho admin, TA và hai sinh viên, phối hợp chạy tải và chuyển thông tin truy cập cho Nhật Đạt qua kênh riêng. Ngày 23/12 đẩy tag pa5 sau khi Nhật Đạt xác nhận bản nộp, deploy đúng tag, đối chiếu SHA và duy trì server đến hết cửa sổ chấm.

## Nguyễn Bảo An · 23120207 · feat/pa5-product-load

- C2 (20). Kiểm tra màn hình và API đã có trong frontend/src, backend/src/{appeals,grades,reviews,submissions}. Đối chiếu FAQ chính thức và gửi link từng mục. Test TA tạo lab có test và hai loại ràng buộc kèm điểm trừ, hai SV nộp bài, tự cập nhật queued tới kết quả, từ chối khiếu nại sớm, review rồi Publish, xem điểm và mức trừ, bác có lý do, mở lại nếu FAQ cho phép, chấp nhận có lịch sử người/giờ/lý do và cập nhật điểm. Kiểm tra từ chối khiếu nại chéo đúng lỗi hợp đồng.
- C4 (20). Tận dụng scripts/load-submissions.mjs, tách client vào load/ với Dockerfile. Chỉ cần URL và thông tin đăng nhập, không mount, không truy cập DB. Chuẩn bị 80 tài khoản riêng và lab còn hạn cho lần chấm lại. Đăng nhập trước, gửi mỗi người một bài trong 10 giây vào cùng lab, giữ key khi retry 429. Giữ sandbox đầy đủ. Mục tiêu 80/80 final dưới 15 phút, không trùng, không 5xx.
- 20/12 thống nhất cách đếm trùng và chi phí theo lab với Đạt. 21/12 giao lệnh Docker và test offline. 22/12 ghi load/RESULT.md có thời gian, URL, SHA, stdout, accepted/final, lỗi theo status, trùng, p50/p95 tới kết quả, thời gian cạn hàng đợi, số bài qua model, chi phí và cap, ảnh dashboard lúc chạy, nút thắt đầu tiên, link commit cải thiện và kết quả chạy lại. Sau tag quay liên tục sáu bước trên HTTPS tối đa 10 phút.

## Trương Nhật Đạt · 23120231 · feat/pa5-observability

- C3 (20). Nối submission ID từ HTTP qua SQLite, worker, sandbox, hard rule, từng lần gọi model tới lưu verdict. Log có level/time/service/id. Trace có thời lượng từng bước và model, token hoặc chi phí. Không ghi prompt, mã nguồn, danh tính hay khóa.
- Dashboard có request rate/lỗi, độ sâu và tuổi job cũ nhất, thời gian judge, số lần gọi model, độ trễ, lỗi, timeout, tỷ lệ unsure, chi phí/cap theo lab. Cung cấp quyền chỉ đọc. Cung cấp số liệu theo lần chạy để Bảo An đối chiếu cả bài trùng và chi phí.
- 20/12 chốt giao diện số liệu với Bảo An. 21/12 giao URL, truy vấn theo ID và cảnh báo theo SLO trong PA5.md. 22/12 lưu một lần cảnh báo thật hoặc diễn tập có giờ khớp log, ảnh dashboard lúc chạy tải, tên model thực tế và số tiền đo được của một lab cho AI-LOG.
- Phụ trách tổng hợp bài nộp. Thu bằng chứng và mục Changed / Rejected kèm cách kiểm tra từ cả ba thành viên cho C6 (10 điểm chung). Hoàn thiện AI-LOG.md, PA5.md và SELF_ASSESSMENT_REPORT.md. Ghi đủ sáu tiêu chí, điểm, bằng chứng, tổng điểm và phần chưa đạt của PA#5.

## Chốt bản nộp ngày 23/12 · Nhật Đạt phụ trách

1. Trước 18:00, Nhật Đạt nhận URL và hướng dẫn vận hành từ Gia An, FAQ, lệnh Docker, load/RESULT.md và URL dành sẵn cho video từ Bảo An. Đạt bổ sung dashboard, SLO, cảnh báo và chi phí đo được, kiểm tra các liên kết rồi báo Gia An tạo tag.
2. Sau khi Gia An deploy đúng tag, Bảo An quay video và đưa lên URL đã dành. Nhật Đạt kiểm tra khả năng xem video khi chưa đăng nhập.
3. Nhật Đạt tổng hợp thông tin đăng nhập chấm từ Gia An, tài khoản chạy tải từ Bảo An và quyền chỉ đọc dashboard vào ACCESS.md. Chỉ đưa file này vào ZIP, tuyệt đối không commit.
4. Trước 21:00, Nhật Đạt đóng gói từ clone sạch tại tag pa5, kiểm tra có .git và ACCESS.md, loại các secret khác. Đặt tên `23120205-23120207-23120231_<total>.zip` với tổng điểm khớp báo cáo và nộp một lần bằng tài khoản sinh viên của mình. Trễ tới 2 giờ mất 20%, trên 2 tới 24 giờ mất 50%, quá 24 giờ không nhận.
   Chạy `node scripts/package-submission.mjs --access <đường dẫn ACCESS.md riêng>`. Lệnh này clone tag pa5 từ origin, dừng lại nếu repo có secret hoặc file cấm, nếu ACCESS.md còn TODO hay chỗ trống, hoặc nếu SELF_ASSESSMENT_REPORT.md chưa có tổng điểm bằng số, rồi tạo ZIP đúng tên và kiểm tra trong ZIP có .git và ACCESS.md.
