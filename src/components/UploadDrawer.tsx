"use client";
import { useState } from "react";
import {
  datasetFromLogs, exportCsv, normalizeAttendance, normalizeJoints, normalizeLogs, normalizeNdt, normalizeNorms, normalizePlans, parseFile,
  TEMPLATE_ATT_COLUMNS, TEMPLATE_JOINT_COLUMNS, TEMPLATE_LOG_COLUMNS, TEMPLATE_LOG_FULL_COLUMNS, TEMPLATE_NDT_COLUMNS, TEMPLATE_NORM_COLUMNS, TEMPLATE_PLAN_COLUMNS,
} from "@/lib/io";
import { Attendance, Dataset, JointMaster, NormMaster, PlanMonthly, QcNdt, WeldLog } from "@/lib/types";
import { fmt } from "@/lib/format";

export function downloadLogTemplate(ds: Dataset) {
  exportCsv(ds.logs.slice(0, 60) as unknown as Record<string, unknown>[], "welding_iot_logs.csv", TEMPLATE_LOG_COLUMNS);
}
export function downloadAttTemplate(ds: Dataset) {
  const last = ds.attendance.reduce((m, a) => (a.month > m ? a.month : m), "");
  exportCsv(ds.attendance.filter((a) => a.month === last) as unknown as Record<string, unknown>[], "attendance_monthly.csv", TEMPLATE_ATT_COLUMNS);
}
export function downloadPlanTemplate(ds: Dataset) {
  exportCsv(ds.plans.filter((p) => p.month === ds.plans[ds.plans.length - 1]?.month) as unknown as Record<string, unknown>[], "plan_monthly.csv", TEMPLATE_PLAN_COLUMNS);
}

/** Mẫu IoT đầy đủ (có Joint ID, loại phiên, giờ quét, A/V) – lấy các phiên có gắn mối */
function jointSample(ds: Dataset) {
  const ls = ds.logs.filter((l) => l.joint_id).slice(0, 60);
  const rw = ds.logs.filter((l) => l.session_type === "REWELD").slice(0, 2);
  return [...ls, ...rw];
}
export function downloadLogFullTemplate(ds: Dataset) {
  exportCsv(jointSample(ds) as unknown as Record<string, unknown>[], "welding_iot_logs_joint.csv", TEMPLATE_LOG_FULL_COLUMNS);
}
export function downloadJointTemplate(ds: Dataset) {
  const ids = new Set(jointSample(ds).map((l) => l.joint_id));
  const rows = ds.joints.filter((j) => ids.has(j.joint_id));
  exportCsv((rows.length ? rows : ds.joints.slice(0, 40)) as unknown as Record<string, unknown>[], "joint_master.csv", TEMPLATE_JOINT_COLUMNS);
}
export function downloadNormTemplate(ds: Dataset) {
  exportCsv(ds.norms as unknown as Record<string, unknown>[], "norm_master.csv", TEMPLATE_NORM_COLUMNS);
}
export function downloadNdtTemplate(ds: Dataset) {
  const ids = new Set(jointSample(ds).map((l) => l.joint_id));
  const rows = ds.ndt.filter((r) => ids.has(r.joint_id));
  exportCsv((rows.length ? rows : ds.ndt.slice(0, 40)) as unknown as Record<string, unknown>[], "qc_ndt.csv", TEMPLATE_NDT_COLUMNS);
}

