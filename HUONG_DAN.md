# TTB điều hành và dòng tiền

Bộ chạy thử nội bộ chuẩn bị cho cuộc họp 13/11/2026. Không phải hệ thống đã được triển khai trên máy chủ TTB. Không có kết nối ngân hàng hoặc thao tác chuyển tiền.

## Mở ngay trong cuộc họp

Mở `index.html` bằng Chrome hoặc Edge trên máy tính. Không cần Internet. Chọn Tổng quan, Công việc trọng tâm, Dòng tiền & nghĩa vụ, Phối hợp liên ban, Nhật ký quyết định, Nhân sự.

Dữ liệu bản mở trực tiếp lưu trong trình duyệt trên máy đang dùng, có thể mất khi xóa dữ liệu trình duyệt. Chọn Xuất dữ liệu JSON sau buổi làm việc để giữ lại. Nhập JSON sẽ thay dữ liệu bản họp, có xác nhận. Không nhập hồ sơ mật vào bản này. Bản họp không có phân quyền thật, không đồng bộ giữa nhiều người, không tự chuyển dữ liệu sang máy chủ. Đầu mối cần nhập lại và đối chiếu những việc được chốt vào máy chủ; dữ liệu bản họp chỉ là căn cứ bàn giao, không phải số liệu đã xác minh.

## Dữ liệu đã đưa vào

- 55 hồ sơ nhân sự, vị trí và toàn văn nhiệm vụ từ báo cáo phân công ngày 12/11/2026. Giữ tên đơn vị gốc và thêm tên chuẩn hóa để tìm kiếm. Đây không phải 55 tài khoản đang hoạt động.
- 5 nhiệm vụ khởi tạo từ quy định triển khai 13/11/2026. Chưa xác nhận người phụ trách, trọng số hay kết quả.
- Không có tiền thật, số dư ngân hàng, hợp đồng hoặc KPI thành tích giả định.
- Báo cáo tài chính ngày 11/11, báo cáo điều hành, các đề xuất Đất Xanh và tài liệu lịch sử chưa được nhập vào dữ liệu nghiệp vụ. Kế toán/Tài chính và từng chủ hồ sơ phải xác minh kỳ, phiên bản, số liệu và quyền truy cập trước khi nạp. Không tự dùng báo cáo cũ làm số dư hiện hành.

## Chạy máy chủ thử có tài khoản và dữ liệu dùng chung

Cần Python 3.10 trở lên, không có thư viện bên ngoài. Giải nén nguyên thư mục; mở terminal tại thư mục và chạy:

```sh
python server.py
```

Trên Windows có Python Launcher, mở KHOI_DONG_WINDOWS.bat. Mở `http://127.0.0.1:8765` trên chính máy đó. Lần đầu, server tạo thư mục `private` và file `TAI_KHOAN_KHOI_TAO.txt`. Bàn giao riêng tài khoản `quan_tri` cho người kỹ thuật, `chu_tich` cho Chủ tịch. Mật khẩu ngẫu nhiên, phải đổi ngay lần đầu. Không gửi file mật khẩu vào nhóm chung. Sau khi bàn giao và đổi, xử lý file khởi tạo theo chính sách bảo mật của đơn vị.

Quản trị cấp tài khoản tại nút Cấp tài khoản; người dùng mới phải đổi mật khẩu. Quản trị có thể khóa tài khoản, kết thúc các phiên của người đó. Bản này chưa có màn hình khôi phục mật khẩu; giao IT bổ sung quy trình xác minh và phục hồi trước khi mở rộng.

### Vai trò

- Chủ tịch/Tổng giám đốc: xem công việc toàn hệ thống và tài chính; quản trị tài khoản là quyền riêng của IT.
- Phó Tổng giám đốc: xem và điều hành công việc toàn hệ thống trong bản thử, không mặc nhiên xem tài chính. Phải tinh chỉnh phạm vi từng Phó trước mở rộng.
- Trưởng ban: xem công việc ban mình hoặc liên quan; giao và nghiệm thu nhân viên cùng ban; không tự nghiệm thu việc mình làm.
- Nhân viên: xem việc mình phụ trách hoặc được giao phối hợp; cập nhật kết quả, không tự sửa mục tiêu/điểm/nghiệm thu.
- Kế toán xác nhận: xem tài chính; được xác nhận số dư, thực thu, thực chi có căn cứ.
- Tài chính Đầu tư: lập thu–chi dự kiến; không tự xác nhận hoặc sửa tiền thực tế đã xác nhận.
- Đầu mối tổng hợp: điều phối dữ liệu công việc và danh mục nhân sự; không tự nghiệm thu chuyên môn và không mặc nhiên xem tiền.
- Quản trị kỹ thuật: cấp/khóa tài khoản; không đọc/phê duyệt nghiệp vụ qua giao diện. Người quản trị máy chủ có thể tiếp cận cơ sở dữ liệu nên vẫn cần kiểm soát truy cập cấp hạ tầng.

