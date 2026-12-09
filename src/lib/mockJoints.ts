// Lớp mối hàn MOCK (weld map + định mức + NDT + reweld) – chạy sau khi đã sinh log IoT.
// Dùng RNG riêng → không làm thay đổi bộ số liệu IoT gốc đã có.
import { JointMaster, NormMaster, QcNdt, WeldLog } from "./types";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r = rng(20261207);
const between = (a: number, b: number) => a + (b - a) * r();
const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
function weighted<T>(items: [T, number][]): T {
  const tot = items.reduce((s, [, w]) => s + w, 0);
  let x = r() * tot;
  for (const [v, w] of items) { if ((x -= w) <= 0) return v; }
  return items[items.length - 1][0];
}
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

/** Định mức trích Rev9 (Mhr/m, FCAW, không phân tư thế – lấy giá trị cơ sở); kg dây/m ước tính theo tiết diện mối */
export const MOCK_NORMS: NormMaster[] = [
  { norm_code: "FW10", description: "Fillet leg 10", unit: "m", mhr_per_unit: 0.65, wire_kg_per_unit: 0.5, unit_cost_vnd: 0 },
  { norm_code: "FW12", description: "Fillet leg 12", unit: "m", mhr_per_unit: 0.93, wire_kg_per_unit: 0.8, unit_cost_vnd: 0 },
  { norm_code: "BV10", description: "Single bevel butt t=10", unit: "m", mhr_per_unit: 2.23, wire_kg_per_unit: 1.3, unit_cost_vnd: 0 },
  { norm_code: "BV15", description: "Single bevel butt t=15", unit: "m", mhr_per_unit: 3.53, wire_kg_per_unit: 2.2, unit_cost_vnd: 0 },
  { norm_code: "BV20", description: "Single bevel butt t=20", unit: "m", mhr_per_unit: 4.65, wire_kg_per_unit: 3.2, unit_cost_vnd: 0 },
  { norm_code: "PJP15", description: "PJP t=15 (tạm tính 60% BV15)", unit: "m", mhr_per_unit: 2.12, wire_kg_per_unit: 1.3, unit_cost_vnd: 0 },
];
const NORM = new Map(MOCK_NORMS.map((n) => [n.norm_code, n]));

const STRUCT_CREWS = new Set(["T01", "T02", "T03", "T04", "T05"]);
const AV: Record<string, { a: [number, number]; v: [number, number] }> = {
  FCAW: { a: [190, 260], v: [25, 31] }, SMAW: { a: [100, 160], v: [21, 26] },
  GTAW: { a: [80, 140], v: [10, 15] }, SAW: { a: [450, 650], v: [30, 36] },
};
const DRAW_PREFIX: Record<string, string> = { "BLB-WHP": "BLB-ST", "LDV-CPP": "LDV-ST", "OWF-JKT": "OWF-JK" };
const MODULES: Record<string, string[]> = {
  "BLB-WHP": ["Topside M1", "Topside M2", "Cellar Deck"],
  "LDV-CPP": ["Process Module", "Deck Panel", "Pipe Rack"],
  "OWF-JKT": ["Jacket Row A", "Jacket Row B", "Leg/Brace"],
};

function newJointSpec(project: string, process: string, seq: number): JointMaster {
  const category = weighted<string>([["Primary", 30], ["Secondary", 50], ["MISC", 20]]);
  const wt = category === "MISC" ? weighted<string>([["FW", 85], ["PJP", 15]]) : weighted<string>([["FW", 45], ["CJP", 35], ["PJP", 20]]);
  let code: string, th: number;
  if (wt === "FW") { const big = r() < 0.35; th = big ? 12 : 10; code = big ? "FW12" : "FW10"; }
  else if (wt === "PJP") { th = 15; code = "PJP15"; }
  else { th = weighted<number>([[10, 30], [15, 45], [20, 25]]); code = `BV${th}`; }
  const n = NORM.get(code)!;
  const normKg = between(2, 9);
  const lengthM = normKg / n.wire_kg_per_unit;
  const ndt = category === "Primary" ? 100 : category === "Secondary" ? 20 : 10;
  const procCode = process === "SAW" ? (wt === "FW" || wt === "PJP" ? "FCAW" : "SAW") : process === "SMAW" ? "SMAW" : "FCAW";
  return {
    joint_id: `J-${String(seq).padStart(4, "0")}`, project_id: project,
    drawing_no: `${DRAW_PREFIX[project] ?? project}-${String(1100 + Math.floor(seq / 12)).padStart(4, "0")}`,
    module: pick(MODULES[project] ?? ["Module"]), piece_mark: `PM-${String(100 + Math.floor(seq / 4)).padStart(4, "0")}`,
    category, weld_type: wt, thickness_mm: th, length_mm: Math.round(lengthM * 1000),
    wps_id: `WPS-S-${procCode}-${({ SAW: "04", SMAW: "01", FCAW: "03" } as Record<string, string>)[procCode]}`, ndt_pct: ndt, norm_code: code,
  };
}

