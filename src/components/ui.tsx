import React, { useEffect } from 'react';
import { stageDef } from '../lib/constants';
import { numOrNull } from '../lib/format';

export function Modal({ title, onClose, children, width = 560, footer }: {
  title: string; onClose: () => void; children: React.ReactNode; width?: number; footer?: React.ReactNode;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ width }} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, children, hint, span = 1 }: { label: string; children: React.ReactNode; hint?: string; span?: 1 | 2 | 3 }) {
  return (
    <label className={`field span-${span}`}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function TextInput({ value, onChange, ...rest }: { value: string | null | undefined; onChange: (v: string | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  return <input {...rest} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} />;
}

/** Numeric input that keeps the user's typing (commas, $) but reports a number. */
export function NumInput({ value, onChange, prefix, suffix, ...rest }: {
  value: number | null | undefined; onChange: (v: number | null) => void; prefix?: string; suffix?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'prefix'>) {
  const [text, setText] = React.useState(value == null ? '' : value.toLocaleString('en-US'));
  const [focused, setFocused] = React.useState(false);
  useEffect(() => {
    if (!focused) setText(value == null ? '' : value.toLocaleString('en-US', { maximumFractionDigits: 4 }));
  }, [value, focused]);
  return (
    <div className="affix">
      {prefix && <span className="affix-pre">{prefix}</span>}
      <input
        {...rest}
        inputMode="decimal"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={(e) => { setText(e.target.value); onChange(numOrNull(e.target.value)); }}
      />
      {suffix && <span className="affix-suf">{suffix}</span>}
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, placeholder, ...rest }: {
  value: T | null | undefined; onChange: (v: T | null) => void; options: { value: T; label: string }[]; placeholder?: string;
} & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>) {
  return (
    <select {...rest} value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as T | null)}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

export function StageBadge({ stage }: { stage: string }) {
  const s = stageDef(stage);
  return <span className="stage-badge" style={{ ['--c' as string]: s.color }}>{s.label}</span>;
}

export function PurposeBadge({ purpose }: { purpose: string | null | undefined }) {
  if (!purpose) return <span className="pill pill-tbd" title="Set on the selected offer">Purpose TBD</span>;
  return <span className={`pill ${purpose === 'business' ? 'pill-biz' : 'pill-con'}`}>{purpose === 'business' ? 'Business' : 'Consumer'}</span>;
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Kpi({ label, value, sub, tone }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'good' | 'warn' | 'bad' }) {
  return (
    <div className={`kpi ${tone ? `kpi-${tone}` : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: React.ReactNode }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
