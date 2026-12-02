import { useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import type { Broker, Deal } from '../lib/types';
import { extractToDealFields, type MappedExtract } from '../lib/applicationReader';
import { MISMO_ACCEPT_ATTR, MISMO_MAX_BYTES, parseMismo, type MismoData } from '../lib/mismo';
import { money } from '../lib/format';
import { Modal } from './ui';

const DIRECT = '__direct';
const NEW = '__new';
const MAX_FILES = 25;

interface NewBroker { company: string; contact_name: string; email: string; phone: string }
interface Item {
  key: string;
  file: File;
  error?: string;
  data?: MismoData;
  mapped?: MappedExtract;
  include: boolean;
  broker: string;            // '' (not chosen) | broker id | DIRECT | NEW
  suggested?: string;        // broker id matched from the file
  newBroker: NewBroker;
  dupOf?: Deal;
  status?: 'saving' | 'done' | 'failed';
  dealId?: string;
  saveError?: string;
}

const normCo = (s?: string | null) => (s ?? '').toLowerCase().replace(/\b(llc|l\.l\.c|inc|co|corp|corporation|ltd|the)\b/g, '').replace(/[^a-z0-9]/g, '');
const normName = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

function matchBroker(brokers: Broker[], company: string | null): string | undefined {
  const n = normCo(company);
  if (n.length < 3) return undefined;
  return brokers.find((b) => b.active && normCo(b.company) === n)?.id;
}

const blankBroker = (company = ''): NewBroker => ({ company, contact_name: '', email: '', phone: '' });

export function MismoImport({ onClose, onCreated }: { onClose: () => void; onCreated: (dealId: string) => void }) {
  const { brokers, deals, me, isAdmin, createDeal, attachFile, saveBroker, addActivity, notify } = useStore();
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const activeBrokers = useMemo(() => brokers.filter((b) => b.active).sort((a, b) => a.company.localeCompare(b.company)), [brokers]);
  const patch = (key: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const addFiles = async (list: FileList | File[]) => {
    const files = Array.from(list);
    if (!files.length) return;
    if (items.length + files.length > MAX_FILES) { notify(`Up to ${MAX_FILES} files at a time`); return; }
    setReading(true);
    try {
      const next: Item[] = [];
      for (const file of files) {
        const key = `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 7)}`;
        const base: Item = { key, file, include: false, broker: '', newBroker: blankBroker() };
        if (file.size > MISMO_MAX_BYTES) { next.push({ ...base, error: 'File is over 25 MB.' }); continue; }
        const r = parseMismo(await file.text());
        if (!r.ok) { next.push({ ...base, error: r.error }); continue; }
        const mapped = extractToDealFields(r.data.extract, { purposeSetOnOffers: true });
        if (!mapped.fields.borrower_name) { next.push({ ...base, error: 'No usable borrower name in this file.' }); continue; }
        const suggested = matchBroker(brokers, r.data.originator_company);
        const n = normName(mapped.fields.borrower_name);
        const a = normName(mapped.fields.property_address);
        const dupOf = deals.find((d) => normName(d.borrower_name) === n && (!a || !d.property_address || normName(d.property_address) === a));
        next.push({
          ...base, data: r.data, mapped, include: true, dupOf,
          suggested, broker: suggested ?? '',
          newBroker: blankBroker(suggested ? '' : (r.data.originator_company ?? '')),
        });
      }
      setItems((xs) => [...xs, ...next]);
    } finally { setReading(false); }
  };

  const included = items.filter((x) => x.include && x.data && x.status !== 'done');
  const problems = included.flatMap((x) => {
    if (!x.broker) return [`${x.mapped?.fields.borrower_name}: choose a broker (or “No broker”)`];
    if (x.broker === NEW && !x.newBroker.company.trim()) return [`${x.mapped?.fields.borrower_name}: enter the new broker’s company name`];
    if (x.broker === NEW && x.newBroker.email.trim() && !/^\S+@\S+\.\S+$/.test(x.newBroker.email.trim())) return [`${x.mapped?.fields.borrower_name}: the broker email doesn’t look right`];
    return [];
  });
  const okItems = items.filter((x) => x.data);
  const doneCount = items.filter((x) => x.status === 'done').length;

  const setAllBrokers = (v: string) => setItems((xs) => xs.map((x) => (x.data && x.status !== 'done' ? { ...x, broker: v } : x)));

  const create = async () => {
    if (!me || !included.length || problems.length) return;
    setSaving(true);
    const createdBrokers = new Map<string, Broker>(); // normalized company -> broker (one per import)
    const createdIds: string[] = [];
    try {
      for (const it of included) {
        patch(it.key, { status: 'saving', saveError: undefined });
        try {
          // 1. Resolve the broker
          let brokerId: string | null = null;
          let brokerName: string | undefined;
          if (it.broker === NEW) {
            const nb = it.newBroker;
            const key = normCo(nb.company);
            const existing = createdBrokers.get(key) ?? brokers.find((b) => normCo(b.company) === key);
            const b = existing ?? await saveBroker({
              company: nb.company.trim(), contact_name: nb.contact_name.trim() || null, email: nb.email.trim() || null,
              phone: nb.phone.trim() || null, active: true, agreement_on_file: false, w9_on_file: false,
            });
            createdBrokers.set(key, b);
            brokerId = b.id; brokerName = b.company;
          } else if (it.broker !== DIRECT) {
            brokerId = it.broker;
            brokerName = brokers.find((b) => b.id === it.broker)?.company;
          }

          // 2. Create the deal (purpose and lender are set later from the offers)
          const d = it.data!; const m = it.mapped!;
          const rec = await createDeal({
            ...m.fields,
            borrower_name: m.fields.borrower_name!,
            lender_loan_number: d.loan_number ?? null,
            initial_draw: d.deal_extras.initial_draw,
            rate: d.deal_extras.rate,
            broker_id: brokerId,
            loa_id: me.id,
            stage: 'received',
            loan_type: 'HELOC',
            purpose: null,
            lender_id: null,
            docs: {},
            source: 'internal',
            application_extract: {
              format: 'mismo', version: d.version, file_name: it.file.name, read_at: new Date().toISOString(),
              fields: m.fields, sources: d.extract.sources ?? {}, warnings: m.warnings,
              loan_number: d.loan_number, originator_company: d.originator_company,
            },
          }, { brokerName });
          await addActivity(rec.id, 'system', `Created from MISMO file ${it.file.name} (${d.version})`);

          // 3. Keep the original file with the deal (private storage)
          let attachErr: string | undefined;
          try {
            await attachFile(rec.id, new File([await it.file.arrayBuffer()], it.file.name, { type: 'application/xml' }));
          } catch (e: any) { attachErr = `Deal created, but the file couldn’t be attached: ${e?.message ?? e}`; }

          createdIds.push(rec.id);
          patch(it.key, { status: 'done', dealId: rec.id, saveError: attachErr });
        } catch (e: any) {
          patch(it.key, { status: 'failed', saveError: e?.message ?? String(e) });
        }
      }
    } finally { setSaving(false); }

    // One clean deal → open it. Otherwise stay here so every result is visible.
    const failed = included.length - createdIds.length;
    if (createdIds.length === 1 && included.length === 1) {
      onCreated(createdIds[0]);
    } else if (createdIds.length) {
      notify(`Created ${createdIds.length} deal${createdIds.length === 1 ? '' : 's'}${failed ? ` — ${failed} failed` : ''}`);
    }
  };

  const allDone = items.length > 0 && included.length === 0 && doneCount > 0;

  return (
    <Modal title="Create deals from MISMO" onClose={() => !saving && onClose()} width={900}
      footer={<>
        {problems.length > 0 && <span className="muted small mismo-foot-note">{problems[0]}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ''}</span>}
        <button className="btn" onClick={onClose} disabled={saving}>{allDone ? 'Close' : 'Cancel'}</button>
        {!allDone && (
          <button className="btn btn-primary" onClick={create} disabled={saving || reading || !included.length || problems.length > 0}>
            {saving ? 'Creating…' : included.length ? `Create ${included.length} deal${included.length === 1 ? '' : 's'}` : 'Create deals'}
          </button>
        )}
      </>}>
      <div
        className={`dropzone${over ? ' over' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
        role="button" tabIndex={0}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
      >
        <strong>{reading ? 'Reading…' : items.length ? 'Add more MISMO files' : 'Drop MISMO files here, or click to choose'}</strong>
        <span className="muted small">MISMO 3.4 (or 2.3) XML exported from your LOS · up to {MAX_FILES} at a time · read in your browser</span>
        <input ref={inputRef} type="file" accept={MISMO_ACCEPT_ATTR} multiple hidden onChange={(e) => { const f = e.target.files; if (f) addFiles(f); e.target.value = ''; }} />
      </div>

      {okItems.length > 1 && !allDone && (
        <div className="mismo-all row-gap">
          <span className="field-label">Same broker for every deal:</span>
          <select value="" onChange={(e) => e.target.value && setAllBrokers(e.target.value)} disabled={saving}>
            <option value="">Choose…</option>
            {activeBrokers.map((b) => <option key={b.id} value={b.id}>{b.company}</option>)}
            <option value={DIRECT}>No broker — direct deal</option>
          </select>
        </div>
      )}

      {items.map((it) => (
        <section key={it.key} className={`mismo-item${it.error ? ' is-error' : ''}${it.status === 'done' ? ' is-done' : ''}${it.data && !it.include ? ' is-skipped' : ''}`}>
          <div className="mismo-head">
            <div className="mismo-title">
              <strong>{it.mapped?.fields.borrower_name ?? it.file.name}</strong>
              {it.data && <span className="tag">{it.data.version}</span>}
              {it.status === 'done' && <span className="tag tag-good">Created</span>}
              {it.status === 'failed' && <span className="tag tag-bad">Failed</span>}
              <div className="muted small">{it.file.name}</div>
            </div>
            <div className="row-gap">
              {it.data && it.status !== 'done' && (
                <label className="check"><input type="checkbox" checked={it.include} disabled={saving} onChange={(e) => patch(it.key, { include: e.target.checked })} /><span>Create this deal</span></label>
              )}
              {it.status === 'done' && it.dealId && <button className="btn btn-sm" onClick={() => onCreated(it.dealId!)}>Open deal</button>}
              {it.status !== 'done' && <button className="icon-btn" aria-label="Remove file" disabled={saving} onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))}>×</button>}
            </div>
          </div>

          {it.error && <div className="banner banner-bad">{it.error}</div>}
          {it.saveError && <div className={`banner ${it.status === 'done' ? 'banner-warn' : 'banner-bad'}`}>{it.saveError}</div>}

          {it.data && it.mapped && (
            <>
              <dl className="mismo-grid">
                <Row k="Co-borrower" v={it.mapped.fields.co_borrower_name} />
                <Row k="Email" v={it.mapped.fields.borrower_email} />
                <Row k="Phone" v={it.mapped.fields.borrower_phone} />
                <Row k="Business" v={it.mapped.fields.business_name} />
                <Row k="Property address" v={[it.mapped.fields.property_address, [it.mapped.fields.property_city, it.mapped.fields.property_state].filter(Boolean).join(', '), it.mapped.fields.property_zip].filter(Boolean).join(' ') || null} wide />
                <Row k="Occupancy" v={it.data.extract.occupancy ? ({ primary: 'Primary', second: 'Second home', investment: 'Investment' } as const)[it.data.extract.occupancy] : null} />
                <Row k="Property value" v={it.mapped.fields.property_value != null ? money(it.mapped.fields.property_value) : null} />
                <Row k="Existing liens" v={it.mapped.fields.existing_liens != null ? money(it.mapped.fields.existing_liens) : null} />
                <Row k="Line amount" v={it.mapped.fields.requested_amount != null ? money(it.mapped.fields.requested_amount) : null} />
                {it.data.deal_extras.initial_draw != null && <Row k="Initial draw" v={money(it.data.deal_extras.initial_draw)} />}
                {it.data.deal_extras.rate != null && <Row k="Rate" v={`${it.data.deal_extras.rate}%`} />}
                <Row k="FICO" v={it.mapped.fields.fico_band} />
                <Row k="Loan # (file)" v={it.data.loan_number} />
              </dl>

              {(it.mapped.warnings.length > 0 || it.dupOf) && (
                <div className="banner banner-warn">
                  {it.dupOf && <div>• Looks like a deal you already have: <strong>{it.dupOf.borrower_name}</strong>{it.dupOf.property_address ? ` — ${it.dupOf.property_address}` : ''}. Uncheck “Create this deal” to skip it.</div>}
                  {it.mapped.warnings.map((w) => <div key={w}>• {w}</div>)}
                </div>
              )}

              {it.status !== 'done' && (
                <div className="mismo-broker">
                  <label className="field">
                    <span className="field-label">Who referred this deal? <span className="text-bad">*</span></span>
                    <select value={it.broker} disabled={saving || !it.include} onChange={(e) => patch(it.key, { broker: e.target.value })} className={!it.broker && it.include ? 'needs-value' : ''}>
                      <option value="">Choose the broker…</option>
                      {activeBrokers.map((b) => <option key={b.id} value={b.id}>{b.company}{b.id === it.suggested ? ' (matched from file)' : ''}</option>)}
                      {isAdmin && <option value={NEW}>+ Add a new broker…</option>}
                      <option value={DIRECT}>No broker — direct deal</option>
                    </select>
                    {it.suggested && it.broker === it.suggested && <span className="field-hint">Matched to the loan origination company in the file. Change it if that’s wrong.</span>}
                    {!it.suggested && it.data.originator_company && <span className="field-hint">The file lists “{it.data.originator_company}” as the origination company.</span>}
                    {!isAdmin && <span className="field-hint">Only an admin can add a new broker. If theirs isn’t listed, choose “No broker” and ask an admin to set it.</span>}
                  </label>
                  {it.broker === NEW && (
                    <div className="grid2 mismo-newbroker">
                      <label className="field"><span className="field-label">Company *</span><input value={it.newBroker.company} onChange={(e) => patch(it.key, { newBroker: { ...it.newBroker, company: e.target.value } })} autoFocus /></label>
                      <label className="field"><span className="field-label">Contact name</span><input value={it.newBroker.contact_name} onChange={(e) => patch(it.key, { newBroker: { ...it.newBroker, contact_name: e.target.value } })} /></label>
                      <label className="field"><span className="field-label">Email</span><input type="email" value={it.newBroker.email} onChange={(e) => patch(it.key, { newBroker: { ...it.newBroker, email: e.target.value } })} /></label>
                      <label className="field"><span className="field-label">Phone</span><input value={it.newBroker.phone} onChange={(e) => patch(it.key, { newBroker: { ...it.newBroker, phone: e.target.value } })} /></label>
                      <p className="muted small span-all">The broker is added to your Brokers list when you create the deal. Agreement and W-9 can be marked on the Brokers page.</p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      ))}

      {items.length > 0 && <p className="muted small">Purpose (business or consumer) and lender are set from the offers, same as any deal. The original MISMO file is saved privately with the deal.</p>}
    </Modal>
  );
}

function Row({ k, v, wide }: { k: string; v: string | null | undefined; wide?: boolean }) {
  return (
    <div className={wide ? 'wide' : ''}>
      <dt>{k}</dt>
      <dd>{v ?? <span className="muted">—</span>}</dd>
    </div>
  );
}
