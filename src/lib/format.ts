const usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const money = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : usd0.format(v));
export const money2 = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : usd2.format(v));

export const compact = (v: number) => {
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (Math.abs(v) >= 1_000) return `$${(v / 1_000).toFixed(v >= 100_000 ? 0 : 1)}K`;
  return usd0.format(v);
};

export const pct = (v: number | null | undefined, d = 0) => (v == null || !isFinite(v) ? '—' : `${v.toFixed(d)}%`);

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const fmtDate = (s: string | null | undefined) => {
  if (!s) return '—';
  const d = s.length === 10 ? new Date(s + 'T12:00:00') : new Date(s);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined });
};

export const fmtDateTime = (s: string) =>
  new Date(s).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export const daysSince = (s: string | null | undefined) => {
  if (!s) return 0;
  return Math.floor((Date.now() - new Date(s).getTime()) / 86_400_000);
};

export const daysUntil = (dateStr: string) => {
  const t = new Date(today() + 'T12:00:00').getTime();
  return Math.round((new Date(dateStr + 'T12:00:00').getTime() - t) / 86_400_000);
};

export const numOrNull = (v: string): number | null => {
  const cleaned = v.replace(/[$,%\s]/g, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return isFinite(n) ? n : null;
};

export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
