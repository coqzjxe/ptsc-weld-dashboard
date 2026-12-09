// Lớp tính toán theo MỐI HÀN: weld map × định mức × phiên IoT × NDT
// PF = MHR định mức (mối đã hoàn thành, chia theo tỷ lệ kg của từng thợ) ÷ MHR thực tế (hàn + chờ của các phiên đó)
import { ALL, filterLogs } from "./aggregate";
import { Dataset, Filters, JointMaster, NormMaster, QcNdt, SCORE_BANDS } from "./types";

export type JStatus = "Chưa hàn" | "Đang hàn" | "Chờ NDT" | "Không đạt – chờ sửa" | "Đã sửa – chờ NDT lại" | "Đạt NDT" | "Hoàn thành";
export const STATUS_ORDER: JStatus[] = ["Chưa hàn", "Đang hàn", "Chờ NDT", "Không đạt – chờ sửa", "Đã sửa – chờ NDT lại", "Đạt NDT", "Hoàn thành"];
export const STATUS_TONE: Record<JStatus, "neutral" | "warning" | "serious" | "critical" | "good"> = {
  "Chưa hàn": "neutral", "Đang hàn": "warning", "Chờ NDT": "serious", "Không đạt – chờ sửa": "critical",
  "Đã sửa – chờ NDT lại": "serious", "Đạt NDT": "good", "Hoàn thành": "good",
};

export interface JointFact {
  j: JointMaster;
  norm?: NormMaster;
  qty: number; // khối lượng theo đơn vị định mức (m hoặc mối)
  lengthM: number;
  normMhr: number;
  normKg: number;
  normCost: number;
  newKg: number; newH: number; newArc: number;
  rwKg: number; rwH: number;
  sessions: number;
  welders: Map<string, { kg: number; h: number; name: string; crew: string }>;
  mainWelder: string; mainName: string; mainCrew: string;
  firstDate: string; doneDate: string;
  ndt: QcNdt[];
  status: JStatus;
  confirmed: boolean;
  confirmDate: string;
  lastRwDate: string;
}

const cache = new WeakMap<Dataset, Map<string, JointFact>>();
export function jointFacts(ds: Dataset): Map<string, JointFact> {
  const hit = cache.get(ds);
  if (hit) return hit;
  const norms = new Map(ds.norms.map((n) => [n.norm_code, n]));
  const m = new Map<string, JointFact>();
  for (const j of ds.joints) {
    const n = norms.get(j.norm_code);
    const lengthM = j.length_mm / 1000;
    const qty = n && /mối|moi|joint|ea/i.test(n.unit) ? 1 : lengthM;
    m.set(j.joint_id, {
      j, norm: n, qty, lengthM, normMhr: n ? n.mhr_per_unit * qty : NaN, normKg: n ? n.wire_kg_per_unit * qty : NaN, normCost: n ? n.unit_cost_vnd * qty : 0,
      newKg: 0, newH: 0, newArc: 0, rwKg: 0, rwH: 0, sessions: 0, welders: new Map(), mainWelder: "", mainName: "", mainCrew: "",
      firstDate: "", doneDate: "", ndt: [], status: "Chưa hàn", confirmed: false, confirmDate: "", lastRwDate: "",
    });
  }
  for (const l of ds.logs) {
    const f = l.joint_id ? m.get(l.joint_id) : undefined;
    if (!f) continue;
    const h = l.arc_on_hours + (l.idle_hours || 0);
    f.sessions++;
    if (l.session_type === "REWELD") { f.rwKg += l.deposited_weight_kg; f.rwH += h; if (l.date > f.lastRwDate) f.lastRwDate = l.date; continue; }
    f.newKg += l.deposited_weight_kg; f.newH += h; f.newArc += l.arc_on_hours;
    const w = f.welders.get(l.welder_id) ?? { kg: 0, h: 0, name: l.welder_name, crew: l.crew_id };
    w.kg += l.deposited_weight_kg; w.h += h; f.welders.set(l.welder_id, w);
    if (!f.firstDate || l.date < f.firstDate) f.firstDate = l.date;
    if (l.joint_status === "DONE" && l.date > f.doneDate) f.doneDate = l.date;
  }
  const ndtBy = new Map<string, QcNdt[]>();
  ds.ndt.forEach((r) => { const a = ndtBy.get(r.joint_id) ?? []; a.push(r); ndtBy.set(r.joint_id, a); });
  for (const f of m.values()) {
    f.ndt = (ndtBy.get(f.j.joint_id) ?? []).sort((a, b) => (a.date < b.date ? -1 : 1));
    let best = ""; let bk = -1;
    for (const [w, v] of f.welders) if (v.kg > bk) { bk = v.kg; best = w; }
    if (best) { const v = f.welders.get(best)!; f.mainWelder = best; f.mainName = v.name; f.mainCrew = v.crew; }
    const last = f.ndt[f.ndt.length - 1];
    if (!f.sessions && !f.ndt.length) f.status = "Chưa hàn";
    else if (!f.doneDate) f.status = "Đang hàn";
    else if (last?.result === "REJ") f.status = f.lastRwDate > last.date ? "Đã sửa – chờ NDT lại" : "Không đạt – chờ sửa";
    else if (last?.result === "ACC") f.status = "Đạt NDT";
    else f.status = f.j.ndt_pct >= 100 ? "Chờ NDT" : "Hoàn thành";
    f.confirmed = f.status === "Đạt NDT" || f.status === "Hoàn thành";
    f.confirmDate = f.status === "Đạt NDT" ? last!.date : f.status === "Hoàn thành" ? f.doneDate : "";
  }
  cache.set(ds, m);
  return m;
}

