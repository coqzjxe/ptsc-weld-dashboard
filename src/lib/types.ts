// ============================================================
// FLAT DATA MODEL — Power BI friendly (1 dòng = 1 Welder × 1 ngày × 1 Type Joint × 1 WPS)
// Giữ nguyên tên cột snake_case để import thẳng vào Power BI.
// ============================================================

export type JointType = "BW" | "FW" | "CJP" | "PJP" | "BR" | "SW";

export const JOINT_TYPES: { code: JointType; label: string; short: string; pipe: boolean }[] = [
  { code: "BW", label: "Butt Weld (BW)", short: "Butt", pipe: true },
  { code: "FW", label: "Fillet Weld (FW)", short: "Fillet", pipe: false },
  { code: "CJP", label: "Full Penetration Groove (CJP)", short: "CJP", pipe: false },
  { code: "PJP", label: "Partial Penetration (PJP)", short: "PJP", pipe: false },
  { code: "BR", label: "Branch / Nozzle / Stub-in", short: "Branch", pipe: true },
  { code: "SW", label: "Socket / Pipe Spool", short: "Socket", pipe: true },
];

export type Process = "SMAW" | "GTAW" | "FCAW" | "SAW";

/** Fact table: welding_iot_logs */
export interface WeldLog {
  date: string; // YYYY-MM-DD
  month: string; // YYYY-MM (trống → lấy từ date)
  project_id: string;
  module_bay: string;
  crew_id: string;
  welder_id: string;
  welder_name: string;
  machine_id: string;
  process: Process | string;
  joint_type: JointType | string;
  wps_id: string;
  joint_count: number;
  weld_length_m: number; // mét đường hàn thực tế (IoT)
  weld_run_length_m: number; // mét hàn: tổng chiều dài hồ quang, cộng dồn mọi lớp (IoT); 0 = không có dữ liệu
  design_weld_length_m: number; // mét đường hàn theo bản vẽ thiết kế; 0 = không có dữ liệu
  inch_dia: number;
  deposited_weight_kg: number;
  arc_on_hours: number;
  idle_hours: number; // thời gian chờ (IoT) – máy mở nhưng không hàn, trong phiên thợ đã quét ID
  in_spec_pct: number; // 0–100
  // ---- Lớp Joint (tùy chọn – bổ sung theo đề xuất IoT rev2) ----
  joint_id?: string; // mã mối hàn theo weld map (QR quét mối)
  session_type?: string; // NEW | REWELD (sửa chữa – 0 công)
  joint_status?: string; // DONE = phiên kết thúc mối (thợ báo hoàn thành)
  start_time?: string; // HH:MM
  end_time?: string; // HH:MM
  avg_current_a?: number;
  avg_voltage_v?: number;
}

/** Dimension: welders */
export interface Welder {
  welder_id: string;
  welder_name: string;
  crew_id: string;
  qualifications: string[]; // VD: "SMAW-6G", "GTAW-6G", "FCAW-3G", "SAW-1G"
  primary_process: Process | string;
}

/** Dimension: crews */
export interface Crew {
  crew_id: string;
  crew_name: string;
  leader: string;
  discipline: string; // Kết cấu / Ống / Jacket-SAW
}

/** Dimension: projects */
export interface Project {
  project_id: string;
  project_name: string;
  client: string;
}

/** Fact table: plan_monthly */
export interface PlanMonthly {
  month: string; // YYYY-MM
  project_id: string;
  crew_id: string;
  planned_kg: number;
  planned_inch_dia: number;
  planned_joints: number;
}

export type MachineStatus = "welding" | "idle" | "fault" | "offline";

export interface MachineSnapshot {
  machine_id: string;
  model: string;
  bay: string;
  project_id: string;
  welder_id: string | null;
  status: MachineStatus;
  current_a: number | null;
  voltage_v: number | null;
  last_seen: string; // ISO
}

export interface WpsAlert {
  ts: string;
  welder_id: string;
  welder_name: string;
  machine_id: string;
  project_id: string;
  wps_id: string;
  parameter: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  severity: "warning" | "critical";
}

export interface Dataset {
  logs: WeldLog[];
  welders: Welder[];
  crews: Crew[];
  projects: Project[];
  plans: PlanMonthly[];
  attendance: Attendance[];
  joints: JointMaster[];
  norms: NormMaster[];
  ndt: QcNdt[];
  machines: MachineSnapshot[];
  alerts: WpsAlert[];
  source: "mock" | "upload" | "api";
  sourceLabel: string;
}

export interface Filters {
  month: string; // "ALL" hoặc YYYY-MM
  project: string; // "ALL"
  crew: string;
  joint: string;
  welder: string; // search text
}

/** Cột dữ liệu IoT dùng để đánh giá năng suất (template / export) */
export const LOG_COLUMNS: (keyof WeldLog)[] = [
  "month", "date", "project_id", "crew_id", "welder_id", "welder_name", "machine_id", "wps_id",
  "deposited_weight_kg", "arc_on_hours", "idle_hours", "in_spec_pct",
];

/** Bảng chấm công tháng (bộ phận thi công) */
export interface Attendance {
  month: string; // YYYY-MM
  welder_id: string;
  welder_name: string;
  crew_id: string;
  so_cong: number; // số công điểm danh trong tháng
}
export const ATT_COLUMNS: (keyof Attendance)[] = ["month", "welder_id", "welder_name", "crew_id", "so_cong"];

