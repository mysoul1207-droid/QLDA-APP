# QLDA – Quản lý khối lượng và thanh toán dự án xây dựng

Bản mẫu giai đoạn 1. Thay cho việc theo dõi khối lượng bằng nhiều file Excel rời: một cơ sở dữ liệu cho mỗi gói thầu,
khối lượng theo **phiên bản** (BVTC duyệt, ĐC1, ĐC2...), theo **nhà thầu** (chính và phụ), theo **đợt thanh toán**.
Excel chỉ dùng để nhập và xuất biểu mẫu.

## Chức năng
- **Nhiều dự án, nhiều gói thầu, nhiều nhà thầu** (chính và phụ). Mỗi nhà thầu có điều khoản hợp đồng riêng: giá trị HĐ, tạm ứng, ngưỡng thu hồi, % giữ lại, % tiết kiệm.
- **Khối lượng theo phiên bản** (BVTC duyệt, ĐC1, ĐC2...): sửa trực tiếp KL và đơn giá trên bảng, thêm nhóm/công việc, sao chép phiên bản cũ thành phiên bản mới, chuyển trạng thái Nháp → Đang trình → Đã duyệt. Phiên bản đã duyệt bị khóa.
- **Nhập file Excel**: xem cấu trúc file, chọn dòng tiêu đề và cột, lưu thành mẫu để lần sau dùng lại. Báo ô lỗi (#N/A, #REF!), ô không phải số, thành tiền lệch KL × đơn giá.
- **So sánh hai phiên bản**: thêm mới, bị bỏ, đổi KL, đổi đơn giá; cộng chênh lệch theo nhóm; xuất Excel.
- **Đợt thanh toán**: tạo đợt, nhập KL kỳ này trên bảng hoặc từ Excel; tự tính lũy kế kỳ trước, kỳ này, lũy kế; duyệt và khóa đợt; xuất **Mẫu 03.a/TT**.
- **Giá trị thanh toán**: mỗi đợt tính giá trị KL hoàn thành → trừ tiết kiệm → thu hồi tạm ứng → giữ lại → đề nghị thanh toán; lũy kế; xuất Excel.
- **Kiểm tra số liệu**: lũy kế vượt KL, đã thanh toán công việc bị cắt khỏi phiên bản mới, thiếu đợt, lệch thành tiền, phiên bản chưa có quyết định.
- **Nhật ký thay đổi** (ai sửa gì, từ giá trị nào sang giá trị nào) và **sao lưu dữ liệu** bằng một nút.
- Tiền tính bằng số thập phân chính xác, làm tròn đến đồng theo từng dòng; thu hồi và giữ lại làm tròn theo lũy kế nên tổng các đợt luôn khớp lũy kế.

### Quy ước tính thanh toán (sửa được theo hợp đồng)
- Giá trị HĐ để trống thì lấy tổng KL phiên bản áp dụng của nhà thầu, sau tiết kiệm.
- Thu hồi tạm ứng lũy kế = tạm ứng × (tỷ lệ hoàn thành − ngưỡng bắt đầu) / (ngưỡng kết thúc − ngưỡng bắt đầu), trong khoảng 0 đến toàn bộ tạm ứng. Mặc định 0% đến 80%.
- Giữ lại = % × giá trị sau tiết kiệm của từng đợt.

## Chạy trên máy Windows
1. Cài Node.js 22.13 trở lên (bản LTS hoặc mới hơn) từ https://nodejs.org. Không cần Visual Studio hay công cụ biên dịch: app dùng SQLite có sẵn trong Node.js.
2. Giải nén thư mục này, mở Command Prompt tại thư mục đó:
   ```
   npm install
   npm run seed     (nạp dữ liệu MẪU giả lập, chỉ để xem thử)
   npm start
   ```
3. Mở trình duyệt: http://localhost:3000

Hoặc bấm đúp `chay.bat` (tự cài lần đầu rồi mở trình duyệt).

Dữ liệu lưu ở `data\qlda.db` (SQLite). Sao lưu chỉ cần chép file này.
`npm run seed` xóa và tạo lại cơ sở dữ liệu, chỉ dùng để xem thử.

## Nhập file thật
Vào tab **Nhập file Excel**, chọn file, bấm **Xem cấu trúc file** để xem dòng tiêu đề và số cột.
Bảng tách nhà thầu thì điền ánh xạ cột (số thứ tự cột, A=1), ví dụ:
```json
{"headerRow":4,"cols":{"stt":1,"code":2,"name":3,"unit":4,"price":5,
 "qty":{"Tân Nam":6,"Hoàng Nam":7},"amount":{"Tân Nam":8,"Hoàng Nam":9}}}
```
Công việc được nhận diện giữa các phiên bản theo: tên nhóm cha + mã hiệu + tên + đơn vị (không phụ thuộc số thứ tự).

## Cấu trúc mã
- `src/db.js` – lược đồ dữ liệu (SQLite có sẵn trong Node.js, `node:sqlite`) (gói thầu, nhà thầu, hạng mục, phiên bản, dòng KL, đợt, nhật ký)
- `src/money.js` – số thập phân, đọc số kiểu Việt Nam
- `src/importer.js` – đọc Excel, nhận dạng cột, dựng cây hạng mục
- `src/core.js` – so sánh phiên bản, lũy kế đợt, bảng 03.a, kiểm tra
- `src/manage.js` – thêm/sửa dự án, gói thầu, nhà thầu, công việc, phiên bản, đợt; khóa khi duyệt; mẫu ánh xạ; nhật ký
- `src/finance.js` – tiết kiệm, thu hồi tạm ứng, giữ lại, đề nghị thanh toán
- `src/exports.js` – xuất Excel bảng KL, so sánh, thanh toán
- `src/export03a.js` – xuất Mẫu 03.a
- `src/server.js`, `public/` – máy chủ web và giao diện
- `test/` – kiểm thử (`npm test`)

## Chưa làm (giai đoạn sau)
Mẫu 03.c (phát sinh ngoài HĐ), 04.a; điều chỉnh giá; biên bản nghiệm thu; đăng nhập nhiều người dùng và phân quyền; chuyển sang PostgreSQL khi dùng chung qua mạng.
Bố cục Mẫu 03.a cần đối chiếu với mẫu đang có hiệu lực trước khi nộp.

## Nạp số liệu thật gói 02
Chép `TH_KLBVTC_GOI_02_den_DOT 4_final.xlsx` và `HSTT DOT 18 (toi uu).xlsx` vào `data\that\`, rồi chạy:
```
node scripts/nhap-goi02.js
set QLDA_DB=data\goi02.db
npm start
```
Thư mục `data\` không được đưa lên GitHub.
