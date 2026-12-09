// Import / Export: CSV (papaparse) + XLSX (exceljs, nạp động khi cần)
import Papa from "papaparse";
import {
  ATT_COLUMNS, Attendance, Crew, Dataset, JOINT_COLUMNS, JointMaster, LOG_COLUMNS, LOG_JOINT_COLUMNS, NDT_COLUMNS, NORM_COLUMNS, NormMaster, QcNdt, MachineSnapshot, PLAN_COLUMNS, PlanMonthly, Project, Welder, WeldLog, WpsAlert,
} from "./types";

type Row = Record<string, unknown>;

// ---------------- EXPORT ----------------
type DownloadsNS = { save: (r: { filename: string; data: Blob }) => Promise<unknown> } | null;
let dlNs: Promise<DownloadsNS> | null = null;
/** Khi chạy trong Claude Artifact: dùng capability "downloads"; ngoài ra dùng thẻ <a download> */
function claudeDownloads(): Promise<DownloadsNS> {
  const c = (globalThis as unknown as { claude?: { use?: (n: string) => Promise<DownloadsNS> } }).claude;
  if (!c?.use) return Promise.resolve(null);
  return (dlNs ??= c.use("downloads").catch(() => null));
}
async function download(blob: Blob, filename: string) {
  const ns = await claudeDownloads();
  if (ns) {
    try { await ns.save({ filename, data: blob }); return; } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code === "declined" || code === "rate_limited") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportCsv(rows: Row[], filename: string, columns?: string[]) {
  const csv = Papa.unparse(rows, { columns });
  // BOM để Excel hiển thị đúng tiếng Việt (UTF-8)
  await download(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }), filename);
}

