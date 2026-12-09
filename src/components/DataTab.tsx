"use client";
import { useState } from "react";
import { exportXlsx } from "@/lib/io";
import { jointFacts } from "@/lib/joints";
import { dateVN, fmt } from "@/lib/format";
import { ATT_COLUMNS, Dataset, JOINT_COLUMNS, LOG_COLUMNS, LOG_JOINT_COLUMNS, NDT_COLUMNS, NORM_COLUMNS, PLAN_COLUMNS } from "@/lib/types";
import { Card } from "./ui";
import { downloadAttTemplate, downloadJointTemplate, downloadLogFullTemplate, downloadLogTemplate, downloadNdtTemplate, downloadNormTemplate, downloadPlanTemplate } from "./UploadDrawer";

const SCHEMA: [string, string, string][] = [
  ["date", "Date", "Ngày hàn (YYYY-MM-DD)"],
  ["project_id", "Text", "Mã dự án (Dự án)"],
  ["crew_id", "Text", "Mã tổ hàn (Tổ)"],
  ["welder_id", "Text", "Mã ID thợ hàn"],
  ["welder_name", "Text", "Họ tên thợ hàn"],
  ["machine_id", "Text", "Mã máy hàn IoT"],
  ["wps_id", "Text", "Mã WPS áp dụng"],
  ["deposited_weight_kg", "Decimal", "Khối lượng vật tư (dây hàn) tiêu hao – IoT (kg)"],
  ["arc_on_hours", "Decimal", "Thời gian hàn (Arc-On) – IoT, trong phiên thợ đã quét ID"],
  ["idle_hours", "Decimal", "Thời gian chờ – IoT (máy mở, không hàn), trong phiên thợ đã quét ID"],
  ["in_spec_pct", "Decimal", "% thời gian hàn nằm trong dải WPS (0–100)"],
];

/** Lớp mối hàn (bổ sung, tuỳ chọn) */
const SCHEMA_JOINT: { table: string; rows: [string, string, string][] }[] = [
  { table: "welding_iot_logs – cột tuỳ chọn", rows: [
    ["joint_id", "Text", "Mã mối hàn quét QR khi bắt đầu phiên (khoá nối joint_master)"],
    ["session_type", "Text", "NEW = hàn mới · REWELD = sửa chữa sau NDT (0 công)"],
    ["joint_status", "Text", "DONE ở phiên thợ báo hoàn thành mối"],
    ["start_time / end_time", "Time", "Giờ quét bắt đầu / kết thúc phiên"],
    ["avg_current_a / avg_voltage_v", "Decimal", "Dòng / áp trung bình phiên (đối chiếu dải WPS)"],
  ] },
  { table: "joint_master (weld map)", rows: [
    ["joint_id", "Text", "Mã mối (duy nhất)"], ["project_id / drawing_no / module / piece_mark", "Text", "Truy xuất bản vẽ"],
    ["category", "Text", "Primary / Secondary / MISC"], ["weld_type", "Text", "FW / PJP / CJP / BW…"],
    ["thickness_mm / length_mm", "Decimal", "Chiều dày, chiều dài mối"],
    ["wps_id", "Text", "WPS áp dụng"], ["ndt_pct", "Decimal", "% NDT yêu cầu (100 = bắt buộc)"], ["norm_code", "Text", "Mã định mức (khoá nối norm_master)"],
  ] },
  { table: "norm_master (định mức)", rows: [
    ["norm_code", "Text", "Mã định mức"], ["unit", "Text", "m hoặc mối"], ["mhr_per_unit", "Decimal", "MHR / đơn vị (Rev9)"],
    ["wire_kg_per_unit", "Decimal", "kg dây / đơn vị"], ["unit_cost_vnd", "Decimal", "Đơn giá (0 = không hiển thị)"],
  ] },
  { table: "qc_ndt", rows: [
    ["joint_id / date / method", "Text/Date", "Mối, ngày, phương pháp NDT"], ["result", "Text", "ACC / REJ"],
    ["tested_mm / defect_mm", "Decimal", "Chiều dài kiểm tra / khuyết tật → tỷ lệ sửa chữa"], ["welder_id", "Text", "Thợ chịu trách nhiệm"],
  ] },
];

