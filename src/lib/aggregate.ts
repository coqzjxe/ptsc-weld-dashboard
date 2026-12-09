import {
  Attendance, Dataset, Filters, GRADES, JOINT_TYPES, LEGACY_NORM_KG_PER_DAY, PlanMonthly, SHIFT_HOURS, Welder, WeldLog,
} from "./types";

export const ALL = "ALL";

export function monthsOf(logs: WeldLog[], plans: PlanMonthly[] = []): string[] {
  const s = new Set<string>();
  logs.forEach((l) => s.add(l.date.slice(0, 7)));
  plans.forEach((p) => s.add(p.month));
  return Array.from(s).sort();
}

export function filterLogs(logs: WeldLog[], f: Filters, opts: { ignoreMonth?: boolean } = {}): WeldLog[] {
  const q = f.welder.trim().toLowerCase();
  return logs.filter((l) =>
    (opts.ignoreMonth || f.month === ALL || l.date.startsWith(f.month)) &&
    (f.project === ALL || l.project_id === f.project) &&
    (f.crew === ALL || l.crew_id === f.crew) &&
    (f.joint === ALL || l.joint_type === f.joint) &&
    (!q || l.welder_id.toLowerCase().includes(q) || l.welder_name.toLowerCase().includes(q)));
}

export function filterPlans(plans: PlanMonthly[], f: Filters, opts: { ignoreMonth?: boolean } = {}) {
  return plans.filter((p) =>
    (opts.ignoreMonth || f.month === ALL || p.month === f.month) &&
    (f.project === ALL || p.project_id === f.project) &&
    (f.crew === ALL || p.crew_id === f.crew));
}

// ---------- Metric bucket ----------
export interface Bucket {
  joints: number; length_m: number; inch_dia: number;
  run_m: number; design_m: number;
  lenR: number; // Σ mét đường hàn của các dòng có mét hàn (để tính số lớp)
  lenD: number; // Σ mét đường hàn của các dòng có mét bản vẽ (để tính % IoT/bản vẽ)
  kg: number; arc: number; power: number;
  idle: number; // Σ thời gian chờ (IoT)
  specW: number; // Σ(in_spec × arc) để tính bình quân gia quyền theo Arc-On
  days: Set<string>; // welder|date
}
export const newBucket = (): Bucket => ({ joints: 0, length_m: 0, inch_dia: 0, run_m: 0, design_m: 0, lenR: 0, lenD: 0, kg: 0, arc: 0, power: 0, idle: 0, specW: 0, days: new Set() });
export function add(b: Bucket, l: WeldLog) {
  b.joints += l.joint_count; b.length_m += l.weld_length_m;
  const run = l.weld_run_length_m || 0, des = l.design_weld_length_m || 0;
  b.run_m += run; b.design_m += des; if (run > 0) b.lenR += l.weld_length_m; if (des > 0) b.lenD += l.weld_length_m; b.inch_dia += l.inch_dia; b.kg += l.deposited_weight_kg;
  b.arc += l.arc_on_hours; b.idle += l.idle_hours || 0; b.power += l.arc_on_hours + (l.idle_hours || 0); b.specW += l.in_spec_pct * l.arc_on_hours;
  b.days.add(l.welder_id + "|" + l.date);
}
export const inSpec = (b: Bucket) => (b.arc > 0 ? b.specW / b.arc : NaN);
export const kgPerDay = (b: Bucket) => (b.days.size ? b.kg / b.days.size : NaN);
export const idPerDay = (b: Bucket) => (b.days.size ? b.inch_dia / b.days.size : NaN);
/** Số lớp hàn TB = mét hàn ÷ mét đường hàn */
export const passes = (b: Bucket) => (b.run_m > 0 && b.lenR > 0 ? b.run_m / b.lenR : NaN);
/** % mét đường hàn IoT so với bản vẽ */
export const pctVsDesign = (b: Bucket) => (b.design_m > 0 ? (b.lenD / b.design_m) * 100 : NaN);
/** mét đường hàn / thợ / ngày: ưu tiên mét bản vẽ nếu useDesign */
export const mPerDay = (b: Bucket, useDesign: boolean) => (b.days.size ? (useDesign ? b.design_m : b.length_m) / b.days.size : NaN);
export const mPerHour = (b: Bucket) => (b.arc > 0 ? b.length_m / b.arc : NaN);
export const utilPct = (b: Bucket) => (b.power > 0 ? (b.arc / b.power) * 100 : NaN);

