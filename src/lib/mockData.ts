// Bộ dữ liệu mẫu (MOCK) mô phỏng xuất file từ nền tảng IoT máy hàn tại yard PTSC M&C.
// Sinh theo seed cố định → mỗi lần mở ra cùng một kết quả.
import { addJointLayer } from "./mockJoints";
import { Attendance,
  Crew, Dataset, JointType, MachineSnapshot, PlanMonthly, Process, Project, Welder, WeldLog, WpsAlert,
} from "./types";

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
const r = rng(20261206);
const between = (a: number, b: number) => a + (b - a) * r();
const pick = <T,>(arr: T[]) => arr[Math.floor(r() * arr.length)];
function weighted<T>(items: [T, number][]): T {
  const tot = items.reduce((s, [, w]) => s + w, 0);
  let x = r() * tot;
  for (const [v, w] of items) { if ((x -= w) <= 0) return v; }
  return items[items.length - 1][0];
}
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export const PROJECTS: Project[] = [
  { project_id: "BLB-WHP", project_name: "Block B – Wellhead Platform (Topside)", client: "Operator A" },
  { project_id: "LDV-CPP", project_name: "CPP Topside – Process Module", client: "Operator B" },
  { project_id: "OWF-JKT", project_name: "Offshore Wind – Jacket Foundations", client: "Operator C" },
];

export const CREWS: Crew[] = [
  { crew_id: "T01", crew_name: "Tổ hàn 1 – Kết cấu", leader: "Nguyễn Văn Hùng", discipline: "Kết cấu (Structural)" },
  { crew_id: "T02", crew_name: "Tổ hàn 2 – Kết cấu", leader: "Trần Minh Tuấn", discipline: "Kết cấu (Structural)" },
  { crew_id: "T03", crew_name: "Tổ hàn 3 – Kết cấu", leader: "Lê Quốc Bảo", discipline: "Kết cấu (Structural)" },
  { crew_id: "T04", crew_name: "Tổ hàn 4 – Kết cấu", leader: "Phạm Thanh Sơn", discipline: "Kết cấu (Structural)" },
  { crew_id: "T05", crew_name: "Tổ hàn 5 – Jacket / SAW", leader: "Võ Đức Thắng", discipline: "Jacket – SAW" },
];

const HO = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Huỳnh", "Phan", "Vũ", "Võ", "Đặng", "Bùi", "Đỗ", "Hồ", "Ngô", "Dương"];
const DEM = ["Văn", "Minh", "Đức", "Thanh", "Quốc", "Hữu", "Công", "Ngọc", "Xuân", "Thành"];
const TEN = ["An", "Bình", "Cường", "Dũng", "Hải", "Hiếu", "Hòa", "Khánh", "Long", "Lộc", "Nam", "Nghĩa", "Phong", "Phúc",
  "Quang", "Sang", "Tài", "Thịnh", "Toàn", "Trung", "Tú", "Vinh", "Việt", "Tâm", "Kiên", "Lâm", "Đạt", "Hưng", "Tín", "Duy"];

/** Cấu hình theo tổ: dự án, cơ cấu Type Joint, process */
const CREW_CFG: Record<string, {
  size: number;
  projects: [string, number][];
  joints: [JointType, number][];
  processes: [Process, number][];
  idleBias: number;
}> = {
  T01: { size: 9, projects: [["BLB-WHP", 0.8], ["LDV-CPP", 0.2]], joints: [["FW", 45], ["CJP", 30], ["PJP", 20], ["BW", 5]], processes: [["FCAW", 0.7], ["SMAW", 0.3]], idleBias: 0.04 },
  T02: { size: 9, projects: [["LDV-CPP", 0.7], ["BLB-WHP", 0.3]], joints: [["FW", 50], ["CJP", 25], ["PJP", 20], ["BW", 5]], processes: [["FCAW", 0.6], ["SMAW", 0.4]], idleBias: 0.08 },
  T03: { size: 9, projects: [["BLB-WHP", 0.55], ["LDV-CPP", 0.45]], joints: [["FW", 45], ["CJP", 30], ["PJP", 25]], processes: [["FCAW", 0.55], ["SMAW", 0.45]], idleBias: 0.06 },
  T04: { size: 8, projects: [["LDV-CPP", 1]], joints: [["FW", 50], ["CJP", 25], ["PJP", 25]], processes: [["FCAW", 0.5], ["SMAW", 0.5]], idleBias: 0.2 },
  T05: { size: 7, projects: [["OWF-JKT", 1]], joints: [["CJP", 50], ["BW", 25], ["PJP", 15], ["FW", 10]], processes: [["SAW", 0.45], ["FCAW", 0.55]], idleBias: 0.03 },
};