const DAX = `Total kg = SUM(welding_iot_logs[deposited_weight_kg])
Arc h = SUM(welding_iot_logs[arc_on_hours])
Idle h = SUM(welding_iot_logs[idle_hours])
Work h = [Arc h] + [Idle h]
Arc-On % = DIVIDE([Arc h], [Work h])
So cong = SUM(attendance_monthly[so_cong])
kg per cong = DIVIDE([Total kg], [So cong])
kg per arc h = DIVIDE([Total kg], [Arc h])
Grade = SWITCH(TRUE(), [kg per cong] >= 4, "A", [kg per cong] >= 3.5, "B", [kg per cong] >= 2.5, "C", "D")
In-Spec % = DIVIDE(SUMX(welding_iot_logs, welding_iot_logs[in_spec_pct] * welding_iot_logs[arc_on_hours]), [Arc h]) / 100
-- Lớp mối hàn (bảng joint_fact = 1 dòng/mối: norm_mhr, actual_mhr, status…)
PF = DIVIDE(SUM(joint_fact[norm_mhr]), SUM(joint_fact[actual_mhr]))
Wire % = DIVIDE(SUM(joint_fact[actual_wire_kg]), SUM(joint_fact[norm_wire_kg]))
Repair rate % = DIVIDE(SUM(qc_ndt[defect_mm]), SUM(qc_ndt[tested_mm]))
Reweld h = CALCULATE([Work h], welding_iot_logs[session_type] = "REWELD")`;

