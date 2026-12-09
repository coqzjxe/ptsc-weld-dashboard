# Hướng dẫn cho Claude – PTSC M&C Welding Dashboard

- Người dùng KHÔNG lập trình. Trả lời tiếng Việt, ngắn gọn; giữ thuật ngữ EPCIC tiếng Anh. Giao diện tiếng Việt.
- Người dùng yêu cầu sửa bằng "/ui-refine": IDENTIFY → CLARIFY (mặc định) → PROPOSE (As-Is/To-Be) → chờ "OK" → làm → báo kết quả kèm ảnh chụp.
- Ưu tiên THÊM, không xóa/thay khối cũ trừ khi người dùng yêu cầu rõ.
- Dữ liệu trong repo là dữ liệu mẫu (mock). Không commit dữ liệu thật của yard (repo Public).

## Dựng & phát hành
1. `npm install`
2. Sửa mã trong `src/` (logic: `src/lib/aggregate.ts`, `src/lib/joints.ts`; UI: `src/components/`; bản 1 file: `src/standalone.tsx`).
3. Dựng file 1 trang:
   ```bash
   mkdir -p /tmp/sa && cp index.html /tmp/sa/PTSC_MC_Welding_Dashboard.html
   npx esbuild src/standalone.tsx --bundle --minify --format=iife --platform=browser --jsx=automatic \
     --define:process.env.NODE_ENV='"production"' --legal-comments=none --outfile=/tmp/sa/app.js
   npx tailwindcss -i src/app/globals.css -o /tmp/sa/app.css --minify
   python3 scripts/inline.py && cp /tmp/sa/PTSC_MC_Welding_Dashboard.html index.html
   ```
4. `npx tsc --noEmit -p .` và `npm run build` phải qua.
5. Commit lên `main` → GitHub Pages tự cập nhật: https://coqzjxe.github.io/ptsc-weld-dashboard/