Tên ban trên tài khoản và công việc phải thống nhất. Giao diện phân quyền là mức chạy thử: cần thử bằng tài khoản đại diện và duyệt ma trận quyền trước sử dụng toàn công ty. Không chỉ ẩn nút: máy chủ kiểm tra quyền khi đọc/ghi.

### Tài chính và cách nhập đúng

1. Mỗi pháp nhân có một số dư gốc, ngày gốc và căn cứ; số dư này là trước các giao dịch nhập kể từ ngày gốc. Không nhập trùng giao dịch đã nằm trong số dư gốc.
2. Số dư được phép sử dụng không gồm tiền bị hạn chế dùng cho nghĩa vụ đang xét.
3. Thu/chi dự kiến dùng trạng thái Chưa làm / chờ xử lý. Thu chưa chắc chắn dùng Chưa chắc chắn. Kế toán chuyển thành thực thu/đã chi chỉ khi có căn cứ, đồng thời sửa ngày thành ngày thực tế phát sinh.
4. Dự báo theo pháp nhân; kịch bản có thu dự kiến và kịch bản thu chưa về được tách. Khoản quá hạn chưa xử lý đưa vào ngày đầu, không mất khỏi kế hoạch.
5. Mỗi số liệu chỉ có một bản ghi; điều chỉnh bản ghi có lịch sử. Không nhập một khoản vừa là tiền về vừa là nguồn dự kiến khác.
6. Bản thử chưa xử lý nhiều tiền tệ, đối soát sao kê tự động hoặc chuyển tiền liên pháp nhân. Nhập VND; chuyển nội bộ cần Kế toán đối chiếu hai bên, không coi là doanh thu mới.

### Dùng chung trong doanh nghiệp

Mặc định chỉ phục vụ localhost. IT cần đặt ứng dụng trên máy chủ nội bộ/VPN hoặc sau reverse proxy HTTPS, giám sát tiến trình và sao lưu. Không đưa cổng Python trực tiếp ra Internet. Dùng proxy giữ đúng Host, chuyển tới 127.0.0.1:8765. Khi truy cập bằng HTTPS đặt `TTB_HTTPS=1` để cookie có Secure. Mặc định `TTB_HOST=127.0.0.1`, `TTB_PORT=8765`; `TTB_DATA_DIR` là đường dẫn riêng chứa cơ sở dữ liệu. Phân quyền thư mục đó cho tài khoản chạy dịch vụ.

Chưa có máy chủ, tên miền, chứng thư hoặc kết nối tài khoản của TTB trong bộ bàn giao. Không có URL công cộng đã vận hành. Cần kiểm tra bảo mật, tải đồng thời, phân quyền phạm vi, phục hồi dữ liệu và thao tác trình duyệt trên môi trường TTB trước mở rộng. Python HTTP server phù hợp bản thử hạn chế; hạ tầng phục vụ chính thức cần IT đánh giá và thay lớp phục vụ nếu cần.

## Sao lưu và khôi phục

Chạy `python backup.py` để sao lưu nhất quán qua SQLite Backup API và kiểm tra tính toàn vẹn. Lập lịch ít nhất hằng ngày, trước nâng cấp và sao chép sang nơi dự phòng được bảo vệ. Bản sao lưu chứa dữ liệu nhạy cảm, chưa được mã hóa ở cấp ứng dụng. Quy định riêng người được đọc, mã hóa lưu trữ và thời hạn giữ.

Khôi phục trên môi trường thử trước: dừng server; sao lưu hiện trạng; thay `private/ttb.sqlite3` bằng bản đã kiểm tra, loại các file journal cũ đúng quy trình SQLite khi dịch vụ đã dừng; mở lại và kiểm tra tài khoản/số liệu/lịch sử. Không khôi phục trực tiếp giữa lúc mọi người đang nhập. Chỉ người có thẩm quyền thực hiện và lập biên bản.