const toHM = (h: number) => { const m = Math.round(h * 60); return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };
const addDays = (d: string, n: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); if (x.getUTCDay() === 0) x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };

function splitLog(l: WeldLog, f: number): [WeldLog, WeldLog] {
  const a = { ...l }, b = { ...l };
  const keys: (keyof WeldLog)[] = ["deposited_weight_kg", "arc_on_hours", "idle_hours", "joint_count", "weld_length_m", "weld_run_length_m", "design_weld_length_m", "inch_dia"];
  for (const k of keys) {
    const v = (l[k] as number) || 0;
    const va = k === "joint_count" ? 0 : round(v * f, 2);
    (a as unknown as Record<string, number>)[k] = va;
    (b as unknown as Record<string, number>)[k] = k === "joint_count" ? v : round(v - va, 2);
  }
  return [a, b];
}

export function addJointLayer(logs: WeldLog[], spec: Record<string, number>, process: Record<string, string>, end: string) {
  const joints: JointMaster[] = [];
  let seq = 1;
  const jmap = new Map<string, JointMaster>();
  const wireF: Record<string, number> = {};
  const out: WeldLog[] = [];
  const doneInfo = new Map<string, { date: string; welder: string }>();

  // ---- Pass 1: chia phiên theo mối (NEW) ----
  const byW = new Map<string, WeldLog[]>();
  logs.forEach((l) => { const a = byW.get(l.welder_id) ?? []; a.push(l); byW.set(l.welder_id, a); });
  for (const [wid, ls] of byW) {
    ls.sort((a, b) => (a.date < b.date ? -1 : 1));
    const structural = STRUCT_CREWS.has(ls[0].crew_id);
    const proc = process[wid] ?? "FCAW";
    const wf = (wireF[wid] = between(0.88, 1.18));
    const curBy = new Map<string, { j: JointMaster; need: number; got: number } | null>();
    let cur: { j: JointMaster; need: number; got: number } | null = null;
    for (const l of ls) {
      const startH = 7.5 + between(0, 0.35);
      const base = (x: WeldLog, s: number) => {
        const dur = x.arc_on_hours + x.idle_hours;
        const outlier = r() < 0.03;
        const av = AV[String(x.process)] ?? AV.FCAW;
        x.start_time = toHM(s); x.end_time = toHM(s + dur);
        x.avg_current_a = x.arc_on_hours > 0.05 ? Math.round(between(...av.a) * (outlier ? between(1.08, 1.2) : 1)) : 0;
        x.avg_voltage_v = x.arc_on_hours > 0.05 ? round(between(...av.v), 1) : 0;
        return s + dur;
      };
      if (!structural) {
        const x = { ...l, joint_id: "", session_type: "", joint_status: "" };
        base(x, startH); out.push(x); continue;
      }
      if (l.deposited_weight_kg <= 0.05) {
        // phiên có thời gian nhưng gần như không ra dây → vẫn gắn vào mối đang hàn
        cur = curBy.get(l.project_id) ?? null;
        if (!cur) {
          const j = newJointSpec(l.project_id, proc, seq++);
          joints.push(j); jmap.set(j.joint_id, j);
          const n = NORM.get(j.norm_code)!;
          cur = { j, need: (j.length_mm / 1000) * n.wire_kg_per_unit * wf * between(0.95, 1.05), got: 0 };
          curBy.set(l.project_id, cur);
        }
        cur.got += l.deposited_weight_kg;
        const x = { ...l, joint_id: cur.j.joint_id, session_type: "NEW", joint_status: "", joint_type: cur.j.weld_type, wps_id: cur.j.wps_id, process: cur.j.wps_id.split("-")[2], joint_count: 0 };
        base(x, startH); out.push(x); continue;
      }
      cur = curBy.get(l.project_id) ?? null;
      let rest: WeldLog = { ...l };
      let t = startH;
      let guard = 0;
      while (rest.deposited_weight_kg > 0.05 && guard++ < 10) {
        if (!cur || cur.j.project_id !== rest.project_id) {
          const j = newJointSpec(rest.project_id, proc, seq++);
          joints.push(j); jmap.set(j.joint_id, j);
          const n = NORM.get(j.norm_code)!;
          cur = { j, need: (j.length_mm / 1000) * n.wire_kg_per_unit * wf * between(0.95, 1.05), got: 0 };
        }
        const remain = cur.need - cur.got;
        if (rest.deposited_weight_kg <= remain + 0.05) {
          const fin = rest.deposited_weight_kg >= remain - 0.05;
          const x = { ...rest, joint_id: cur.j.joint_id, session_type: "NEW", joint_status: fin ? "DONE" : "", joint_type: cur.j.weld_type, wps_id: cur.j.wps_id, process: cur.j.wps_id.split("-")[2], joint_count: fin ? 1 : 0 };
          cur.got += rest.deposited_weight_kg;
          t = base(x, t); out.push(x);
          if (x.joint_status === "DONE") { doneInfo.set(cur.j.joint_id, { date: x.date, welder: wid }); cur = null; }
          break;
        }
        const f = remain / rest.deposited_weight_kg;
        const [a, b] = splitLog(rest, f);
        const x = { ...a, joint_id: cur.j.joint_id, session_type: "NEW", joint_status: "DONE", joint_type: cur.j.weld_type, wps_id: cur.j.wps_id, process: cur.j.wps_id.split("-")[2], joint_count: 1 };
        t = base(x, t); out.push(x);
        doneInfo.set(cur.j.joint_id, { date: x.date, welder: wid });
        cur = null; rest = b;
      }
      curBy.set(l.project_id, cur);
    }
  }

  // ---- Pass 2: NDT + REWELD ----
  const ndt: QcNdt[] = [];
  const method = (j: JointMaster) => (j.weld_type === "FW" ? "MT" : "UT");
  const rows = out; // tham chiếu để chèn phiên reweld
  const byWelderIdx = () => {
    const m = new Map<string, number[]>();
    rows.forEach((l, i) => { const a = m.get(l.welder_id) ?? []; a.push(i); m.set(l.welder_id, a); });
    return m;
  };
  const rejects: { j: JointMaster; welder: string; date: string }[] = [];
  for (const j of joints) {
    const d = doneInfo.get(j.joint_id);
    if (!d) continue;
    const tested = j.ndt_pct >= 100 || r() < j.ndt_pct / 100;
    if (!tested) continue;
    const date = addDays(d.date, Math.round(between(1, 3)));
    if (date > end) continue; // chờ NDT
    const pRej = 0.02 + Math.max(0, (98.5 - (spec[d.welder] ?? 93)) / 10.5) * 0.06;
    const rej = r() < pRej;
    const L = j.length_mm * (j.ndt_pct >= 100 ? 1 : between(0.3, 1));
    ndt.push({ joint_id: j.joint_id, date, method: method(j), result: rej ? "REJ" : "ACC", tested_mm: Math.round(L), defect_mm: rej ? Math.round(between(40, Math.min(400, L * 0.4))) : 0, welder_id: d.welder });
    if (rej) rejects.push({ j, welder: d.welder, date });
  }
  for (const rj of rejects) {
    const idx = byWelderIdx().get(rj.welder) ?? [];
    const i = idx.find((k) => rows[k].date > rj.date && rows[k].arc_on_hours > 0.5 && rows[k].project_id === rj.j.project_id);
    if (i === undefined) continue; // chưa sửa
    const src = rows[i];
    const actual = rows.filter((x) => x.joint_id === rj.j.joint_id).reduce((s, x) => s + x.arc_on_hours + x.idle_hours, 0);
    const want = Math.min((src.arc_on_hours + src.idle_hours) * 0.4, actual * between(0.15, 0.3));
    const f = Math.max(0.08, want / (src.arc_on_hours + src.idle_hours));
    const [a, b] = splitLog(src, f);
    const rw: WeldLog = { ...a, joint_id: rj.j.joint_id, session_type: "REWELD", joint_status: "DONE", joint_type: rj.j.weld_type, wps_id: rj.j.wps_id, process: rj.j.wps_id.split("-")[2], joint_count: 0 };
    const [h, m] = (src.start_time ?? "07:30").split(":").map(Number);
    const s0 = h + m / 60;
    rw.start_time = toHM(s0); rw.end_time = toHM(s0 + rw.arc_on_hours + rw.idle_hours);
    b.start_time = rw.end_time;
    rows.splice(i, 1, rw, b);
    const rd = addDays(rw.date, 1);
    if (rd <= end) ndt.push({ joint_id: rj.j.joint_id, date: rd, method: method(rj.j), result: "ACC", tested_mm: Math.round(rj.j.length_mm), defect_mm: 0, welder_id: rj.welder });
  }

  // ---- Backlog chưa hàn (~40 mối / dự án) ----
  const projects = Array.from(new Set(logs.map((l) => l.project_id))).sort();
  for (const p of projects) for (let k = 0; k < 40; k++) { const j = newJointSpec(p, p === "OWF-JKT" ? "SAW" : "FCAW", seq++); joints.push(j); }

  ndt.sort((a, b) => (a.date < b.date ? -1 : 1));
  return { logs: rows, joints, norms: MOCK_NORMS, ndt };
}
