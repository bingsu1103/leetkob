# LeeTKOB · Kế hoạch triển khai tính năng web

| Thành viên                 | Nhóm tính năng                 | Phạm vi phụ trách                                      |
| -------------------------- | ------------------------------ | ------------------------------------------------------ |
| Ngô Gia An · 23120205      | WEB-01, WEB-02, WEB-03, WEB-15 | Đăng nhập, hồ sơ, điều hướng và lịch hoạt động cá nhân |
| Nguyễn Bảo An · 23120207   | WEB-05, WEB-06, WEB-07         | Tạo lab, trình bày đề, tiến độ theo độ khó và làm bài  |
| Trương Nhật Đạt · 23120231 | WEB-04, WEB-08                 | Quản trị tài khoản, lớp học và tiến độ theo lớp        |

## Ngô Gia An · Tài khoản và hoạt động cá nhân

### WEB-01 · Đăng nhập và kích hoạt tài khoản

- [ ] Giải thích khi nào dùng tên đăng nhập và mật khẩu, mã kích hoạt hoặc mã truy cập PA#3.
- [ ] Hướng dẫn người mới dùng mã kích hoạt để đặt mật khẩu lần đầu. Hiển thị yêu cầu từ 12 đến 128 ký tự.
- [ ] Thêm nút hiện và ẩn mật khẩu ở cả màn hình đăng nhập và kích hoạt.
- [ ] Thêm mục “Quên mật khẩu?” hướng dẫn liên hệ quản trị viên. Hiển thị hướng dẫn tương tự cho người chưa được cấp tài khoản.
- [ ] Xóa lỗi cũ và ẩn lại mật khẩu khi chuyển cách đăng nhập. Báo lỗi chung khi thông tin sai và hướng dẫn chờ khi thử quá nhiều lần.

### WEB-02 · Menu tài khoản và hồ sơ cá nhân

- [ ] Hiển thị tên và vai trò trên thanh đầu trang. Thêm menu “Hồ sơ của tôi” và “Đăng xuất”.
- [ ] Cho phép mở menu bằng bàn phím, đóng bằng Escape và đưa con trỏ về nút mở menu.
- [ ] Tạo trang hồ sơ chỉ đọc, hiển thị tên, vai trò và các lớp mà sinh viên hoặc trợ giảng được phép truy cập.
- [ ] Với tài khoản demo, chỉ hiển thị tên đại diện và vai trò. Giữ kín mã truy cập.
- [ ] Xóa thông tin hồ sơ và danh sách lớp của người dùng cũ khi đăng xuất hoặc đổi tài khoản.

### WEB-03 · Điều hướng và xử lý phiên đăng nhập

- [ ] Đánh dấu mục đang mở trên thanh điều hướng, kể cả khi người dùng ở trang con.
- [ ] Thêm đường dẫn từ lab về lớp tương ứng khi người dùng có quyền xem lớp.
- [ ] Hiển thị trang 404 cho đường dẫn không hợp lệ, kèm nút về trang chủ theo vai trò.
- [ ] Khi phiên hết hạn, đưa người dùng về màn hình đăng nhập và giải thích lý do. Giữ phiên khi chỉ mất kết nối mạng.
- [ ] Phân biệt trường hợp chưa có lớp với lỗi tải danh sách lớp. Thêm nút “Thử lại” khi tải lỗi.

### WEB-15 · Lịch hoạt động nộp bài (Submission Heatmap)

- [ ] Thêm lịch vào hồ sơ sinh viên. Mỗi cột là một tuần, mỗi ô là một ngày từ thứ Hai đến Chủ nhật.
- [ ] Cho chọn 3, 6 hoặc 12 tháng gần nhất, mặc định 3 tháng. Cho phép cuộn ngang trên điện thoại.
- [ ] Tô màu theo bốn mức gồm 0, 1–2, 3–5 và từ 6 lần nộp mỗi ngày. Hiển thị ngày và số lần nộp khi rê chuột, chạm hoặc dùng bàn phím.
- [ ] Đếm từng lần nộp của chính sinh viên theo giờ Việt Nam, kể cả những lần chưa đạt AC. Mỗi mã bài nộp chỉ được đếm một lần.
- [ ] Hiển thị tổng số lần nộp, số ngày có hoạt động và chuỗi ngày nộp bài dài nhất trong khoảng đã chọn.
- [ ] Hiển thị chuỗi ngày nộp bài liên tiếp hiện tại. Nếu hôm nay chưa nộp, tính đến hôm qua. Nếu cả hai ngày đều trống, hiển thị 0.
- [ ] Hiển thị riêng trạng thái đang tải, chưa có bài và tải lỗi. Báo số lần nộp thiếu thời gian hợp lệ để người dùng biết vì sao chúng không xuất hiện trên lịch.

## Nguyễn Bảo An · Tạo lab và làm bài

### WEB-05 · Chọn lớp và quản lý bản nháp lab

- [x] Khi trợ giảng chọn “Tạo lab” từ thanh bên, cho chọn lớp phụ trách theo tên và mã lớp. Bỏ lớp demo được điền sẵn.
- [x] Khi tạo lab từ một lớp cụ thể, tự chọn lớp đó và mở thẳng biểu mẫu soạn đề.
- [x] Hiển thị hướng dẫn liên hệ quản trị viên khi chưa được phân công lớp và nút “Thử lại” khi tải danh sách lỗi.
- [x] Cho phép lưu nháp, xem trước và mở nhận bài từ cả hai lối vào. Hiển thị cố định lớp đã chọn khi sửa nháp.
- [x] Cảnh báo trước khi rời biểu mẫu có thay đổi chưa lưu. Chỉ cho trợ giảng phụ trách lớp xem và sửa nháp.