export default function DataTab({ ds, onOpenUpload, onReset }: { ds: Dataset; onOpenUpload: () => void; onReset: () => void }) {
  const [busy, setBusy] = useState(false);
  const dates = ds.logs.map((l) => l.date).sort();
  const exportPack = async () => {
    setBusy(true);
    try {
      await exportXlsx([
        { name: "welding_iot_logs", rows: ds.logs as unknown as Record<string, unknown>[], columns: LOG_COLUMNS as string[] },
        { name: "attendance_monthly", rows: ds.attendance as unknown as Record<string, unknown>[], columns: ATT_COLUMNS as string[] },
        { name: "plan_monthly", rows: ds.plans as unknown as Record<string, unknown>[], columns: PLAN_COLUMNS as string[] },
        { name: "dim_welders", rows: ds.welders.map((w) => ({ ...w, qualifications: w.qualifications.join(" | ") })) },
        { name: "dim_crews", rows: ds.crews as unknown as Record<string, unknown>[] },
        { name: "dim_projects", rows: ds.projects as unknown as Record<string, unknown>[] },
        { name: "machine_snapshot", rows: ds.machines as unknown as Record<string, unknown>[] },
        { name: "wps_alerts", rows: ds.alerts as unknown as Record<string, unknown>[] },
        ...(ds.joints.length ? [
          { name: "welding_iot_sessions_joint", rows: ds.logs.filter((l) => l.joint_id || l.start_time) as unknown as Record<string, unknown>[], columns: ["date", "welder_id", "machine_id", ...LOG_JOINT_COLUMNS, "deposited_weight_kg", "arc_on_hours", "idle_hours"] as string[] },
          { name: "joint_master", rows: ds.joints as unknown as Record<string, unknown>[], columns: JOINT_COLUMNS as string[] },
          { name: "norm_master", rows: ds.norms as unknown as Record<string, unknown>[], columns: NORM_COLUMNS as string[] },
          { name: "qc_ndt", rows: ds.ndt as unknown as Record<string, unknown>[], columns: NDT_COLUMNS as string[] },
          { name: "joint_fact", rows: Array.from(jointFacts(ds).values()).map((f) => ({ joint_id: f.j.joint_id, project_id: f.j.project_id, category: f.j.category, weld_type: f.j.weld_type, norm_code: f.j.norm_code, length_m: +f.lengthM.toFixed(3), norm_mhr: f.doneDate ? +(f.normMhr || 0).toFixed(3) : 0, actual_mhr: f.doneDate ? +f.newH.toFixed(3) : 0, norm_wire_kg: f.doneDate ? +(f.normKg || 0).toFixed(3) : 0, actual_wire_kg: f.doneDate ? +f.newKg.toFixed(3) : 0, reweld_h: +f.rwH.toFixed(3), main_welder: f.mainWelder, done_date: f.doneDate, status: f.status, confirm_date: f.confirmDate })) },
        ] : []),
      ], "PTSC_MC_Welding_PowerBI_Pack.xlsx");
    } finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Nguồn dữ liệu hiện tại">
          <dl className="space-y-1 text-sm">
            <div className="flex justify-between"><dt className="text-slate-500">Nguồn</dt><dd className="font-medium">{ds.sourceLabel}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Số bản ghi</dt><dd>{fmt(ds.logs.length, 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Khoảng ngày</dt><dd>{dateVN(dates[0])} – {dateVN(dates[dates.length - 1])}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Thợ / Tổ / Dự án</dt><dd>{ds.welders.length} / {ds.crews.length} / {ds.projects.length}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Dòng chấm công</dt><dd>{ds.attendance.length}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Dòng kế hoạch</dt><dd>{ds.plans.length}</dd></div>
            <div className="flex justify-between"><dt className="text-slate-500">Mối hàn / Định mức / NDT</dt><dd>{fmt(ds.joints.length, 0)} / {ds.norms.length} / {fmt(ds.ndt.length, 0)}</dd></div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <button className="btn-primary" onClick={onOpenUpload}>⬆ Tải lên CSV/Excel</button>
            {ds.source !== "mock" && <button className="btn" onClick={onReset}>↺ Khôi phục dữ liệu mẫu</button>}
          </div>
        </Card>
        <Card title="Template & Export cho Power BI">
          <div className="flex flex-col gap-2">
            <button className="btn" onClick={() => downloadLogTemplate(ds)}>⬇ welding_iot_logs.csv (template + 60 dòng mẫu)</button>
            <button className="btn" onClick={() => downloadAttTemplate(ds)}>⬇ attendance_monthly.csv (template chấm công)</button>
            <button className="btn" onClick={() => downloadPlanTemplate(ds)}>⬇ plan_monthly.csv (template kế hoạch)</button>
            <button className="btn-primary" onClick={exportPack} disabled={busy}>{busy ? "Đang xuất…" : `⬇ Power BI Pack (.xlsx – ${ds.joints.length ? 13 : 8} bảng)`}</button>
            <div className="mt-1 text-xs font-semibold text-slate-500">Lớp mối hàn (tuỳ chọn)</div>
            <button className="btn" onClick={() => downloadLogFullTemplate(ds)}>⬇ welding_iot_logs_joint.csv (IoT + Joint ID)</button>
            <button className="btn" onClick={() => downloadJointTemplate(ds)}>⬇ joint_master.csv (weld map)</button>
            <button className="btn" onClick={() => downloadNormTemplate(ds)}>⬇ norm_master.csv (định mức Rev9 trích)</button>
            <button className="btn" onClick={() => downloadNdtTemplate(ds)}>⬇ qc_ndt.csv (kết quả NDT)</button>
          </div>
          <p className="mt-3 text-xs text-slate-500">Power BI: Get Data → Excel → chọn các sheet. Quan hệ: logs[welder_id] → dim_welders, logs[crew_id] → dim_crews, logs[project_id] → dim_projects; attendance_monthly nối qua welder_id + month; plan_monthly nối qua crew_id + project_id + month.</p>
        </Card>
        <Card title="DAX measures gợi ý">
          <pre className="overflow-x-auto whitespace-pre rounded bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">{DAX}</pre>
        </Card>
      </div>
      <Card title="Schema phẳng – bảng fact welding_iot_logs" sub="1 dòng = 1 thợ × 1 ngày × 1 Type Joint × 1 WPS. Giữ nguyên tên cột để dùng lại trong Power BI.">
        <table className="w-full">
          <thead><tr><th className="th">Cột</th><th className="th">Kiểu Power BI</th><th className="th">Mô tả</th></tr></thead>
          <tbody>{SCHEMA.map(([c, t, d]) => (
            <tr key={c}><td className="td font-mono text-xs font-medium">{c}</td><td className="td text-xs">{t}</td><td className="td text-xs text-slate-600">{d}</td></tr>
          ))}</tbody>
        </table>
      </Card>
      <Card title="Schema lớp mối hàn (bổ sung – tuỳ chọn)" sub="Quan hệ: logs[joint_id] → joint_master; joint_master[norm_code] → norm_master; qc_ndt[joint_id] → joint_master. Không có các bảng này → các tab cũ vẫn chạy bình thường.">
        <div className="grid gap-4 lg:grid-cols-2">
          {SCHEMA_JOINT.map((t) => (
            <div key={t.table}>
              <div className="mb-1 text-xs font-semibold text-slate-700">{t.table}</div>
              <table className="w-full">
                <tbody>{t.rows.map(([c, ty, d]) => (
                  <tr key={c}><td className="td font-mono text-xs font-medium">{c}</td><td className="td text-xs">{ty}</td><td className="td whitespace-normal text-xs text-slate-600">{d}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