export async function exportXlsx(sheets: { name: string; rows: Row[]; columns?: string[] }[], filename: string) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "PTSC M&C – Welding Dashboard";
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    const cols = s.columns ?? (s.rows[0] ? Object.keys(s.rows[0]) : []);
    ws.columns = cols.map((c) => ({ header: c, key: c, width: Math.min(40, Math.max(10, c.length + 2)) }));
    s.rows.forEach((r) => ws.addRow(r));
    const h = ws.getRow(1);
    h.font = { bold: true, color: { argb: "FFFFFFFF" } };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0E3D7E" } };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    if (cols.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  }
  const buf = await wb.xlsx.writeBuffer();
  await download(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

// ---------------- IMPORT ----------------
/** Chấp nhận cả header tiếng Việt / biến thể thường gặp từ file xuất IoT */
const ALIASES: Record<string, string[]> = {
  date: ["date", "ngay", "ngày", "work_date", "ngay_han"],
  project_id: ["project_id", "project", "du_an", "dự án", "ma_du_an"],
  module_bay: ["module_bay", "module", "bay", "zone", "vi_tri"],
  crew_id: ["crew_id", "crew", "to", "tổ", "to_han", "tổ hàn"],
  welder_id: ["welder_id", "id_tho_han", "mã id thợ hàn", "ma_id_tho_han", "welder id", "id thợ hàn"],
  welder_name: ["welder_name", "ten_tho", "tên thợ", "ho_ten", "họ tên", "welder name"],
  machine_id: ["machine_id", "may_han", "máy hàn", "machine"],
  process: ["process", "phuong_phap", "phương pháp"],
  joint_type: ["joint_type", "type joint", "type_joint", "loai_moi_han", "loại mối hàn"],
  wps_id: ["wps_id", "wps", "wps no"],
  joint_count: ["joint_count", "so_moi_han", "số mối hàn", "joints"],
  weld_length_m: ["weld_length_m", "chieu_dai_m", "chiều dài (m)", "length_m", "mét đường hàn", "met_duong_han", "mét đường hàn thực tế"],
  weld_run_length_m: ["weld_run_length_m", "mét hàn", "met_han", "run_length_m", "arc_travel_m"],
  design_weld_length_m: ["design_weld_length_m", "mét bản vẽ", "met_ban_ve", "mét đường hàn theo bản vẽ", "design_length_m"],
  inch_dia: ["inch_dia", "inch-dia", "inch dia", "id"],
  deposited_weight_kg: ["deposited_weight_kg", "kg", "khoi_luong_kg", "khối lượng (kg)", "deposited_kg"],
  arc_on_hours: ["arc_on_hours", "arc_on", "arc-on (h)", "gio_ho_quang", "thời gian hàn", "thoi_gian_han", "giờ hàn"],
  idle_hours: ["idle_hours", "thời gian chờ", "thoi_gian_cho", "giờ chờ", "gio_cho", "idle"],
  power_on_hours: ["power_on_hours", "power_on", "power-on (h)", "gio_bat_may"],
  in_spec_pct: ["in_spec_pct", "% in-spec", "in_spec", "wps_compliance"],
  // lớp mối hàn
  joint_id: ["joint_id", "joint id", "ma_moi_han", "mã mối hàn", "mối hàn", "joint no", "joint"],
  session_type: ["session_type", "loai_phien", "loại phiên", "new/reweld", "type"],
  joint_status: ["joint_status", "trang_thai_moi", "trạng thái mối", "hoàn thành mối"],
  start_time: ["start_time", "bat_dau", "bắt đầu", "start", "giờ bắt đầu"],
  end_time: ["end_time", "ket_thuc", "kết thúc", "end", "giờ kết thúc"],
  avg_current_a: ["avg_current_a", "dong_han_tb", "dòng hàn tb (a)", "current_a", "ampe"],
  avg_voltage_v: ["avg_voltage_v", "dien_ap_tb", "điện áp tb (v)", "voltage_v", "volt"],
  drawing_no: ["drawing_no", "drawing", "ban_ve", "bản vẽ", "số bản vẽ"],
  piece_mark: ["piece_mark", "piece mark", "chi_tiet", "chi tiết"],
  category: ["category", "phan_loai", "phân loại", "primary/secondary"],
  weld_type: ["weld_type", "weld type", "loai_han", "loại hàn"],
  thickness_mm: ["thickness_mm", "thickness", "chieu_day", "chiều dày (mm)", "t (mm)"],
  length_mm: ["length_mm", "chieu_dai_mm", "chiều dài (mm)", "length (mm)"],
  ndt_pct: ["ndt_pct", "ndt %", "% ndt", "ndt"],
  norm_code: ["norm_code", "ma_dinh_muc", "mã định mức", "norm"],
  description: ["description", "mo_ta", "mô tả"],
  unit: ["unit", "don_vi", "đơn vị", "dvt", "đvt"],
  mhr_per_unit: ["mhr_per_unit", "mhr", "mhr/đv", "định mức mhr", "dinh_muc_mhr"],
  wire_kg_per_unit: ["wire_kg_per_unit", "kg_day", "kg dây/đv", "định mức dây (kg)", "wire_kg"],
  unit_cost_vnd: ["unit_cost_vnd", "don_gia", "đơn giá", "đơn giá (vnd)"],
  method: ["method", "phuong_phap_ndt", "phương pháp ndt", "ndt method"],
  result: ["result", "ket_qua", "kết quả"],
  tested_mm: ["tested_mm", "chieu_dai_kiem_tra", "chiều dài kiểm tra (mm)"],
  defect_mm: ["defect_mm", "chieu_dai_khuyet_tat", "chiều dài khuyết tật (mm)", "repair_mm"],
  // plan
  month: ["month", "thang", "tháng"],
  so_cong: ["so_cong", "số công", "cong", "công", "ngay_cong", "ngày công", "workdays"],
  planned_kg: ["planned_kg", "ke_hoach_kg", "kế hoạch (kg)"],
  planned_inch_dia: ["planned_inch_dia", "ke_hoach_inch_dia"],
  planned_joints: ["planned_joints", "ke_hoach_moi_han"],
};
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const ALIAS_LOOKUP = new Map<string, string>();
Object.entries(ALIASES).forEach(([k, arr]) => arr.forEach((a) => ALIAS_LOOKUP.set(norm(a), k)));

async function readRows(file: File): Promise<Row[]> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".txt")) {
    const text = await file.text();
    const res = Papa.parse<Row>(text.replace(/^﻿/, ""), { header: true, skipEmptyLines: true });
    return res.data;
  }
  if (name.endsWith(".xlsx")) {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => (headers[i] = String(c.text ?? "")));
    const rows: Row[] = [];
    ws.eachRow((row, idx) => {
      if (idx === 1) return;
      const o: Row = {};
      row.eachCell({ includeEmpty: true }, (c, i) => {
        if (!headers[i]) return;
        const v = c.value as unknown;
        o[headers[i]] = v instanceof Date ? v.toISOString().slice(0, 10)
          : v && typeof v === "object" && "result" in (v as Row) ? (v as Row).result : v;
      });
      rows.push(o);
    });
    return rows;
  }
  if (name.endsWith(".json")) return JSON.parse(await file.text());
  throw new Error("Định dạng chưa hỗ trợ. Dùng .csv, .xlsx hoặc .json");
}

