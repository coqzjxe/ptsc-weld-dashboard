# PTSC M&C – Welding Coordination & Welder Productivity Dashboard

> Bản xem trực tuyến: https://coqzjxe.github.io/ptsc-weld-dashboard/

Dashboard **frontend-only, read-only** cho Tổ Quản lý điều phối thi công & R&D. Đọc dữ liệu export từ nền tảng IoT máy hàn (CSV / Excel / JSON API) — **không ghi ngược** về IoT backend/firmware.

Stack: Next.js 15 · React 19 · TypeScript · Tailwind CSS · Recharts · TanStack Table · PapaParse · ExcelJS.

## 1. Chạy nhanh

> ⚠ Thư mục đang nằm trên **Google Drive**. `node_modules` (~300 MB, hàng chục nghìn file) sẽ làm Drive sync rất nặng.
> Khuyến nghị: copy thư mục `welding-dashboard` sang ổ local (VD `C:\dev\welding-dashboard`) rồi mới cài.

Yêu cầu: Node.js ≥ 18.18 (khuyên dùng 20 LTS / 22 LTS).

```bash
cd welding-dashboard
npm install
npm run dev          # mở http://localhost:3000
```

Build bản tĩnh để đặt trên web server nội bộ (IIS / Nginx / SharePoint static):

```bash
npm run build        # sinh thư mục out/
npx serve out        # hoặc: python -m http.server 8080 --directory out
```

Thư mục `build-static/` là bản build sẵn (tương đương `out/`) — chạy được ngay bằng `npx serve build-static` hoặc `python -m http.server 8080 --directory build-static` mà không cần `npm install`.

## 2. Các màn hình

| Tab | Nội dung |
|---|---|
| **Tổng quan** | KPI (vật tư kg, giờ làm việc thực, giờ hàn/chờ, Arc-On %, kg/ca + xếp loại, % In-Spec tham khảo) · vật tư theo tháng · giờ hàn/giờ chờ theo ngày · phân bố xếp loại A–D · bảng xếp hạng Tổ & Thợ |
| **Bảng Thợ hàn** | Chi tiết từng lần quét QR (Tháng, Ngày, thợ, dự án, máy, thời gian hàn/chờ, kg, kg/h hàn) hoặc Tổng hợp thợ × tháng (số công, kg/công, xếp loại). Áp dụng bộ lọc Tháng/Dự án/Tổ, phân trang 100 dòng, export .xlsx / .csv |
| **Điều phối tổ/thợ & What-If** | Tải tổ = Kế hoạch / Năng lực · ma trận tải thợ (Quá tải / Cân bằng / Chờ việc), lọc theo chứng chỉ (6G, FCAW, GTAW, SAW) · What-If chuyển thợ giữa tổ, cảnh báo thiếu chứng chỉ, nút **Gợi ý cân bằng**, ước tính thiếu hụt → nhu cầu subcontractor · export phương án |
| **Máy hàn & Cảnh báo WPS** | Snapshot trạng thái máy (Đang hàn / Chờ việc / Lỗi / Offline) theo Bay & Dự án · nhật ký cảnh báo WPS out-of-range theo ID thợ · top thợ nhiều cảnh báo |
| **Dữ liệu & Power BI** | Schema, template CSV, Power BI Pack (.xlsx 7 bảng), DAX measures gợi ý |

## 3. Data model (flat, Power BI-ready)

**Fact `welding_iot_logs`** – 1 dòng = 1 thợ × 1 ngày (× máy / WPS nếu tách)

`month, date, project_id, crew_id, welder_id, welder_name, machine_id, wps_id, deposited_weight_kg, arc_on_hours, idle_hours, in_spec_pct` – 1 dòng = 1 lần quét QR; quy tắc 1 thợ – 1 ngày – 1 dự án (upload cảnh báo nếu vi phạm); `month` trống → lấy từ `date`

**Fact `attendance_monthly`**: `month (YYYY-MM), welder_id, welder_name, crew_id, so_cong`

- `weld_length_m`: mét đường hàn thực tế (IoT) · `weld_run_length_m`: mét hàn = tổng chiều dài hồ quang cộng dồn mọi lớp (IoT) · `design_weld_length_m`: mét đường hàn theo bản vẽ. Hai cột sau có thể để trống.

- Bắt buộc: `date, welder_id, deposited_weight_kg, arc_on_hours`. Nên có `idle_hours`
- `power_on_hours`: ghi **1 lần/thợ/ngày** (các dòng còn lại của cùng ngày để 0) để tránh cộng trùng
- Cột cũ (joint_type, inch_dia, mét…) vẫn nhập được nhưng không dùng để đánh giá
- `in_spec_pct`: 0–100 (hoặc 0–1, tự quy đổi)
- Header tiếng Việt thường gặp cũng được nhận (VD `Mã ID thợ hàn`, `Type Joint`, `Ngày`, `Khối lượng (kg)`); ngày dạng `dd/mm/yyyy` OK

**Fact `plan_monthly`**: `month (YYYY-MM), project_id, crew_id, planned_kg, planned_inch_dia, planned_joints`

Dimension (suy ra tự động từ log nếu không có): `dim_welders (qualifications)`, `dim_crews`, `dim_projects`.