Xuất JSON trên màn hình là dữ liệu theo quyền hiện tại, không thay bản sao lưu máy chủ và không chứa trọn nhật ký trước/sau. Bản máy chủ lưu lịch sử đầy đủ; giao diện chỉ hiện tóm tắt 300 lượt gần nhất.

## Những phần chưa tự động hóa

- Thông báo email/tin nhắn khi chậm: mới cảnh báo trên màn hình khi mở/làm mới, không có nhắc nền chủ động.
- Đính kèm file, tìm nội dung hợp đồng, ký số và sổ quyết định có chữ ký: chưa triển khai; nhập đường dẫn kho hồ sơ có quyền phù hợp.
- Chấm KPI lãnh đạo 60–25–15, kiểm tra nguyên nhân chủ quan và chốt xếp loại: thực hiện theo quy định, chưa tự động suy luận.
- Phần mềm không tự biết một chứng từ là thật, không thay người kiểm tra và không thi hành quyết định chi tiền.

## Nghiệm thu trước mở rộng

Chạy thử bằng dữ liệu không nhạy cảm với Chủ tịch, Tổng giám đốc, Kế toán, một trưởng ban, hai nhân viên và một người kỹ thuật. Kiểm tra không tự nghiệm thu; không sửa điểm; trưởng ban không giao người ngoài ban; không xem tiền trái quyền; chỉ Kế toán xác nhận tiền; xung đột sửa đồng thời; xuất dữ liệu theo quyền; khóa tài khoản; sao lưu/khôi phục; chuỗi thu tiền thực tế đi đủ khâu. Đo tốc độ với số người đồng thời dự kiến. Lập biên bản tồn tại và người sửa.

Đã kiểm tra tự động: khởi tạo, 55 hồ sơ, API xác thực, đổi mật khẩu, cấp/khóa người dùng, quyền tài chính, nghiệm thu, sửa điểm, xung đột cập nhật, quyền quyết định; logic giao diện và dự báo hai kịch bản. Chưa nghiệm thu hiển thị và thao tác trong trình duyệt thực tế do môi trường dựng bản không khởi chạy được trình duyệt. Cần làm bước này trên máy họp trước buổi họp. Không coi kết quả kiểm tra này là chứng nhận an toàn hoặc nghiệm thu sản xuất.

## Cập nhật biểu mẫu giao việc (bản hiệu chỉnh 14/11/2026)

- Mã công việc được máy chủ tự cấp theo ban, dạng `TCDT-001`, `KT-001`, `KD-001`, `QLDA-001`, `PC-001`, `HCNS-001`, `DVTV-001` hoặc `LD-001`. Bộ đếm lấy số lớn nhất đã dùng của từng mã ban rồi tăng lên; máy chủ khóa thao tác ghi để tránh cấp trùng khi nhiều người tạo việc đồng thời.
- Mức ưu tiên gồm P1, P2, P3, P4.
- Kỳ đánh giá gồm tuần, nửa đầu tháng (01–15), nửa cuối tháng (16–cuối tháng), tháng và quý.
- Trường “Sản phẩm và tiêu chuẩn phải đạt” tiếp tục là nội dung tự do. Các trường danh mục khác trong biểu mẫu giao việc được chuyển sang lựa chọn.
- Bỏ trường “Việc trọng yếu bắt buộc đạt” và “Điểm phối hợp”.
- Thay “Bằng chứng” trong nghiệm thu công việc bằng “Người xác nhận”. Khi nghiệm thu vẫn cần nhập kết quả; máy chủ kiểm tra người xác nhận có tài khoản đang hoạt động.
- Các công việc cũ không bị xóa hoặc đổi mã hàng loạt. Công việc cũ chưa có mã sẽ tiếp tục để trống mã; mã tự động áp dụng cho công việc tạo mới sau cập nhật.

### Cập nhật trên máy chủ đang vận hành

1. Sao lưu thư mục `private` theo hướng dẫn sao lưu trước khi thay mã nguồn.
2. Dừng server bằng `Ctrl+C` tại cửa sổ đang chạy.
3. Giải nén gói cập nhật; chép đè `server.py` và `index.html` vào thư mục phần mềm hiện tại.
4. **Giữ nguyên thư mục `private`, đặc biệt là `private/ttb.sqlite3` và các tệp WAL/SHM nếu đang tồn tại. Không thay bằng cơ sở dữ liệu trong gói cập nhật.**
5. Khởi động lại bằng `KHOI_DONG_WINDOWS.bat`, đăng nhập và thử tạo một công việc mới ở từng ban trước khi triển khai rộng.