function canon(rows: Row[]): Row[] {
  return rows.map((r) => {
    const o: Row = {};
    Object.entries(r).forEach(([k, v]) => { const c = ALIAS_LOOKUP.get(norm(k)) ?? k; o[c] = v; });
    return o;
  });
}
const num = (v: unknown) => {
  if (v === null || v === undefined || v === "") return 0;
  const n = typeof v === "number" ? v : Number(String(v).replace(/,/g, "."));
  return isFinite(n) ? n : 0;
};
function toDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/); // dd/mm/yyyy
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (/^\d{5}$/.test(s)) { const d = new Date(Date.UTC(1899, 11, 30) + Number(s) * 86400000); return d.toISOString().slice(0, 10); }
  return s;
}

const str = (v: unknown) => String(v ?? "").trim();

export interface ParseResult<T> { rows: T[]; errors: string[]; missing: string[] }

export function normalizeLogs(raw: Row[]): ParseResult<WeldLog> {
  const rows = canon(raw);
  const required: (keyof WeldLog)[] = ["date", "welder_id", "deposited_weight_kg", "arc_on_hours"];
  const present = new Set(rows[0] ? Object.keys(rows[0]) : []);
  const missing = required.filter((c) => !present.has(c));
  const errors: string[] = [];
  const out: WeldLog[] = [];
  if (missing.length) return { rows: [], errors, missing };
  rows.forEach((r, i) => {
    const date = toDate(r.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { if (errors.length < 20) errors.push(`Dòng ${i + 2}: ngày không hợp lệ "${r.date}"`); return; }
    const wid = String(r.welder_id ?? "").trim();
    if (!wid) { if (errors.length < 20) errors.push(`Dòng ${i + 2}: thiếu welder_id`); return; }
    const spec = num(r.in_spec_pct);
    let mo = String(r.month ?? "").trim();
    const mm = mo.match(/^(\d{1,2})[/.-](\d{4})$/); if (mm) mo = `${mm[2]}-${mm[1].padStart(2, "0")}`;
    if (!/^\d{4}-\d{2}$/.test(mo)) mo = date.slice(0, 7);
    out.push({
      date, month: mo, project_id: String(r.project_id ?? "N/A").trim(), module_bay: String(r.module_bay ?? "").trim(),
      crew_id: String(r.crew_id ?? "N/A").trim(), welder_id: wid, welder_name: String(r.welder_name ?? wid).trim(),
      machine_id: String(r.machine_id ?? "").trim(), process: String(r.process ?? "").trim().toUpperCase(),
      joint_type: String(r.joint_type ?? "").trim().toUpperCase(), wps_id: String(r.wps_id ?? "").trim(),
      joint_count: num(r.joint_count), weld_length_m: num(r.weld_length_m), weld_run_length_m: num(r.weld_run_length_m), design_weld_length_m: num(r.design_weld_length_m), inch_dia: num(r.inch_dia),
      deposited_weight_kg: num(r.deposited_weight_kg), arc_on_hours: num(r.arc_on_hours), idle_hours: r.idle_hours !== undefined && String(r.idle_hours).trim() !== "" ? num(r.idle_hours) : Math.max(0, num(r.power_on_hours) - num(r.arc_on_hours)), // file cũ: chờ = Power-On − Arc-On
      in_spec_pct: spec > 0 && spec <= 1 ? spec * 100 : spec, // chấp nhận 0–1 hoặc 0–100
      joint_id: str(r.joint_id), session_type: str(r.session_type).toUpperCase().startsWith("RE") ? "REWELD" : str(r.joint_id) ? "NEW" : "",
      joint_status: /^(done|hoàn thành|hoan thanh|x|1|yes|true)$/i.test(str(r.joint_status)) ? "DONE" : "",
      start_time: str(r.start_time), end_time: str(r.end_time), avg_current_a: num(r.avg_current_a), avg_voltage_v: num(r.avg_voltage_v),
    });
  });
  // Quy tắc: 1 thợ – 1 ngày – 1 dự án
  const pd = new Map<string, Set<string>>();
  out.forEach((l) => { const k = l.welder_id + "|" + l.date; (pd.get(k) ?? pd.set(k, new Set()).get(k)!).add(l.project_id); });
  const bad = Array.from(pd.entries()).filter(([, s]) => s.size > 1);
  if (bad.length) {
    errors.push(`⚠ ${bad.length} trường hợp thợ có > 1 dự án trong cùng 1 ngày (quy tắc: 1 ngày – 1 dự án):`);
    bad.slice(0, 15).forEach(([k, s]) => { const [w, d] = k.split("|"); errors.push(`  ${w} · ${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}: ${Array.from(s).join(", ")}`); });
    if (bad.length > 15) errors.push(`  … và ${bad.length - 15} trường hợp khác`);
  }
  return { rows: out, errors, missing: [] };
}

export function normalizeAttendance(raw: Row[]): ParseResult<Attendance> {
  const rows = canon(raw);
  const required: (keyof Attendance)[] = ["month", "welder_id", "so_cong"];
  const present = new Set(rows[0] ? Object.keys(rows[0]) : []);
  const missing = required.filter((c) => !present.has(c));
  if (missing.length) return { rows: [], errors: [], missing };
  const errors: string[] = [];
  const out: Attendance[] = [];
  rows.forEach((r, i) => {
    let m = String(r.month ?? "").trim();
    const mm = m.match(/^(\d{1,2})[/.-](\d{4})$/); if (mm) m = `${mm[2]}-${mm[1].padStart(2, "0")}`;
    if (/^\d{4}-\d{2}-\d{2}/.test(m)) m = m.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) { if (errors.length < 20) errors.push(`Dòng ${i + 2}: tháng không hợp lệ "${r.month}" (YYYY-MM hoặc MM/YYYY)`); return; }
    const wid = String(r.welder_id ?? "").trim();
    if (!wid) return;
    out.push({ month: m, welder_id: wid, welder_name: String(r.welder_name ?? "").trim(), crew_id: String(r.crew_id ?? "").trim(), so_cong: num(r.so_cong) });
  });
  return { rows: out, errors, missing: [] };
}