export default function UploadDrawer({ open, onClose, base, current, onLoad }: {
  open: boolean; onClose: () => void; base: Dataset; current: Dataset; onLoad: (d: Dataset) => void;
}) {
  const [logs, setLogs] = useState<WeldLog[] | null>(null);
  const [plans, setPlans] = useState<PlanMonthly[] | null>(null);
  const [att, setAtt] = useState<Attendance[] | null>(null);
  const [joints, setJoints] = useState<JointMaster[] | null>(null);
  const [norms, setNorms] = useState<NormMaster[] | null>(null);
  const [ndt, setNdt] = useState<QcNdt[] | null>(null);
  const [useMockNorms, setUseMockNorms] = useState(true);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string }[]>([]);
  const [names, setNames] = useState<{ logs?: string; plans?: string; att?: string }>({});
  const [keepMockPlans, setKeepMockPlans] = useState(true);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmWarn, setConfirmWarn] = useState(false);

  if (!open) return null;

  const onLogs = async (f: File) => {
    setBusy(true); setMsg([]);
    try {
      const res = normalizeLogs(await parseFile(f));
      if (res.missing.length) { setMsg([{ tone: "err", text: `Thiếu cột bắt buộc: ${res.missing.join(", ")}` }]); setLogs(null); return; }
      setLogs(res.rows); setNames((n) => ({ ...n, logs: f.name }));
      const days = new Set(res.rows.map((r) => r.date)); const ws = new Set(res.rows.map((r) => r.welder_id));
      setMsg([{ tone: "ok", text: `✓ ${fmt(res.rows.length, 0)} dòng hợp lệ · ${ws.size} thợ · ${days.size} ngày` },
        ...res.errors.map((e) => ({ tone: "err" as const, text: e }))]);
    } catch (e) { setMsg([{ tone: "err", text: `Lỗi đọc file: ${(e as Error).message}` }]); } finally { setBusy(false); }
  };
  const onAtt = async (f: File) => {
    setBusy(true);
    try {
      const res = normalizeAttendance(await parseFile(f));
      if (res.missing.length) { setMsg((m) => [...m, { tone: "err", text: `File chấm công thiếu cột: ${res.missing.join(", ")}` }]); return; }
      setAtt(res.rows); setNames((n) => ({ ...n, att: f.name }));
      setMsg((m) => [...m, { tone: "ok", text: `✓ Chấm công: ${res.rows.length} dòng · ${fmt(res.rows.reduce((s, r) => s + r.so_cong, 0), 0)} công` }, ...res.errors.map((e) => ({ tone: "err" as const, text: e }))]);
    } catch (e) { setMsg((m) => [...m, { tone: "err", text: `Lỗi đọc file chấm công: ${(e as Error).message}` }]); } finally { setBusy(false); }
  };
  const onPlans = async (f: File) => {
    setBusy(true);
    try {
      const res = normalizePlans(await parseFile(f));
      if (res.missing.length) { setMsg((m) => [...m, { tone: "err", text: `File kế hoạch thiếu cột: ${res.missing.join(", ")}` }]); return; }
      setPlans(res.rows); setNames((n) => ({ ...n, plans: f.name }));
      setMsg((m) => [...m, { tone: "ok", text: `✓ Kế hoạch: ${res.rows.length} dòng` }]);
    } catch (e) { setMsg((m) => [...m, { tone: "err", text: `Lỗi đọc file kế hoạch: ${(e as Error).message}` }]); } finally { setBusy(false); }
  };
  const onTable = async (f: File, kind: "joint" | "norm" | "ndt") => {
    setBusy(true);
    const label = kind === "joint" ? "Weld map" : kind === "norm" ? "Định mức" : "QC/NDT";
    try {
      const raw = await parseFile(f);
      const res = kind === "joint" ? normalizeJoints(raw) : kind === "norm" ? normalizeNorms(raw) : normalizeNdt(raw);
      if (res.missing.length) { setMsg((m) => [...m, { tone: "err", text: `${label} thiếu cột: ${res.missing.join(", ")}` }]); return; }
      if (kind === "joint") setJoints(res.rows as JointMaster[]); else if (kind === "norm") setNorms(res.rows as NormMaster[]); else setNdt(res.rows as QcNdt[]);
      setMsg((m) => [...m, { tone: "ok", text: `✓ ${label}: ${fmt(res.rows.length, 0)} dòng (${f.name})` }, ...res.errors.map((e) => ({ tone: "err" as const, text: e }))]);
    } catch (e) { setMsg((m) => [...m, { tone: "err", text: `Lỗi đọc ${label}: ${(e as Error).message}` }]); } finally { setBusy(false); }
  };
  const fromApi = async () => {
    setBusy(true); setMsg([]);
    try {
      const r = await fetch(url, { headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      const arr = Array.isArray(j) ? j : Array.isArray(j.data) ? j.data : Array.isArray(j.logs) ? j.logs : [];
      const res = normalizeLogs(arr);
      if (res.missing.length) throw new Error(`Thiếu trường: ${res.missing.join(", ")}`);
      setLogs(res.rows); setNames((n) => ({ ...n, logs: url }));
      setMsg([{ tone: "ok", text: `✓ API: ${fmt(res.rows.length, 0)} dòng` }]);
    } catch (e) { setMsg([{ tone: "err", text: `Không nạp được từ API: ${(e as Error).message} (kiểm tra CORS / mạng nội bộ)` }]); } finally { setBusy(false); }
  };
  const apply = () => {
    if (!logs) return;
    const p = plans ?? (keepMockPlans ? base.plans : []);
    const src = names.logs?.startsWith("http") ? "api" : "upload";
    const d = datasetFromLogs(logs, p, base, `${names.logs}${att ? " + " + names.att : ""}${plans ? " + " + names.plans : ""}${joints ? " + weld map" : ""}`, src, att ?? []);
    const nm = norms ?? (useMockNorms && joints ? base.norms : []);
    // Cảnh báo đối chiếu
    const warn: string[] = [];
    if (joints || logs.some((l) => l.joint_id)) {
      const noJ = logs.filter((l) => !l.joint_id && ((l.arc_on_hours || 0) + (l.idle_hours || 0)) > 0);
      if (noJ.length) warn.push(`⚠ ${noJ.length} phiên có giờ hàn/chờ nhưng thiếu Joint ID (VD: ${noJ.slice(0, 5).map((l) => `${l.date} ${l.welder_id} ${l.machine_id}`).join("; ")}${noJ.length > 5 ? "…" : ""}) – các phiên này không tính PF / định mức.`);
    }
    if (joints) {
      const ids = new Set(joints.map((j) => j.joint_id));
      const miss = Array.from(new Set(logs.filter((l) => l.joint_id && !ids.has(l.joint_id)).map((l) => l.joint_id!)));
      if (miss.length) warn.push(`⚠ ${miss.length} Joint ID trong IoT không có trong weld map: ${miss.slice(0, 10).join(", ")}${miss.length > 10 ? "…" : ""}`);
      const codes = new Set(nm.map((n) => n.norm_code));
      const missN = Array.from(new Set(joints.filter((j) => !codes.has(j.norm_code)).map((j) => j.norm_code)));
      if (missN.length) warn.push(`⚠ ${missN.length} mã định mức chưa có trong bảng định mức: ${missN.slice(0, 10).join(", ")}`);
    }
    if (warn.length && !confirmWarn) { setMsg((m) => [...m, ...warn.map((t) => ({ tone: "err" as const, text: t })), { tone: "err", text: "Bấm 'Áp dụng dữ liệu' lần nữa để vẫn nạp." }]); setConfirmWarn(true); return; }
    onLoad({ ...d, joints: joints ?? [], norms: nm, ndt: ndt ?? [] });
    setLogs(null); setPlans(null); setAtt(null); setJoints(null); setNorms(null); setNdt(null); setMsg([]); setNames({}); setConfirmWarn(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40" onClick={onClose}>
      <aside className="h-full w-full max-w-xl overflow-y-auto bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-semibold">Tải lên file dữ liệu IoT (CSV/Excel)</h2>
          <button className="btn" onClick={onClose}>✕</button>
        </div>
        <div className="space-y-5 p-5 text-sm">
          <div className="rounded-lg bg-brand-50 p-3 text-xs text-slate-700">
            Dữ liệu chỉ xử lý trong trình duyệt (không gửi lên server, không ghi ngược về IoT backend).
            Header chấp nhận tên chuẩn (snake_case) hoặc tiếng Việt thường gặp (VD: <i>Mã ID thợ hàn, Type Joint, Ngày</i>).
            <div className="mt-2 flex flex-wrap gap-2">
              <button className="btn" onClick={() => downloadLogTemplate(current.source === "mock" ? current : base)}>⬇ Template welding_iot_logs.csv</button>
              <button className="btn" onClick={() => downloadAttTemplate(base)}>⬇ Template attendance_monthly.csv</button>
              <button className="btn" onClick={() => downloadPlanTemplate(base)}>⬇ Template plan_monthly.csv</button>
            </div>
          </div>

          <section>
            <h3 className="mb-1 font-semibold">1. File log IoT (bắt buộc)</h3>
            <p className="mb-2 text-xs text-slate-500">.csv / .xlsx (sheet đầu tiên) / .json · Bắt buộc: date, welder_id, deposited_weight_kg, arc_on_hours (thời gian hàn) · Nên có: idle_hours (thời gian chờ), project_id, crew_id</p>
            <input type="file" accept=".csv,.xlsx,.json,.txt" disabled={busy} onChange={(e) => e.target.files?.[0] && onLogs(e.target.files[0])}
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-brand-600 file:px-3 file:py-1.5 file:text-white" />
          </section>

          <section>
            <h3 className="mb-1 font-semibold">2. Bảng chấm công tháng (nên có)</h3>
            <p className="mb-2 text-xs text-slate-500">Cột: month (YYYY-MM), welder_id, welder_name, crew_id, so_cong · Không có → số công = số ngày có dữ liệu IoT</p>
            <input type="file" accept=".csv,.xlsx,.json" disabled={busy} onChange={(e) => e.target.files?.[0] && onAtt(e.target.files[0])}
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-emerald-700 file:px-3 file:py-1.5 file:text-white" />
          </section>

          <section>
            <h3 className="mb-1 font-semibold">3. Kế hoạch tháng (tuỳ chọn)</h3>
            <p className="mb-2 text-xs text-slate-500">Cột: month (YYYY-MM), project_id, crew_id, planned_kg, planned_inch_dia, planned_joints</p>
            <input type="file" accept=".csv,.xlsx,.json" disabled={busy} onChange={(e) => e.target.files?.[0] && onPlans(e.target.files[0])}
              className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-700 file:px-3 file:py-1.5 file:text-white" />
            {!plans && (
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={keepMockPlans} onChange={(e) => setKeepMockPlans(e.target.checked)} />
                Nếu không có file kế hoạch: giữ kế hoạch mẫu (để demo)
              </label>
            )}
          </section>

          <section className="rounded-lg border border-dashed border-brand-300 p-3">
            <h3 className="mb-1 font-semibold">5. Lớp mối hàn – Joint ID · weld map · định mức · NDT (tuỳ chọn)</h3>
            <p className="mb-2 text-xs text-slate-500">
              Kích hoạt 3 tab <b>Mối hàn & Định mức</b>, <b>Chất lượng & Reweld</b>, <b>Phiếu thợ hàn</b> và cột PF/Điểm. File IoT cần thêm cột tuỳ chọn:
              joint_id, session_type (NEW/REWELD), joint_status (DONE ở phiên kết thúc mối), start_time, end_time, avg_current_a, avg_voltage_v.
            </p>
            <div className="mb-3 flex flex-wrap gap-2">
              <button className="btn !text-xs" onClick={() => downloadLogFullTemplate(base)}>⬇ IoT có Joint ID</button>
              <button className="btn !text-xs" onClick={() => downloadJointTemplate(base)}>⬇ joint_master.csv</button>
              <button className="btn !text-xs" onClick={() => downloadNormTemplate(base)}>⬇ norm_master.csv</button>
              <button className="btn !text-xs" onClick={() => downloadNdtTemplate(base)}>⬇ qc_ndt.csv</button>
            </div>
            {([
              ["joint", "5a. Weld map (joint_master)", "joint_id, project_id, drawing_no, module, piece_mark, category (Primary/Secondary/MISC), weld_type, thickness_mm, length_mm, wps_id, ndt_pct, norm_code", joints],
              ["norm", "5b. Định mức (norm_master)", "norm_code, description, unit (m/mối), mhr_per_unit, wire_kg_per_unit, unit_cost_vnd (0 = ẩn tiền)", norms],
              ["ndt", "5c. Kết quả QC/NDT (qc_ndt)", "joint_id, date, method (UT/RT/MT/PT), result (ACC/REJ), tested_mm, defect_mm, welder_id", ndt],
            ] as const).map(([k, t, cols, v]) => (
              <div key={k} className="mb-2">
                <div className="text-xs font-medium text-slate-700">{t} {v ? <span className="text-emerald-700">✓ {v.length} dòng</span> : null}</div>
                <div className="mb-1 text-[11px] text-slate-500">{cols}</div>
                <input type="file" accept=".csv,.xlsx,.json" disabled={busy} onChange={(e) => e.target.files?.[0] && onTable(e.target.files[0], k)}
                  className="block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-brand-700 file:px-3 file:py-1 file:text-white" />
              </div>
            ))}
            {!norms && (
              <label className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={useMockNorms} onChange={(e) => setUseMockNorms(e.target.checked)} />
                Chưa có file định mức: dùng bảng trích định mức KCT Topside Rev9 (FCAW) có sẵn
              </label>
            )}
          </section>

          <section>
            <h3 className="mb-1 font-semibold">4. Hoặc nạp từ JSON / API feed (read-only)</h3>
            <p className="mb-2 text-xs text-slate-500">GET trả về mảng bản ghi cùng schema (hoặc {"{ data: [...] }"}). Endpoint cần cho phép CORS.</p>
            <div className="flex gap-2">
              <input className="sel flex-1" placeholder="https://iot.local/api/welding/logs?month=2026-12" value={url} onChange={(e) => setUrl(e.target.value)} />
              <button className="btn" disabled={!url || busy} onClick={fromApi}>Nạp</button>
            </div>
          </section>

          {msg.length > 0 && (
            <div className="space-y-1 rounded-lg border border-slate-200 p-3 text-xs">
              {msg.map((m, i) => <div key={i} className={m.tone === "ok" ? "text-emerald-700" : "text-red-600"}>{m.text}</div>)}
            </div>
          )}

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button className="btn" onClick={onClose}>Huỷ</button>
            <button className="btn-primary" disabled={!logs || busy} onClick={apply}>Áp dụng dữ liệu</button>
          </div>
        </div>
      </aside>
    </div>
  );
}
