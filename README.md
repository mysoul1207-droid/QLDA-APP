# QLDA – Quản lý khối lượng và thanh toán dự án xây dựng

Bản mẫu giai đoạn 1. Thay cho việc theo dõi khối lượng bằng nhiều file Excel rời: một cơ sở dữ liệu cho mỗi gói thầu,
khối lượng theo **phiên bản** (BVTC duyệt, ĐC1, ĐC2...), theo **nhà thầu** (chính và phụ), theo **đợt thanh toán**.
Excel chỉ dùng để nhập và xuất biểu mẫu.

## Chức năng
- **Nhập file Excel** bảng khối lượng thành một phiên bản. Tự nhận dạng dòng tiêu đề, hoặc khai báo ánh xạ cột cho bảng tách nhiều nhà thầu.
  Báo ngay ô lỗi (#N/A, #REF!), ô không phải số, dòng có thành tiền khác KL × đơn giá.
- **So sánh hai phiên bản**: từng công việc thêm mới, bị bỏ, đổi khối lượng, đổi đơn giá; cộng chênh lệch theo nhóm.
- **Đợt thanh toán**: nhập KL "kỳ này" từ Excel, tự tính lũy kế kỳ trước, kỳ này, lũy kế; xem theo nhà thầu.
- **Xuất Mẫu 03.a/TT** (bảng xác định giá trị KL hoàn thành, bố cục theo NĐ 99/2021) ra .xlsx, không macro.
- **Kiểm tra số liệu**: lũy kế vượt KL phiên bản, đã thanh toán công việc bị cắt khỏi phiên bản mới, thiếu đợt, lệch thành tiền, phiên bản chưa có quyết định.
- Thành tiền tính bằng số thập phân chính xác, làm tròn đến đồng (nửa lên) cho từng dòng.

## Chạy trên máy Windows
1. Cài Node.js bản LTS (22 trở lên) từ https://nodejs.org
2. Giải nén thư mục này, mở Command Prompt tại thư mục đó:
   ```
   npm install
   npm run seed     (nạp dữ liệu MẪU giả lập, chỉ để xem thử)
   npm start
   ```
3. Mở trình duyệt: http://localhost:3000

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
- `src/db.js` – lược đồ dữ liệu (gói thầu, nhà thầu, hạng mục, phiên bản, dòng KL, đợt, nhật ký)
- `src/money.js` – số thập phân, đọc số kiểu Việt Nam
- `src/importer.js` – đọc Excel, nhận dạng cột, dựng cây hạng mục
- `src/core.js` – so sánh phiên bản, lũy kế đợt, bảng 03.a, kiểm tra
- `src/export03a.js` – xuất Mẫu 03.a
- `src/server.js`, `public/` – máy chủ web và giao diện
- `test/` – kiểm thử (`npm test`)

## Chưa làm (giai đoạn sau)
Mẫu 03.c, 04.a; tạm ứng, thu hồi, giữ lại, tiết kiệm 5%; biên bản nghiệm thu; nhiều người dùng và phân quyền; chuyển sang PostgreSQL.
Bố cục Mẫu 03.a cần đối chiếu với mẫu đang có hiệu lực trước khi nộp.

## Nạp số liệu thật gói 02
Chép `TH_KLBVTC_GOI_02_den_DOT 4_final.xlsx` và `HSTT DOT 18 (toi uu).xlsx` vào `data\that\`, rồi chạy:
```
node scripts/nhap-goi02.js
set QLDA_DB=data\goi02.db
npm start
```
Thư mục `data\` không được đưa lên GitHub.