export function normalizePlans(raw: Row[]): ParseResult<PlanMonthly> {
  const rows = canon(raw);
  const required: (keyof PlanMonthly)[] = ["month", "crew_id", "planned_kg"];
  const present = new Set(rows[0] ? Object.keys(rows[0]) : []);
  const missing = required.filter((c) => !present.has(c));
  if (missing.length) return { rows: [], errors: [], missing };
  return {
    rows: rows.map((r) => ({
      month: toDate(String(r.month).length === 7 ? `${r.month}-01` : r.month).slice(0, 7),
      project_id: String(r.project_id ?? "N/A").trim(), crew_id: String(r.crew_id).trim(),
      planned_kg: num(r.planned_kg), planned_inch_dia: num(r.planned_inch_dia), planned_joints: num(r.planned_joints),
    })), errors: [], missing: [],
  };
}

function need(rows: Row[], required: string[]): string[] {
  const present = new Set(rows[0] ? Object.keys(rows[0]) : []);
  return required.filter((c) => !present.has(c));
}
export function normalizeJoints(raw: Row[]): ParseResult<JointMaster> {
  const rows = canon(raw);
  const missing = need(rows, ["joint_id", "norm_code", "length_mm"]);
  if (missing.length) return { rows: [], errors: [], missing };
  const out: JointMaster[] = [];
  const seen = new Set<string>(); const errors: string[] = [];
  rows.forEach((r, i) => {
    const id = str(r.joint_id); if (!id) return;
    if (seen.has(id) && errors.length < 20) errors.push(`Dòng ${i + 2}: trùng joint_id ${id}`);
    seen.add(id);
    const cat = str(r.category).toLowerCase();
    out.push({
      joint_id: id, project_id: str(r.project_id) || "N/A", drawing_no: str(r.drawing_no), module: str(r.module_bay ?? r.module), piece_mark: str(r.piece_mark),
      category: cat.startsWith("p") ? "Primary" : cat.startsWith("s") ? "Secondary" : cat ? "MISC" : "Secondary",
      weld_type: str(r.weld_type ?? r.joint_type).toUpperCase(), thickness_mm: num(r.thickness_mm), length_mm: num(r.length_mm),
      wps_id: str(r.wps_id), ndt_pct: num(r.ndt_pct) > 0 && num(r.ndt_pct) <= 1 ? num(r.ndt_pct) * 100 : num(r.ndt_pct), norm_code: str(r.norm_code),
    });
  });
  return { rows: out, errors, missing: [] };
}
export function normalizeNorms(raw: Row[]): ParseResult<NormMaster> {
  const rows = canon(raw);
  const missing = need(rows, ["norm_code", "mhr_per_unit"]);
  if (missing.length) return { rows: [], errors: [], missing };
  return {
    rows: rows.filter((r) => str(r.norm_code)).map((r) => ({
      norm_code: str(r.norm_code), description: str(r.description), unit: str(r.unit) || "m",
      mhr_per_unit: num(r.mhr_per_unit), wire_kg_per_unit: num(r.wire_kg_per_unit), unit_cost_vnd: num(r.unit_cost_vnd),
    })), errors: [], missing: [],
  };
}
export function normalizeNdt(raw: Row[]): ParseResult<QcNdt> {
  const rows = canon(raw);
  const missing = need(rows, ["joint_id", "result"]);
  if (missing.length) return { rows: [], errors: [], missing };
  return {
    rows: rows.filter((r) => str(r.joint_id)).map((r) => {
      const res = str(r.result).toUpperCase();
      return {
        joint_id: str(r.joint_id), date: toDate(r.date), method: str(r.method).toUpperCase(),
        result: /^(REJ|NG|FAIL|KHÔNG ĐẠT|KHONG DAT|R)/.test(res) ? "REJ" : "ACC",
        tested_mm: num(r.tested_mm), defect_mm: num(r.defect_mm), welder_id: str(r.welder_id),
      };
    }), errors: [], missing: [],
  };
}