### WEB-06 · Trình bày đề, phân loại và theo dõi tiến độ theo độ khó

- [x] Hiển thị Markdown thống nhất ở bản xem trước của trợ giảng và trang làm bài của sinh viên. Hỗ trợ tiêu đề, danh sách, mã trong dòng và khối mã cho ví dụ Input/Output.
- [x] Giữ xuống dòng và khoảng trắng của đề văn bản thường. Hiện “Chưa có mô tả đề bài” khi đề trống.
- [x] Cho trợ giảng chọn độ khó Easy, Medium hoặc Hard khi soạn hoặc nhập đề. Hiển thị “Chưa phân loại” nếu bỏ trống.
- [x] Cho phép gắn nhiều chủ đề cho một lab, tự bỏ khoảng trắng thừa và chủ đề trùng.
- [x] Lưu độ khó và chủ đề dưới dạng thông tin tùy chọn của lab, tách khỏi tệp đề gốc và quy tắc chấm điểm.
- [x] Cho tìm bài theo tiêu đề và kết hợp bộ lọc độ khó, chủ đề, trạng thái và hạn nộp trong lớp.
- [x] Trên danh sách lab, hiển thị số bài đạt AC trên tổng số bài được giao của từng nhóm độ khó, kể cả nhóm chưa phân loại. Tính theo lần nộp được hệ thống chọn cho mỗi lab trong toàn lớp.

### WEB-07 · Lưu nháp code, theo dõi hạn nộp và xem kết quả

- [x] Tự lưu code trong tab hiện tại sau khoảng một giây ngừng gõ và khi rời trang làm bài. Tách bản nháp theo tài khoản và lab.
- [x] Khôi phục code khi tải lại trang và hiển thị thời điểm lưu gần nhất. Xóa nháp khi người dùng xóa hết code, đăng xuất, đổi tài khoản hoặc hết phiên.
- [x] Hỏi trước khi ghi đè code bằng tệp .cpp. Giữ nội dung cũ nếu người dùng hủy hoặc không đọc được tệp.
- [x] Cảnh báo khi trình duyệt không lưu được nháp và vẫn cho phép nộp bài. Khôi phục nháp không tự động gửi bài.
- [x] Hiển thị hạn nộp và đồng hồ đếm ngược. Nhắc sinh viên rằng lần nộp hợp lệ cuối cùng trước hạn được tính kể cả khi chưa AC.
- [x] Hiển thị kết quả tổng và trạng thái từng test, giữ kín dữ liệu kiểm thử. Phân biệt kết quả AC với điểm chính thức sau công bố.

## Trương Nhật Đạt · Quản trị và tiến độ theo lớp

### WEB-04 · Xác nhận thao tác và phản hồi trên trang quản trị

- [ ] Khi đổi vai trò, hiển thị tên tài khoản, vai trò hiện tại, vai trò mới và ảnh hưởng đến phiên đăng nhập để quản trị viên xác nhận.
- [ ] Khi khóa tài khoản, hiển thị đúng người bị khóa và giải thích tác động trước khi xác nhận.
- [ ] Cho phép hủy bằng nút “Hủy” hoặc phím Escape để khôi phục lựa chọn cũ. Chặn gửi lặp khi thao tác đang xử lý.
- [ ] Trên trang quản lý tài khoản và lớp học, hiển thị trạng thái đang tải, danh sách trống, thông báo thành công và lỗi kèm nút “Thử lại”.
- [ ] Hiển thị ngày giờ với năm đủ bốn chữ số, giờ theo định dạng 24 giờ và múi giờ rõ ràng.

### WEB-08 · Trang tổng quan theo vai trò

#### Sinh viên

- [ ] Hiển thị hai thanh tiến độ “Đã nộp” và “Đạt AC” theo từng lớp, kèm số bài trên tổng số bài được giao và tỷ lệ phần trăm.
- [ ] Chia bài tập thành bốn nhóm gồm chưa nộp, đang chờ hoặc đang chấm, đã chấm nhưng chưa AC và đã AC.
- [ ] Mỗi lab đã mở nhận bài được tính một lần theo lần nộp hợp lệ cuối cùng trước hạn. Tính cả lab đã đóng hoặc công bố, loại bản nháp.
- [ ] Cho mở lại bài chưa nộp hoặc chưa AC nếu còn hạn. Với lab đã đóng, dẫn đến kết quả. Cập nhật tiến độ khi quay lại trang tổng quan hoặc khi có kết quả mới.
- [ ] Hiện “Chưa có bài tập” khi lớp chưa có lab và cho thử lại khi tải lỗi. Dẫn đến “Điểm của tôi” để xem điểm đã công bố.

#### Trợ giảng

- [ ] Cho chọn lớp phụ trách và xem số bài đã nộp, đạt AC, chưa nộp cùng tỷ lệ AC của từng sinh viên, kể cả người chưa từng nộp bài.
- [ ] Với từng lab, hiển thị số sinh viên đã nộp trên tổng số được giao bài, tỷ lệ nộp và danh sách sinh viên chưa nộp.
- [ ] Cho lọc lab sắp đến hạn hoặc đã quá hạn để xác định sinh viên cần nhắc.
- [ ] Hiển thị số bài chờ chấm, số mục cần duyệt và liên kết đến danh sách tương ứng.

#### Quản trị viên

- [ ] Thêm lối vào trang quản lý lớp, tài khoản và vận hành từ trang tổng quan.
- [ ] Hiển thị số tài khoản theo trạng thái trên trang danh sách hiện tại.
- [ ] Cho tìm theo tên đăng nhập hoặc tên hiển thị, lọc theo vai trò và trạng thái, kèm nút xóa bộ lọc. Ghi rõ phạm vi “Tìm trong trang này”.