/** Tổng giờ làm việc = thời gian hàn + thời gian chờ (IoT) */
export const workH = (b: Bucket) => b.power;
/** Arc-On % = thời gian hàn ÷ (hàn + chờ) */
export const arcPctWork = (b: Bucket) => (b.power > 0 ? (b.arc / b.power) * 100 : NaN);
/** kg / giờ làm việc */
export const kgPerWorkH = (b: Bucket) => (b.power > 0 ? b.kg / b.power : NaN);

// ---------- Số công (bảng chấm công) ----------
/** Chỉ mục công theo thợ × tháng: so_cong (chấm công; thiếu → số ngày có IoT) và tổng ngày IoT để phân bổ theo dự án */
export interface CongIndex { get: (wm: string) => { cong: number; iotDays: number } | undefined; hasAttendance: boolean }
export function congIndex(logs: WeldLog[], att: Attendance[]): CongIndex {
  const days = new Map<string, Set<string>>();
  logs.forEach((l) => { const k = l.welder_id + "|" + l.date.slice(0, 7); (days.get(k) ?? days.set(k, new Set()).get(k)!).add(l.date); });
  const a = new Map<string, number>();
  att.forEach((r) => a.set(r.welder_id + "|" + r.month, (a.get(r.welder_id + "|" + r.month) ?? 0) + r.so_cong));
  const m = new Map<string, { cong: number; iotDays: number }>();
  for (const [k, s] of days) m.set(k, { cong: a.get(k) ?? s.size, iotDays: s.size });
  return { get: (k) => m.get(k), hasAttendance: att.length > 0 };
}
/** Số công của 1 bucket = Σ(thợ×tháng) so_cong × (ngày IoT trong bucket ÷ tổng ngày IoT của thợ trong tháng) */
export function congOf(b: Bucket, idx: CongIndex): number {
  const cnt = new Map<string, number>();
  for (const d of b.days) { const [w, date] = d.split("|"); const k = w + "|" + date.slice(0, 7); cnt.set(k, (cnt.get(k) ?? 0) + 1); }
  let s = 0;
  for (const [k, n] of cnt) { const v = idx.get(k); s += v ? (v.cong * n) / v.iotDays : n; }
  return s;
}
/** KPI chính: kg / công */
export const kgPerCong = (b: Bucket, idx: CongIndex) => { const c = congOf(b, idx); return c > 0 ? b.kg / c : NaN; };
/** Tốc độ tiêu hao dây = kg ÷ giờ Arc-On */
/** Giờ chờ = giờ làm việc thực − Arc-On */
export const idleH = (b: Bucket) => b.idle;
export const kgPerArc = (b: Bucket) => (b.arc > 0 ? b.kg / b.arc : NaN);
export function gradeOf(kgCong: number) { return isFinite(kgCong) ? GRADES.find((g) => kgCong >= g.min)! : null; }

export function bucketOf(logs: WeldLog[]) { const b = newBucket(); logs.forEach((l) => add(b, l)); return b; }

export function groupBy(logs: WeldLog[], key: (l: WeldLog) => string) {
  const m = new Map<string, Bucket>();
  for (const l of logs) { const k = key(l); let b = m.get(k); if (!b) { b = newBucket(); m.set(k, b); } add(b, l); }
  return m;
}

// ---------- Welder status (Đang hoạt động / Chờ việc / Quá tải) ----------
export type LoadStatus = "overload" | "balanced" | "under";
export const LOAD_LABEL: Record<LoadStatus, string> = { overload: "Quá tải", balanced: "Cân bằng", under: "Chờ việc / Thiếu việc" };

export interface WelderLoad {
  welder: Welder;
  bucket: Bucket;
  daysPresent: number;
  idleDays: number; // ngày có Power-On nhưng Arc-On < 1h
  availHours: number;
  arcPerDay: number;
  idleHours: number; // Power-On − Arc-On
  utilAvail: number; // Arc-On / giờ khả dụng (%)
  status: LoadStatus;
  kgPerDay: number;
  projects: string[];
}

