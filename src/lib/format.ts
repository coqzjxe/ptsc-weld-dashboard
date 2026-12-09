const nf = (d: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: d, minimumFractionDigits: 0 });
const cache: Record<number, Intl.NumberFormat> = {};
export function fmt(v: number | null | undefined, d = 1): string {
  if (v === null || v === undefined || !isFinite(v)) return "–";
  return (cache[d] ??= nf(d)).format(v);
}
export const pct = (v: number, d = 1) => (isFinite(v) ? `${fmt(v, d)}%` : "–");
export const monthLabel = (m: string) => (m === "ALL" ? "Tất cả" : `T${Number(m.slice(5))}/${m.slice(0, 4)}`);
export const dateVN = (d: string) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : "");

// Bảng màu (validated reference palette – light mode)
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
export const PLAN_COLOR = "#b6d5f8"; // kế hoạch = sắc nhạt cùng hue với thực tế
export const ACTUAL_COLOR = "#257de0";
export const STATUS = { good: "#0aac23", warning: "#fbb315", serious: "#f18a59", critical: "#dc3c3d", neutral: "#9ca3af" };
export const SEQ = ["#eef5fd", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
export function seqColor(v: number, max: number): { bg: string; fg: string } {
  if (!isFinite(v) || v <= 0 || max <= 0) return { bg: "transparent", fg: "inherit" };
  const i = Math.min(SEQ.length - 1, Math.floor((v / max) * (SEQ.length - 1) + 0.0001));
  return { bg: SEQ[i], fg: i >= 4 ? "#fff" : "#191919" };
}

/** "Tổ hàn 1 – Kết cấu" → "Tổ hàn 1" (chỉ dùng hiển thị; dữ liệu/export giữ tên đầy đủ) */
export const shortCrew = (name: string) => name.split(/\s+[–—-]\s+/)[0];