export const PLAN_COLUMNS: (keyof PlanMonthly)[] = [
  "month", "project_id", "crew_id", "planned_kg", "planned_inch_dia", "planned_joints",
];

/** Định mức tham chiếu cũ */
export const LEGACY_NORM_KG_PER_DAY = { min: 3.5, max: 4.0 };
/** Giờ làm việc chuẩn / ngày công dùng tính capacity */
export const SHIFT_HOURS = 8;

/** Xếp loại thợ theo kg dây tiêu hao / công (số công theo bảng chấm công) */
export const GRADES = [
  { g: "A", min: 4.0, label: "≥ 4.0 kg/công", color: "#0e7a3e", bg: "#dcfce7" },
  { g: "B", min: 3.5, label: "3.5 – < 4.0", color: "#1d4ed8", bg: "#dbeafe" },
  { g: "C", min: 2.5, label: "2.5 – < 3.5", color: "#a16207", bg: "#fef3c7" },
  { g: "D", min: 0, label: "< 2.5 kg/công", color: "#b91c1c", bg: "#fee2e2" },
] as const;
/** Tốc độ tiêu hao dây tham chiếu (kg/h Arc-On) – FCAW Ø1.2, WFS 365–447 in/min theo WPS-S18 */
export const WIRE_RATE_REF = { min: 4.9, max: 6.0 };
/** Ngưỡng bất thường kg/h hàn (ngoài dải → nghi dữ liệu IoT sai) */
export const RATE_FLAG = { min: 0.8, max: 8.0 };

// ============================================================
// LỚP MỐI HÀN (Joint) – weld map + định mức + QC/NDT (bổ sung, tùy chọn)
// ============================================================
/** Weld map (DE xuất từ bản vẽ): 1 dòng = 1 mối hàn */
export interface JointMaster {
  joint_id: string;
  project_id: string;
  drawing_no: string;
  module: string;
  piece_mark: string;
  category: string; // Primary | Secondary | MISC
  weld_type: string; // FW | PJP | CJP | BW…
  thickness_mm: number;
  length_mm: number;
  wps_id: string;
  ndt_pct: number; // % NDT yêu cầu (100 = bắt buộc có kết quả)
  norm_code: string;
}
export const JOINT_COLUMNS: (keyof JointMaster)[] = [
  "joint_id", "project_id", "drawing_no", "module", "piece_mark", "category", "weld_type", "thickness_mm", "length_mm", "wps_id", "ndt_pct", "norm_code",
];

/** Định mức (Định mức nhân lực KCT Topside Rev9 – Mục V hàn, FCAW) */
export interface NormMaster {
  norm_code: string;
  description: string;
  unit: string; // m | mối
  mhr_per_unit: number;
  wire_kg_per_unit: number;
  unit_cost_vnd: number; // 0 = không hiển thị tiền
}
export const NORM_COLUMNS: (keyof NormMaster)[] = ["norm_code", "description", "unit", "mhr_per_unit", "wire_kg_per_unit", "unit_cost_vnd"];

/** Kết quả QC/NDT theo mối */
export interface QcNdt {
  joint_id: string;
  date: string;
  method: string; // UT | RT | MT | PT | VT
  result: string; // ACC | REJ
  tested_mm: number;
  defect_mm: number;
  welder_id: string;
}
export const NDT_COLUMNS: (keyof QcNdt)[] = ["joint_id", "date", "method", "result", "tested_mm", "defect_mm", "welder_id"];

/** Cột IoT tùy chọn cho lớp mối hàn */
export const LOG_JOINT_COLUMNS: (keyof WeldLog)[] = ["joint_id", "session_type", "joint_status", "start_time", "end_time", "avg_current_a", "avg_voltage_v"];

export const CATEGORIES = ["Primary", "Secondary", "MISC"] as const;
/** Tên hiển thị loại mối */
export const WELD_TYPE_LABEL: Record<string, string> = { FW: "Fillet", CJP: "Butt (CJP)", BW: "Butt", PJP: "PJP", BR: "Branch", SW: "Socket" };
/** Dải A/V tham chiếu theo process (WPS) – dùng cảnh báo phiên ngoài dải */
export const WPS_AV_RANGE: Record<string, { a: [number, number]; v: [number, number] }> = {
  FCAW: { a: [180, 275], v: [24, 33] },
  SMAW: { a: [90, 170], v: [20, 27] },
  GTAW: { a: [70, 150], v: [9, 16] },
  SAW: { a: [420, 680], v: [28, 38] },
};
/** Ngưỡng điểm tổng hợp 0–100 */
export const SCORE_BANDS = [
  { min: 85, label: "Tốt", tone: "good" },
  { min: 70, label: "Khá", tone: "good" },
  { min: 55, label: "Trung bình", tone: "warning" },
  { min: 0, label: "Yếu", tone: "critical" },
] as const;

/** Xếp loại theo tiêu hao dây thực tế ÷ định mức (mối hoàn thành) */
export const WIRE_GRADES = [
  { g: "A", max: 100, label: "≤ 100%", color: "#0e7a3e", bg: "#dcfce7" },
  { g: "B", max: 105, label: "100–105%", color: "#1d4ed8", bg: "#dbeafe" },
  { g: "C", max: 115, label: "105–115%", color: "#a16207", bg: "#fef3c7" },
  { g: "D", max: Infinity, label: "> 115%", color: "#b91c1c", bg: "#fee2e2" },
] as const;
export function wireGradeOf(pctV: number) { return isFinite(pctV) ? WIRE_GRADES.find((g) => pctV <= g.max)! : null; }