export async function parseFile(file: File) { return readRows(file); }

/** Dựng Dataset đầy đủ từ log upload (dim table suy ra từ fact table) */
export function datasetFromLogs(logs: WeldLog[], plans: PlanMonthly[], base: Dataset, label: string, source: Dataset["source"] = "upload", attendance: Attendance[] = []): Dataset {
  const knownW = new Map(base.welders.map((w) => [w.welder_id, w]));
  const wMap = new Map<string, Welder>();
  const procs = new Map<string, Set<string>>();
  logs.forEach((l) => {
    if (!wMap.has(l.welder_id)) wMap.set(l.welder_id, { welder_id: l.welder_id, welder_name: l.welder_name, crew_id: l.crew_id, qualifications: [], primary_process: l.process });
    if (l.process) (procs.get(l.welder_id) ?? procs.set(l.welder_id, new Set()).get(l.welder_id)!).add(l.process);
  });
  for (const w of wMap.values()) {
    const k = knownW.get(w.welder_id);
    w.qualifications = k?.qualifications ?? Array.from(procs.get(w.welder_id) ?? []).map((p) => `${p}`);
  }
  const knownC = new Map(base.crews.map((c) => [c.crew_id, c]));
  const crews: Crew[] = Array.from(new Set(logs.map((l) => l.crew_id))).sort().map((c) => knownC.get(c) ?? { crew_id: c, crew_name: `Tổ ${c}`, leader: "", discipline: "" });
  const knownP = new Map(base.projects.map((p) => [p.project_id, p]));
  const projects: Project[] = Array.from(new Set(logs.map((l) => l.project_id))).sort().map((p) => knownP.get(p) ?? { project_id: p, project_name: p, client: "" });

  // Snapshot máy suy ra từ ngày dữ liệu cuối cùng
  const last = logs.reduce((m, l) => (l.date > m ? l.date : m), "");
  const mm = new Map<string, MachineSnapshot>();
  logs.forEach((l) => {
    if (!l.machine_id) return;
    const cur = mm.get(l.machine_id);
    const onLast = l.date === last;
    if (!cur || l.date >= cur.last_seen.slice(0, 10)) {
      mm.set(l.machine_id, {
        machine_id: l.machine_id, model: "", bay: l.module_bay || "N/A", project_id: l.project_id,
        welder_id: l.welder_id, status: onLast ? (l.arc_on_hours >= 1 ? "welding" : "idle") : "offline",
        current_a: null, voltage_v: null, last_seen: l.date + "T17:00:00",
      });
    }
  });
  const alerts: WpsAlert[] = logs.filter((l) => l.in_spec_pct > 0 && l.in_spec_pct < 90).map((l): WpsAlert => ({
    ts: l.date + "T00:00:00", welder_id: l.welder_id, welder_name: l.welder_name, machine_id: l.machine_id, project_id: l.project_id,
    wps_id: l.wps_id, parameter: "% In-Spec (tổng hợp ngày)", value: Math.round(l.in_spec_pct * 10) / 10, min: 90, max: 100, unit: "%",
    severity: l.in_spec_pct < 84 ? "critical" : "warning",
  })).sort((a, b) => (a.ts < b.ts ? 1 : -1));

  return { logs, welders: Array.from(wMap.values()), crews, projects, plans, attendance, joints: [], norms: [], ndt: [], machines: Array.from(mm.values()), alerts, source, sourceLabel: label };
}

export const TEMPLATE_LOG_COLUMNS = LOG_COLUMNS as string[];
export const TEMPLATE_PLAN_COLUMNS = PLAN_COLUMNS as string[];
export const TEMPLATE_ATT_COLUMNS = ATT_COLUMNS as string[];
export const TEMPLATE_LOG_FULL_COLUMNS = [...LOG_COLUMNS, ...LOG_JOINT_COLUMNS] as string[];
export const TEMPLATE_JOINT_COLUMNS = JOINT_COLUMNS as string[];
export const TEMPLATE_NORM_COLUMNS = NORM_COLUMNS as string[];
export const TEMPLATE_NDT_COLUMNS = NDT_COLUMNS as string[];