export const hasJointLayer = (ds: Dataset) => ds.joints.length > 0 && ds.logs.some((l) => l.joint_id);

// ---------- Thống kê theo nhóm (thợ / tổ / toàn bộ) ----------
export interface JStat {
  earned: number; // MHR định mức của phần mối đã hoàn thành
  actualH: number; // MHR thực tế tương ứng (NEW, mối đã hoàn thành)
  normKg: number; kgDone: number; // dây định mức vs thực tế (mối đã hoàn thành)
  newH: number; newKg: number; // toàn bộ phiên NEW có Joint ID
  rwH: number; rwKg: number; rwSessions: number;
  jointsDone: number; lengthDoneM: number;
  confirmedMhr: number; confirmedCost: number; confirmedJoints: number;
  ndtTested: number; ndtDefect: number; ndtCount: number; ndtRej: number;
  byCat: Record<string, { kg: number; earned: number; actual: number; normKg: number; n: number; m: number }>;
  byType: Record<string, { kg: number; earned: number; actual: number; normKg: number; n: number; m: number }>;
}
const newStat = (): JStat => ({
  earned: 0, actualH: 0, normKg: 0, kgDone: 0, newH: 0, newKg: 0, rwH: 0, rwKg: 0, rwSessions: 0, jointsDone: 0, lengthDoneM: 0,
  confirmedMhr: 0, confirmedCost: 0, confirmedJoints: 0, ndtTested: 0, ndtDefect: 0, ndtCount: 0, ndtRej: 0, byCat: {}, byType: {},
});

export type KeyFn = (welderId: string, crewId: string) => string;
export const byWelder: KeyFn = (w) => w;
export const byCrew: KeyFn = (_w, c) => c;
export const byAll: KeyFn = () => ALL;

/** Tháng của bộ lọc áp dụng: phiên theo ngày phiên; xác nhận theo ngày xác nhận; NDT theo ngày NDT */
export function jointStats(ds: Dataset, f: Filters, key: KeyFn): Map<string, JStat> {
  const facts = jointFacts(ds);
  const out = new Map<string, JStat>();
  const get = (k: string) => out.get(k) ?? out.set(k, newStat()).get(k)!;
  const q = f.welder.trim().toLowerCase();
  const crewOf = new Map(ds.welders.map((w) => [w.welder_id, w.crew_id]));
  const nameOf = new Map(ds.welders.map((w) => [w.welder_id, w.welder_name]));
  const okW = (wid: string, crew: string) => (f.crew === ALL || crew === f.crew) && (!q || wid.toLowerCase().includes(q) || (nameOf.get(wid) ?? "").toLowerCase().includes(q));
  const inMonth = (d: string) => f.month === ALL || d.startsWith(f.month);

  for (const l of filterLogs(ds.logs, f)) {
    const fa = l.joint_id ? facts.get(l.joint_id) : undefined;
    if (!fa) continue;
    const s = get(key(l.welder_id, l.crew_id));
    const h = l.arc_on_hours + (l.idle_hours || 0);
    if (l.session_type === "REWELD") { s.rwH += h; s.rwKg += l.deposited_weight_kg; s.rwSessions++; continue; }
    s.newH += h; s.newKg += l.deposited_weight_kg;
    if (l.joint_status === "DONE") s.jointsDone++;
    if (!fa.doneDate || !(fa.newKg > 0) || !isFinite(fa.normMhr)) continue;
    const share = l.deposited_weight_kg / fa.newKg;
    const e = fa.normMhr * share, nk = fa.normKg * share, len = fa.lengthM * share;
    s.earned += e; s.actualH += h; s.normKg += nk; s.kgDone += l.deposited_weight_kg; s.lengthDoneM += len;
    const c = (s.byCat[fa.j.category] ??= { kg: 0, earned: 0, actual: 0, normKg: 0, n: 0, m: 0 });
    c.kg += l.deposited_weight_kg; c.earned += e; c.actual += h; c.normKg += nk; c.m += len; if (l.joint_status === "DONE") c.n++;
    const t = (s.byType[fa.j.weld_type || "N/A"] ??= { kg: 0, earned: 0, actual: 0, normKg: 0, n: 0, m: 0 });
    t.kg += l.deposited_weight_kg; t.earned += e; t.actual += h; t.normKg += nk; t.m += len; if (l.joint_status === "DONE") t.n++;
  }
  // Khối lượng xác nhận (công thanh toán) – theo ngày xác nhận
  for (const fa of facts.values()) {
    if (!fa.confirmed || !inMonth(fa.confirmDate) || (f.project !== ALL && fa.j.project_id !== f.project) || !(fa.newKg > 0)) continue;
    for (const [wid, v] of fa.welders) {
      if (!okW(wid, v.crew)) continue;
      const s = get(key(wid, v.crew));
      const sh = v.kg / fa.newKg;
      if (isFinite(fa.normMhr)) s.confirmedMhr += fa.normMhr * sh;
      s.confirmedCost += fa.normCost * sh; s.confirmedJoints += sh;
    }
  }
  // NDT – theo ngày NDT
  for (const r of ds.ndt) {
    const fa = facts.get(r.joint_id);
    if (!inMonth(r.date) || (f.project !== ALL && fa?.j.project_id !== f.project)) continue;
    const wid = r.welder_id || fa?.mainWelder || "";
    if (!wid) continue;
    const crew = crewOf.get(wid) ?? fa?.mainCrew ?? "";
    if (!okW(wid, crew)) continue;
    const s = get(key(wid, crew));
    s.ndtCount++; s.ndtTested += r.tested_mm; s.ndtDefect += r.defect_mm; if (r.result === "REJ") s.ndtRej++;
  }
  return out;
}