const BAYS: Record<string, string[]> = {
  "BLB-WHP": ["Bay 1 – Topside M1", "Bay 1 – Topside M2", "Bay 2 – Piping Rack"],
  "LDV-CPP": ["Bay 3 – Process Module", "Bay 3 – Pipe Shop", "Bay 4 – Deck Panel"],
  "OWF-JKT": ["Bay 5 – Jacket Row A", "Bay 5 – Jacket Row B", "Bay 6 – SAW Line"],
};

/** kg dây tiêu hao / giờ hồ quang (mock) */
const DEP_RATE: Record<Process, [number, number]> = {
  SMAW: [0.95, 1.3], GTAW: [0.9, 1.2], FCAW: [1.05, 1.45], SAW: [1.3, 1.8],
};
/** kg/m (kết cấu) hoặc kg/Inch-Dia (ống) và kích thước joint trung bình */
const JOINT_GEOM: Record<JointType, { kgPerUnit: number; unitPerJoint: number }> = {
  FW: { kgPerUnit: 0.28, unitPerJoint: 1.6 },   // m
  CJP: { kgPerUnit: 1.25, unitPerJoint: 2.2 },  // m
  PJP: { kgPerUnit: 0.62, unitPerJoint: 1.8 },  // m
  BW: { kgPerUnit: 0.13, unitPerJoint: 8 },     // Inch-Dia (đường kính TB 8")
  BR: { kgPerUnit: 0.16, unitPerJoint: 4 },
  SW: { kgPerUnit: 0.045, unitPerJoint: 1.5 },
};
/** Số lớp hàn (pass) điển hình theo Type Joint */
const PASSES: Record<JointType, [number, number]> = { FW: [1, 3], CJP: [6, 14], PJP: [3, 6], BW: [4, 8], BR: [4, 7], SW: [2, 3] };
const PIPE: Record<JointType, boolean> = { BW: true, BR: true, SW: true, FW: false, CJP: false, PJP: false };

function wpsFor(proc: Process, jt: JointType) {
  const grp = PIPE[jt] ? "P" : "S";
  const n = { SMAW: "01", GTAW: "02", FCAW: "03", SAW: "04" }[proc];
  return `WPS-${grp}-${proc}-${n}${jt === "BR" ? "B" : jt === "SW" ? "SW" : ""}`;
}

function qualsFor(proc: Process, crew: string): string[] {
  const q = new Set<string>();
  const piping = false; // toàn bộ tổ: kết cấu
  if (proc === "SMAW") q.add(piping ? "SMAW-6G" : pick(["SMAW-3G", "SMAW-4G"]));
  if (proc === "GTAW") { q.add("GTAW-6G"); q.add("SMAW-6G"); }
  if (proc === "FCAW") q.add(pick(["FCAW-3G", "FCAW-4G"]));
  if (proc === "SAW") { q.add("SAW-1G"); q.add("FCAW-3G"); }
  // một số thợ có chứng chỉ chéo → dùng cho What-If
  if (r() < 0.3) q.add(pick(["SMAW-6G", "FCAW-4G", "GTAW-6G", "FCAW-3G", "SAW-1G"]));
  if (r() < 0.15) q.add("SMAW-3G");
  return Array.from(q).sort();
}