export function welderLoads(logs: WeldLog[], welders: Welder[]): WelderLoad[] {
  const byW = new Map<string, WeldLog[]>();
  logs.forEach((l) => { const a = byW.get(l.welder_id) ?? []; a.push(l); byW.set(l.welder_id, a); });
  const out: WelderLoad[] = [];
  for (const w of welders) {
    const ls = byW.get(w.welder_id);
    if (!ls || !ls.length) continue;
    const b = bucketOf(ls);
    const perDay = new Map<string, number>();
    ls.forEach((l) => perDay.set(l.date, (perDay.get(l.date) ?? 0) + l.arc_on_hours));
    const daysPresent = perDay.size;
    const idleDays = Array.from(perDay.values()).filter((h) => h < 1).length;
    const availHours = daysPresent * SHIFT_HOURS;
    const arcPerDay = b.arc / daysPresent;
    const idleRatio = idleDays / daysPresent;
    const status: LoadStatus = arcPerDay >= 3.9 ? "overload" : idleRatio >= 0.2 || arcPerDay < 2.0 ? "under" : "balanced";
    out.push({
      welder: w, bucket: b, daysPresent, idleDays, availHours, arcPerDay,
      idleHours: b.idle, utilAvail: (b.arc / availHours) * 100, status,
      kgPerDay: b.kg / daysPresent, projects: Array.from(new Set(ls.map((l) => l.project_id))).sort(),
    });
  }
  return out;
}

// ---------- KPI ----------
export function kpis(ds: Dataset, f: Filters) {
  const logs = filterLogs(ds.logs, f);
  const b = bucketOf(logs);
  const plans = filterPlans(ds.plans, f);
  const welderSet = new Set(ds.welders.filter((w) => f.crew === ALL || w.crew_id === f.crew).map((w) => w.welder_id));
  const loads = welderLoads(logs, ds.welders.filter((w) => welderSet.has(w.welder_id)));
  const lastDate = logs.reduce((m, l) => (l.date > m ? l.date : m), "");
  const lastDay = logs.filter((l) => l.date === lastDate);
  const activeLast = new Set(lastDay.filter((l) => l.arc_on_hours >= 1).map((l) => l.welder_id));
  const presentLast = new Set(lastDay.map((l) => l.welder_id));
  const crewActive = new Set(lastDay.filter((l) => l.arc_on_hours >= 1).map((l) => l.crew_id));
  return {
    b, plannedKg: plans.reduce((s, p) => s + p.planned_kg, 0), plannedID: plans.reduce((s, p) => s + p.planned_inch_dia, 0),
    loads, lastDate, activeLast: activeLast.size, waitingLast: presentLast.size - activeLast.size,
    crewActive: crewActive.size, crewTotal: new Set(logs.map((l) => l.crew_id)).size,
    underCount: loads.filter((x) => x.status === "under").length, overCount: loads.filter((x) => x.status === "overload").length,
  };
}

// ---------- Ngày làm việc trong tháng ----------
export function workdaysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  let n = 0;
  while (d.getUTCMonth() === m - 1) { if (d.getUTCDay() !== 0) n++; d.setUTCDate(d.getUTCDate() + 1); }
  return n;
}
export function workdaysElapsed(month: string, lastDate: string): number {
  if (!lastDate.startsWith(month)) return lastDate > month ? workdaysInMonth(month) : 0;
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  const end = new Date(lastDate + "T00:00:00Z");
  let n = 0;
  while (d <= end) { if (d.getUTCDay() !== 0) n++; d.setUTCDate(d.getUTCDate() + 1); }
  return n;
}