// ---------- Chỉ số dẫn xuất ----------
export const pf = (s: JStat) => (s.actualH > 0 ? s.earned / s.actualH : NaN);
export const wireRatio = (s: JStat) => (s.normKg > 0 ? s.kgDone / s.normKg : NaN);
export const reweldPct = (s: JStat) => (s.newH + s.rwH > 0 ? (s.rwH / (s.newH + s.rwH)) * 100 : NaN);
/** Tỷ lệ sửa chữa theo chiều dài = defect_mm ÷ tested_mm */
export const rejRate = (s: JStat) => (s.ndtTested > 0 ? (s.ndtDefect / s.ndtTested) * 100 : NaN);

export function scoreParts(s: JStat) {
  const p = pf(s), w = wireRatio(s), rr = rejRate(s);
  const sPF = isFinite(p) ? Math.min(100, p * 100) : NaN;
  const sWire = isFinite(w) ? (w <= 1 ? 100 : Math.max(0, 100 - (w - 1) * 200)) : NaN;
  const sQ = isFinite(rr) ? Math.max(0, 100 - rr * 10) : s.actualH > 0 ? 100 : NaN; // chưa có NDT → không trừ
  return { sPF, sWire, sQ };
}
/** Điểm 0–100 = 50% PF + 20% tiêu hao dây + 30% chất lượng NDT */
export function score(s: JStat | undefined): number {
  if (!s) return NaN;
  const { sPF, sWire, sQ } = scoreParts(s);
  if (!isFinite(sPF)) return NaN;
  return 0.5 * sPF + 0.2 * (isFinite(sWire) ? sWire : 100) + 0.3 * (isFinite(sQ) ? sQ : 100);
}
export function scoreBand(v: number) { return isFinite(v) ? SCORE_BANDS.find((b) => v >= b.min)! : null; }

/** Lọc danh sách mối theo bộ lọc chung (tháng = có phiên / hoàn thành / NDT trong tháng) */
export function filterJoints(ds: Dataset, f: Filters): JointFact[] {
  const facts = jointFacts(ds);
  const q = f.welder.trim().toLowerCase();
  let touched: Set<string> | null = null;
  if (f.month !== ALL) {
    touched = new Set();
    for (const l of ds.logs) if (l.joint_id && l.date.startsWith(f.month)) touched.add(l.joint_id);
    for (const r of ds.ndt) if (r.date.startsWith(f.month)) touched.add(r.joint_id);
  }
  const out: JointFact[] = [];
  for (const fa of facts.values()) {
    if (f.project !== ALL && fa.j.project_id !== f.project) continue;
    if (touched && !touched.has(fa.j.joint_id)) continue;
    if (f.crew !== ALL && !Array.from(fa.welders.values()).some((w) => w.crew === f.crew)) continue;
    if (q && !fa.j.joint_id.toLowerCase().includes(q) && !Array.from(fa.welders.entries()).some(([id, w]) => id.toLowerCase().includes(q) || w.name.toLowerCase().includes(q))) continue;
    out.push(fa);
  }
  return out;
}