function workdays(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(start + "T00:00:00Z");
  const e = new Date(end + "T00:00:00Z");
  while (d <= e) {
    if (d.getUTCDay() !== 0) out.push(d.toISOString().slice(0, 10)); // nghỉ Chủ nhật
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export const MOCK_START = "2026-09-01";
export const MOCK_END = "2026-12-05";

export function buildMockDataset(): Dataset {
  const welders: Welder[] = [];
  const traits: Record<string, { skill: number; idle: number; proc: Process; spec: number }> = {};
  let n = 1;
  const usedNames = new Set<string>();
  for (const crew of CREWS) {
    const cfg = CREW_CFG[crew.crew_id];
    for (let i = 0; i < cfg.size; i++) {
      let name = "";
      do { name = `${pick(HO)} ${pick(DEM)} ${pick(TEN)}`; } while (usedNames.has(name));
      usedNames.add(name);
      const proc = weighted(cfg.processes);
      const id = `W-${String(1000 + n * 7).padStart(4, "0")}`;
      n++;
      welders.push({ welder_id: id, welder_name: name, crew_id: crew.crew_id, qualifications: qualsFor(proc, crew.crew_id), primary_process: proc });
      traits[id] = { skill: between(0.75, 1.2), idle: cfg.idleBias + between(0, 0.12), proc, spec: between(88, 98.5) };
    }
  }
  // tạo vài thợ "chờ việc" điển hình để thể hiện tái phân bổ
  ["T04", "T02"].forEach((c) => welders.filter((w) => w.crew_id === c).slice(0, 3).forEach((w) => (traits[w.welder_id].idle += 0.25)));

  const days = workdays(MOCK_START, MOCK_END);
  const logs: WeldLog[] = [];
  welders.forEach((w, wi) => {
    const t = traits[w.welder_id];
    const cfg = CREW_CFG[w.crew_id];
    const machine = `M-${String(101 + wi).padStart(3, "0")}`;
    for (const date of days) {
      if (r() < 0.07) continue; // vắng / nghỉ phép / đào tạo
      const month = date.slice(0, 7);
      // xu hướng: T04 thiếu việc tăng dần từ T11; T01/T05 tăng tải T11–T12
      let idleP = t.idle + (w.crew_id === "T04" && month >= "2026-11" ? 0.15 : 0);
      if ((w.crew_id === "T01" || w.crew_id === "T05") && month >= "2026-11") idleP *= 0.5;
      const idleDay = r() < idleP;
      const powerOn = round(between(6.5, 9.5), 2);
      const busy = (w.crew_id === "T01" || w.crew_id === "T05") && month >= "2026-11";
      const ratio = idleDay ? between(0.0, 0.1) : busy ? between(0.4, 0.6) : between(0.28, 0.52);
      const arcTotal = round(powerOn * ratio, 2);
      const project = weighted(cfg.projects);
      const bay = pick(BAYS[project]);
      const nSplit = 1; // 1 lần quét QR / thợ / ngày, 1 dự án / ngày
      let remain = arcTotal;
      for (let k = 0; k < nSplit; k++) {
        const arc = k === nSplit - 1 ? remain : round(remain * between(0.35, 0.65), 2);
        remain = round(remain - arc, 2);
        const jt = weighted(cfg.joints);
        // process theo joint: SAW chỉ cho CJP/BW tấm dày; GTAW cho SW/BR
        let proc: Process = t.proc;
        if (proc === "SAW" && (jt === "FW" || jt === "PJP")) proc = "FCAW";
        if (PIPE[jt] && proc === "FCAW" && w.crew_id !== "T05") proc = "SMAW";
        const [lo, hi] = DEP_RATE[proc];
        const kg = round(arc * between(lo, hi) * t.skill, 2);
        const g = JOINT_GEOM[jt];
        const units = kg / g.kgPerUnit;
        const joints = arc <= 0.05 ? 0 : Math.max(kg > 0.1 ? 1 : 0, Math.round(units / g.unitPerJoint));
        const inchDia = PIPE[jt] ? round(units, 1) : 0;
        const length = PIPE[jt] ? round(units * 0.0254 * Math.PI, 2) : round(units, 2);
        const spec = Math.max(60, Math.min(100, t.spec + between(-6, 3) + (proc === "GTAW" ? 1.5 : 0)));
        logs.push({
          date, month: date.slice(0, 7), project_id: project, module_bay: bay, crew_id: w.crew_id, welder_id: w.welder_id, welder_name: w.welder_name,
          machine_id: machine, process: proc, joint_type: jt, wps_id: wpsFor(proc, jt), joint_count: joints,
          weld_length_m: length, weld_run_length_m: round(length * between(...PASSES[jt]), 2),
          design_weld_length_m: round(length / between(0.95, 1.06), 2), inch_dia: inchDia, deposited_weight_kg: kg, arc_on_hours: arc,
          idle_hours: k === 0 ? round(Math.max(0, powerOn - arcTotal), 2) : 0, in_spec_pct: round(spec, 1),
        });
      }
    }
  });

  // Kế hoạch tháng: project × crew. Tháng 12 = kế hoạch cả tháng (thực tế mới MTD).
  const plans: PlanMonthly[] = [];
  const agg = new Map<string, { kg: number; id: number; j: number }>();
  for (const l of logs) {
    const key = `${l.date.slice(0, 7)}|${l.project_id}|${l.crew_id}`;
    const a = agg.get(key) ?? { kg: 0, id: 0, j: 0 };
    a.kg += l.deposited_weight_kg; a.id += l.inch_dia; a.j += l.joint_count;
    agg.set(key, a);
  }
  const months = ["2026-09", "2026-10", "2026-11"];
  for (const [key, a] of agg) {
    const [m, p, c] = key.split("|");
    if (!months.includes(m)) continue;
    const f = c === "T01" || c === "T05" ? between(1.05, 1.18) : c === "T04" ? between(0.85, 0.95) : between(0.93, 1.08);
    plans.push({ month: m, project_id: p, crew_id: c, planned_kg: round(a.kg * f, 0), planned_inch_dia: round(a.id * f, 0), planned_joints: Math.round(a.j * f) });
  }
  // Tháng 12: dựa trên tháng 11 với tăng tải cho T01/T05 (đỉnh tiến độ), giảm cho T04
  for (const p of plans.filter((x) => x.month === "2026-11")) {
    const f = p.crew_id === "T01" ? 1.3 : p.crew_id === "T05" ? 1.35 : p.crew_id === "T04" ? 0.7 : 1.0;
    plans.push({ ...p, month: "2026-12", planned_kg: round(p.planned_kg * f, 0), planned_inch_dia: round(p.planned_inch_dia * f, 0), planned_joints: Math.round(p.planned_joints * f) });
  }

  // Machine snapshot (realtime giả lập tại 06/12/2026)
  const machines: MachineSnapshot[] = welders.map((w, i) => {
    const cfg = CREW_CFG[w.crew_id];
    const project = cfg.projects[0][0];
    const status = weighted<MachineSnapshot["status"]>([["welding", 55], ["idle", 25], ["fault", 6], ["offline", 14]]);
    return {
      machine_id: `M-${String(101 + i).padStart(3, "0")}`,
      model: traits[w.welder_id].proc === "SAW" ? "Lincoln Power Wave AC/DC 1000 SD" : pick(["Lincoln Flextec 500X", "Miller XMT 450", "ESAB Warrior 500i", "Kemppi X5 FastMig 500"]),
      bay: pick(BAYS[project]), project_id: project,
      welder_id: status === "offline" ? null : w.welder_id, status,
      current_a: status === "welding" ? Math.round(between(110, 320)) : null,
      voltage_v: status === "welding" ? round(between(21, 32), 1) : null,
      last_seen: `2026-12-06T${String(Math.floor(between(7, 10))).padStart(2, "0")}:${String(Math.floor(between(0, 59))).padStart(2, "0")}:00+07:00`,
    };
  });
  for (let i = 0; i < 6; i++) {
    const project = pick(PROJECTS).project_id;
    machines.push({ machine_id: `M-${String(201 + i).padStart(3, "0")}`, model: "Miller XMT 450 (spare)", bay: pick(BAYS[project]), project_id: project, welder_id: null, status: i < 4 ? "offline" : "idle", current_a: null, voltage_v: null, last_seen: "2026-12-05T16:30:00+07:00" });
  }

  // WPS alert log
  const PARAMS = [
    { parameter: "Dòng hàn (Current)", unit: "A", min: 120, max: 220 },
    { parameter: "Điện áp (Voltage)", unit: "V", min: 22, max: 28 },
    { parameter: "Tốc độ hàn (Travel speed)", unit: "mm/min", min: 150, max: 350 },
    { parameter: "Heat input", unit: "kJ/mm", min: 0.8, max: 2.5 },
    { parameter: "Interpass temp.", unit: "°C", min: 0, max: 250 },
  ];
  const alerts: WpsAlert[] = [];
  for (const l of logs) {
    if (l.in_spec_pct >= 90 || l.date < "2026-10-15") continue;
    const p = pick(PARAMS);
    const above = r() < 0.6;
    const span = p.max - p.min;
    const value = round(above || p.min === 0 ? p.max + span * between(0.03, 0.25) : Math.max(0, p.min - span * between(0.03, 0.25)), 1);
    alerts.push({
      ts: `${l.date}T${String(Math.floor(between(7, 16))).padStart(2, "0")}:${String(Math.floor(between(0, 59))).padStart(2, "0")}:00+07:00`,
      welder_id: l.welder_id, welder_name: l.welder_name, machine_id: l.machine_id, project_id: l.project_id, wps_id: l.wps_id,
      parameter: p.parameter, value, min: p.min, max: p.max, unit: p.unit, severity: l.in_spec_pct < 84 ? "critical" : "warning",
    });
  }
  alerts.sort((a, b) => (a.ts < b.ts ? 1 : -1));

  // Chấm công tháng: ngày có IoT + 0–2 công đi làm nhưng không đứng máy (đào tạo, phụ việc…)
  const attendance: Attendance[] = [];
  const wmDays = new Map<string, Set<string>>();
  logs.forEach((l) => { const k = l.welder_id + "|" + l.date.slice(0, 7); (wmDays.get(k) ?? wmDays.set(k, new Set()).get(k)!).add(l.date); });
  for (const [k, s] of wmDays) {
    const [wid, month] = k.split("|");
    const w = welders.find((x) => x.welder_id === wid)!;
    attendance.push({ month, welder_id: wid, welder_name: w.welder_name, crew_id: w.crew_id, so_cong: s.size + (r() < 0.5 ? 0 : Math.round(between(0.5, 2.4))) });
  }
  // Lớp mối hàn (weld map, định mức, NDT, reweld) – RNG riêng
  const spec: Record<string, number> = {}, proc: Record<string, string> = {};
  Object.entries(traits).forEach(([k, t]) => { spec[k] = t.spec; proc[k] = t.proc; });
  const jl = addJointLayer(logs, spec, proc, MOCK_END);
  return { logs: jl.logs, welders, crews: CREWS, projects: PROJECTS, plans, attendance, joints: jl.joints, norms: jl.norms, ndt: jl.ndt, machines, alerts, source: "mock", sourceLabel: "Dữ liệu mẫu (mock) 01/09 – 05/12/2026" };
}