Template: `public/templates/welding_iot_logs.csv`, `plan_monthly.csv`, `welding_iot_logs_full_sample.csv` (toàn bộ mock 4.263 dòng – test upload).

## 4. Công thức chính (đánh giá năng suất chỉ theo dữ liệu IoT + chấm công)

Đầu vào: `welding_iot_logs` (IoT: thời gian hàn `arc_on_hours`, thời gian chờ `idle_hours`, vật tư `deposited_weight_kg` – trong phiên thợ quét ID) + `attendance_monthly` (chấm công: `month, welder_id, so_cong`).

| Chỉ số | Công thức |
|---|---|
| Tổng giờ | Thời gian hàn + thời gian chờ |
| Arc-On % | Thời gian hàn ÷ (hàn + chờ) |
| Số công | so_cong (bảng chấm công); thiếu → số ngày có IoT. Lọc theo dự án: công chia theo tỷ lệ ngày hàn ở dự án |
| **kg/công (KPI chính)** | Σ vật tư tiêu hao ÷ số công |
| **Xếp loại** | A ≥ 4.0 · B 3.5–<4.0 · C 2.5–<3.5 · D < 2.5 kg/công (`GRADES` trong `src/lib/types.ts`); thợ < 3 ngày IoT không xếp loại |
| kg/h hàn | Σ kg ÷ thời gian hàn; ngoài 0.8–8.0 → nghi dữ liệu IoT |
| % In-Spec | Σ(in_spec_pct × arc_on_hours) ÷ Σ arc_on_hours – chỉ tham khảo |
| Biểu đồ khối lượng | Dự án = Tất cả → cột theo dự án (tháng đang chọn); chọn 1 dự án → cột theo tháng, tháng đang chọn tô đậm |

File cũ có `power_on_hours` vẫn nhập được: thời gian chờ = Power-On − Arc-On.

## 4b. Lớp mối hàn (bổ sung 07/12/2026 – tuỳ chọn)
Theo đề xuất "Áp dụng IoT vào máy hàn rev2": 1 phiên = Thợ · Máy · Joint ID.
- IoT thêm cột: joint_id, session_type (NEW/REWELD), joint_status (DONE), start_time, end_time, avg_current_a, avg_voltage_v.
- Bảng mới: joint_master (weld map), norm_master (định mức Rev9, FCAW), qc_ndt.
- MHR thực tế mối = Σ(hàn + chờ) phiên NEW · Reweld = 0 công (giờ/dây ghi riêng).
- PF = MHR định mức phần mối đã hoàn thành (chia theo kg từng thợ) ÷ MHR thực tế các phiên đó.
- Dây % = kg thực tế ÷ kg định mức (mối hoàn thành). Tỷ lệ sửa chữa = defect_mm ÷ tested_mm.
- Khối lượng xác nhận = mối Đạt NDT, hoặc hoàn thành và ndt_pct < 100 không có REJ. Công thanh toán = Σ MHR định mức mối xác nhận (1 công ĐM = 8 MHR).
- Điểm 0–100 = 0.5·min(100, PF×100) + 0.2·(100 nếu dây ≤ ĐM, −2 điểm/1 % vượt) + 0.3·(100 − tỷ lệ sửa chữa %×10). Tốt ≥ 85 · Khá ≥ 70 · TB ≥ 55.
- Tab mới: Mối hàn & Định mức · Chất lượng & Reweld · Phiếu thợ hàn (in/Excel). Không có lớp mối → các tab cũ chạy như trước.
- Mock: chỉ tổ kết cấu T01/T02/T05 có Joint ID; PJP định mức tạm tính 60% BV15.

## 5. Cấu trúc

```
src/lib/types.ts       schema + hằng số
src/lib/mockData.ts    bộ dữ liệu mẫu (42 thợ, 5 tổ, 3 dự án, 01/09–05/12/2026)
src/lib/aggregate.ts   toàn bộ logic tính toán (pivot, KPI, capacity)
src/lib/io.ts          import CSV/XLSX/JSON, export CSV/XLSX
src/components/*       các tab giao diện
```

Kết nối API IoT thật: drawer Upload → mục 3 (GET JSON, cần CORS) hoặc thay `buildMockDataset()` trong `src/app/page.tsx` bằng hàm fetch.

## Bản chạy trên GitHub Pages

- `index.html` ở thư mục gốc = dashboard 1 file (đã nhúng JS + CSS), mở trực tiếp bằng trình duyệt hoặc qua GitHub Pages.
- Dựng lại file này sau khi sửa mã nguồn:

```bash
npm install
npx esbuild src/standalone.tsx --bundle --minify --format=iife --platform=browser --jsx=automatic \
  --define:process.env.NODE_ENV='"production"' --legal-comments=none --outfile=/tmp/sa/app.js
npx tailwindcss -i src/app/globals.css -o /tmp/sa/app.css --minify
# chép index.html hiện tại vào /tmp/sa/PTSC_MC_Welding_Dashboard.html rồi chạy:
python3 scripts/inline.py && cp /tmp/sa/PTSC_MC_Welding_Dashboard.html index.html
```

- Dữ liệu trong bản này là **dữ liệu mẫu (mock)**. Dữ liệu thật nạp qua nút "Tải lên" chỉ nằm trong trình duyệt người xem, không lưu lên GitHub.