// ---------- Pivot Welder × Joint Type ----------
export interface PivotRow {
  key: string; welder_id: string; welder_name: string; crew_id: string; project: string;
  byJoint: Record<string, Bucket>; total: Bucket;
}
export function pivot(logs: WeldLog[], splitProject: boolean, colKey: (l: WeldLog) => string = (l) => l.joint_type): PivotRow[] {
  const rows = new Map<string, PivotRow>();
  const projs = new Map<string, Set<string>>();
  for (const l of logs) {
    const key = splitProject ? `${l.welder_id}|${l.project_id}` : l.welder_id;
    let row = rows.get(key);
    if (!row) {
      row = { key, welder_id: l.welder_id, welder_name: l.welder_name, crew_id: l.crew_id, project: l.project_id, byJoint: {}, total: newBucket() };
      rows.set(key, row); projs.set(key, new Set());
    }
    projs.get(key)!.add(l.project_id);
    const jb = (row.byJoint[colKey(l)] ??= newBucket());
    add(jb, l); add(row.total, l);
  }
  for (const [k, row] of rows) row.project = Array.from(projs.get(k)!).sort().join(", ");
  return Array.from(rows.values()).sort((a, b) => a.welder_id.localeCompare(b.welder_id));
}

export function jointTypesIn(logs: WeldLog[]): string[] {
  const known = JOINT_TYPES.map((j) => j.code as string);
  const s = new Set(logs.map((l) => l.joint_type));
  return [...known.filter((k) => s.has(k)), ...Array.from(s).filter((x) => !known.includes(x)).sort()];
}

export function normStatus(kgDay: number): "above" | "within" | "below" | "na" {
  if (!isFinite(kgDay)) return "na";
  if (kgDay > LEGACY_NORM_KG_PER_DAY.max) return "above";
  if (kgDay >= LEGACY_NORM_KG_PER_DAY.min) return "within";
  return "below";
}

// ---------- Capacity theo tổ (cho What-If) ----------
export interface CrewCapacity {
  crew_id: string; welders: string[]; plannedKg: number; capacityKg: number; loadPct: number;
  arc: number; idleHours: number; availHours: number; actualKg: number;
}
/**
 * capacityKg = Σ (năng suất lịch sử kg/ngày của từng thợ trong tổ) × số ngày công tháng × hệ số hiện diện 0.93
 * loadPct   = planned_kg / capacityKg
 */
export function crewCapacity(
  crews: string[], welderCrew: Record<string, string>, welderKgDay: Record<string, number>,
  plans: PlanMonthly[], month: string, monthLogs: WeldLog[],
): CrewCapacity[] {
  const wd = workdaysInMonth(month);
  const byCrew = groupBy(monthLogs, (l) => l.crew_id);
  return crews.map((c) => {
    const ws = Object.keys(welderCrew).filter((w) => welderCrew[w] === c);
    const cap = ws.reduce((s, w) => s + (welderKgDay[w] ?? 0) * wd * 0.93, 0);
    const planned = plans.filter((p) => p.month === month && p.crew_id === c).reduce((s, p) => s + p.planned_kg, 0);
    const b = byCrew.get(c) ?? newBucket();
    return {
      crew_id: c, welders: ws, plannedKg: planned, capacityKg: cap, loadPct: cap > 0 ? (planned / cap) * 100 : NaN,
      arc: b.arc, idleHours: b.idle, availHours: b.days.size * SHIFT_HOURS, actualKg: b.kg,
    };
  });
}

/** Năng suất "bình thường" của thợ: kg/ngày trên các ngày có Arc-On ≥ 1h (loại ngày chờ việc) */
export function welderNormalKgDay(logs: WeldLog[]): Record<string, number> {
  const perDay = new Map<string, { kg: number; arc: number }>();
  logs.forEach((l) => {
    const k = l.welder_id + "|" + l.date;
    const v = perDay.get(k) ?? { kg: 0, arc: 0 };
    v.kg += l.deposited_weight_kg; v.arc += l.arc_on_hours; perDay.set(k, v);
  });
  const acc: Record<string, { kg: number; n: number }> = {};
  for (const [k, v] of perDay) {
    if (v.arc < 1) continue;
    const w = k.split("|")[0];
    (acc[w] ??= { kg: 0, n: 0 }); acc[w].kg += v.kg; acc[w].n++;
  }
  const out: Record<string, number> = {};
  Object.entries(acc).forEach(([w, v]) => (out[w] = v.kg / v.n));
  return out;
}
