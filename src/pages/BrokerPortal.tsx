import { useMemo, useState } from 'react';
import { NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Empty, Field, Kpi, NumInput, TextInput } from '../components/ui';
import { ACCEPT_ATTR, ACCEPTED_FILE_TYPES, MAX_FILE_BYTES, extractToDealFields, readApplication, readerEnabled } from '../lib/applicationReader';
import { BROKER_GROUPS, BROKER_STEPS, DEAD_STAGES, FUNDED_STAGES, brokerGroupOf, brokerStageLabel, brokerStepIndex } from '../lib/constants';
import { compact, daysSince, fmtDate, fmtDateTime, money } from '../lib/format';
import { useStore } from '../lib/store';
import { Account } from './Account';
import type { BrokerDeal, Deal } from '../lib/types';

export function BrokerPortal() {
  const { me, brokers, demo, profiles, setDemoUser, signOut, toast } = useStore();
  const company = brokers[0];
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden><rect width="32" height="32" rx="7" fill="#f2c14e" /><path d="M8 17l8-7 8 7v7H8z" fill="#0f3d3e" /></svg>
          <div><strong>Business HELOCs</strong><span>Partner portal</span></div>
        </div>
        <nav>
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}><span className="nav-icon">◧</span>Dashboard</NavLink>
          <NavLink to="/deals" className={({ isActive }) => (isActive ? 'active' : '')}><span className="nav-icon">▤</span>My deals</NavLink>
          <NavLink to="/submit" className={({ isActive }) => (isActive ? 'active' : '')}><span className="nav-icon">＋</span>Submit a deal</NavLink>
        </nav>
        <div className="sidebar-foot">
          {demo ? (
            <div className="demo-box">
              <div className="demo-tag">Demo mode</div>
              <label className="small">Viewing as
                <select value={me?.id ?? ''} onChange={(e) => setDemoUser(e.target.value)}>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.role === 'admin' ? 'Admin' : p.role === 'loa' ? 'LOA' : 'Broker'})</option>)}
                </select>
              </label>
              <NavLink to="/account" className="link-btn small">My account</NavLink>
            </div>
          ) : (
            <div className="me">
              <div className="avatar">{(me?.full_name ?? me?.email ?? '?').slice(0, 1).toUpperCase()}</div>
              <div className="me-text"><strong>{me?.full_name ?? me?.email}</strong><span>{company?.company ?? 'Broker'}</span></div>
              <div className="me-links"><NavLink to="/account" className="link-btn small">My account</NavLink><button className="link-btn small" onClick={signOut}>Sign out</button></div>
            </div>
          )}
        </div>
      </aside>
      <main className="main broker-main">
        <div className="page">
          <Routes>
            <Route index element={<BrokerDashboard />} />
            <Route path="deals" element={<BrokerDeals />} />
            <Route path="submit" element={<BrokerSubmit />} />
            <Route path="deal/:id" element={<BrokerDealView />} />
            <Route path="account" element={<Account />} />
            <Route path="*" element={<BrokerDashboard />} />
          </Routes>
        </div>
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

const amt = (d: BrokerDeal) => d.approved_amount ?? d.requested_amount ?? 0;
const isOpen = (d: BrokerDeal) => !FUNDED_STAGES.has(d.stage) && !DEAD_STAGES.has(d.stage);
const ago = (iso: string) => { const n = daysSince(iso); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : `${n}d ago`; };

function BrokerStatus({ stage }: { stage: string }) {
  const g = brokerGroupOf(stage);
  return <span className="stage-badge" style={{ ['--c' as string]: g.color }}>{brokerStageLabel(stage)}</span>;
}

function BrokerDashboard() {
  const { brokerDeals, brokerActivities, brokers, me } = useStore();
  const navigate = useNavigate();
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const yr = String(now.getFullYear());

  const s = useMemo(() => {
    const open = brokerDeals.filter(isOpen);
    const inProcess = open.filter((d) => d.stage !== 'on_hold');
    const approved = open.filter((d) => ['clear_to_close', 'closing_scheduled'].includes(d.stage));
    const funded = brokerDeals.filter((d) => FUNDED_STAGES.has(d.stage));
    const fundedMTD = funded.filter((d) => d.funded_date?.startsWith(ym));
    const fundedYTD = funded.filter((d) => d.funded_date?.startsWith(yr));
    const decided = brokerDeals.filter((d) => FUNDED_STAGES.has(d.stage) || DEAD_STAGES.has(d.stage));
    const pull = decided.length ? (funded.length / decided.length) * 100 : null;
    const cycle = funded.filter((d) => d.funded_date).map((d) => Math.max(0, Math.round((new Date(d.funded_date + 'T12:00:00').getTime() - new Date(d.created_at).getTime()) / 86_400_000)));
    const avgDays = cycle.length ? Math.round(cycle.reduce((a, b) => a + b, 0) / cycle.length) : null;
    const sum = (xs: BrokerDeal[]) => xs.reduce((a, d) => a + amt(d), 0);

    const groups = BROKER_GROUPS.map((g) => {
      const xs = brokerDeals.filter((d) => g.stages.includes(d.stage));
      return { ...g, count: xs.length, amount: sum(xs) };
    });
    const mainGroups = groups.filter((g) => !g.side);
    const maxCount = Math.max(1, ...mainGroups.map((g) => g.count));

    // What needs the broker's attention: on hold, stalled, or our team posted something after their last word.
    const lastBy = (dealId: string, mine: boolean) => brokerActivities.filter((a) => a.deal_id === dealId && (a.author === 'You') === mine && a.type !== 'system' && a.type !== 'stage').map((a) => a.created_at).sort().pop();
    const attention = open.map((d) => {
      const reasons: string[] = [];
      if (d.stage === 'on_hold') reasons.push('On hold');
      const ours = lastBy(d.id, false); const theirs = lastBy(d.id, true);
      if (ours && (!theirs || ours > theirs)) reasons.push('New note from us');
      if (daysSince(d.last_activity_at) >= 7) reasons.push(`No update in ${daysSince(d.last_activity_at)}d`);
      return { d, reasons };
    }).filter((x) => x.reasons.length).slice(0, 6);

    const recent = [...brokerActivities].sort((a, b) => b.created_at.localeCompare(a.created_at)).filter((a) => a.author !== 'You').slice(0, 8);

    const months: { key: string; label: string; amount: number; count: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const xs = funded.filter((d) => d.funded_date?.startsWith(key));
      months.push({ key, label: dt.toLocaleDateString('en-US', { month: 'short' }), amount: sum(xs), count: xs.length });
    }
    const maxMonth = Math.max(1, ...months.map((m) => m.amount));
    return { inProcess, approved, fundedMTD, fundedYTD, pull, avgDays, sum, groups, mainGroups, maxCount, attention, recent, months, maxMonth };
  }, [brokerDeals, brokerActivities, ym, yr]);

  const dealName = (id: string) => brokerDeals.find((d) => d.id === id)?.borrower_name ?? 'Deal';

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{brokers[0]?.company ?? 'Dashboard'}</h1>
          <p className="muted">Welcome{me?.full_name ? `, ${me.full_name.split(' ')[0]}` : ''}. {s.inProcess.length} deal{s.inProcess.length === 1 ? '' : 's'} in process{s.attention.length ? ` · ${s.attention.length} need${s.attention.length === 1 ? 's' : ''} a look` : ''}.</p>
        </div>
        <button className="btn btn-primary" onClick={() => navigate('/submit')}>+ Submit a deal</button>
      </div>

      <div className="kpis">
        <Kpi label="In process" value={s.inProcess.length} sub={compact(s.sum(s.inProcess))} />
        <Kpi label="Approved, closing soon" value={s.approved.length} sub={compact(s.sum(s.approved))} tone={s.approved.length ? 'warn' : undefined} />
        <Kpi label="Funded this month" value={compact(s.sum(s.fundedMTD))} sub={`${s.fundedMTD.length} deal${s.fundedMTD.length === 1 ? '' : 's'}`} tone="good" />
        <Kpi label="Funded YTD" value={compact(s.sum(s.fundedYTD))} sub={`${s.fundedYTD.length} deal${s.fundedYTD.length === 1 ? '' : 's'}`} />
        <Kpi label="Pull-through" value={s.pull == null ? '—' : `${s.pull.toFixed(0)}%`} sub="funded ÷ decided deals" />
        <Kpi label="Avg. submit → funded" value={s.avgDays == null ? '—' : `${s.avgDays} days`} />
      </div>

      <div className="dash-grid">
        <section className="card">
          <div className="card-head"><h3>Where your deals are</h3><button className="link-btn small" onClick={() => navigate('/deals?view=board')}>Open board →</button></div>
          <div className="stage-bars stage-bars-wide">
            {s.mainGroups.map((g) => (
              <button key={g.key} className="stage-bar" onClick={() => navigate(`/deals?stage=${g.key}`)} title={`See ${g.label} deals`}>
                <span className="sb-label">{g.label}</span>
                <span className="sb-track"><span className="sb-fill" style={{ width: `${(g.count / s.maxCount) * 100}%`, background: g.color }} /></span>
                <span className="sb-val">{g.count} · {compact(g.amount)}</span>
              </button>
            ))}
          </div>
          <div className="side-chips">
            {s.groups.filter((g) => g.side).map((g) => (
              <button key={g.key} className="side-chip" onClick={() => navigate(`/deals?stage=${g.key}`)}><i style={{ background: g.color }} />{g.label}: <strong>{g.count}</strong></button>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h3>Needs a look</h3></div>
          {s.attention.length === 0 ? <Empty>You’re all caught up.</Empty> : (
            <ul className="attn-list">
              {s.attention.map(({ d, reasons }) => (
                <li key={d.id} onClick={() => navigate(`/deal/${d.id}`)}>
                  <div><strong>{d.borrower_name}</strong> <BrokerStatus stage={d.stage} /><div className="muted small">{money(amt(d))} · submitted {fmtDate(d.created_at)}</div></div>
                  <div className="attn-tags">{reasons.map((r) => <span key={r} className={`tag ${r === 'New note from us' ? 'tag-portal' : r === 'On hold' ? 'tag-warn' : ''}`}>{r}</span>)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h3>Latest updates from us</h3></div>
          {s.recent.length === 0 ? <Empty>No updates yet.</Empty> : (
            <ul className="feed">
              {s.recent.map((a) => (
                <li key={a.id} onClick={() => navigate(`/deal/${a.deal_id}`)}>
                  <div className="feed-top"><strong>{dealName(a.deal_id)}</strong><span className="muted small">{fmtDateTime(a.created_at)}</span></div>
                  <div className="feed-body">{a.body}</div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h3>Funded volume by month</h3></div>
          <div className="month-chart">
            {s.months.map((m) => (
              <div key={m.key} className="mc-col" title={`${m.label}: ${money(m.amount)} across ${m.count} deal(s)`}>
                <div className="mc-val">{m.amount ? compact(m.amount) : ''}</div>
                <div className="mc-bars"><span className="mc-net" style={{ height: `${(m.amount / s.maxMonth) * 100}%`, width: '46%' }} /></div>
                <div className="mc-label">{m.label}</div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function BrokerDeals() {
  const { brokerDeals } = useStore();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'board' ? 'board' : 'list';
  const stage = params.get('stage');
  const setParam = (k: string, v: string | null) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };
  const [q, setQ] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  const rows = useMemo(() => brokerDeals
    .filter((d) => !q || [d.borrower_name, d.business_name, d.property_city].join(' ').toLowerCase().includes(q.toLowerCase()))
    .filter((d) => !stage || brokerGroupOf(d.stage).key === stage)
    .sort((a, b) => b.created_at.localeCompare(a.created_at)), [brokerDeals, q, stage]);

  const columns = BROKER_GROUPS.filter((g) => !g.side || showClosed);

  return (
    <div className="pipeline-page">
      <div className="page-head">
        <div><h1>My deals</h1><p className="muted">{rows.length} deal{rows.length === 1 ? '' : 's'}{stage ? ` in “${BROKER_GROUPS.find((g) => g.key === stage)?.label}”` : ''}</p></div>
        <div className="row-gap">
          <div className="seg">
            <button className={view === 'list' ? 'active' : ''} onClick={() => setParam('view', null)}>List</button>
            <button className={view === 'board' ? 'active' : ''} onClick={() => setParam('view', 'board')}>Board</button>
          </div>
          <button className="btn btn-primary" onClick={() => navigate('/submit')}>+ Submit a deal</button>
        </div>
      </div>
      <div className="toolbar">
        <input className="search" placeholder="Search borrower, business, city…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={stage ?? ''} onChange={(e) => setParam('stage', e.target.value || null)}>
          <option value="">All stages</option>
          {BROKER_GROUPS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
        </select>
        {view === 'board' && <label className="check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /><span>On hold / declined</span></label>}
        {(q || stage) && <button className="link-btn" onClick={() => { setQ(''); setParam('stage', null); }}>Clear</button>}
      </div>

      {view === 'board' ? (
        <div className="board">
          {columns.map((g) => {
            const items = rows.filter((d) => g.stages.includes(d.stage));
            return (
              <div key={g.key} className={`column ${g.side ? 'column-side' : ''}`}>
                <div className="col-head" style={{ borderTopColor: g.color }}>
                  <span>{g.label}</span><span className="col-count">{items.length}</span>
                  <div className="col-total">{compact(items.reduce((a, d) => a + amt(d), 0))}</div>
                </div>
                <div className="col-body">
                  {items.map((d) => (
                    <div key={d.id} className="deal-card" onClick={() => navigate(`/deal/${d.id}`)}>
                      <div className="dc-top"><strong>{d.borrower_name}</strong><span className="dc-amt">{amt(d) ? money(amt(d)) : '—'}</span></div>
                      {d.business_name && <div className="dc-biz">{d.business_name}</div>}
                      <div className="dc-src">Submitted {fmtDate(d.created_at)} · updated {ago(d.last_activity_at).toLowerCase()}</div>
                      {d.approved_amount ? <div className="dc-flags"><span className="tag tag-good">Approved {money(d.approved_amount)}</span></div> : null}
                    </div>
                  ))}
                  {items.length === 0 && <div className="col-empty">None</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card table-card">
          {rows.length === 0 ? <Empty>{brokerDeals.length ? 'No deals match.' : <>No deals yet. <button className="link-btn" onClick={() => navigate('/submit')}>Submit your first deal</button>.</>}</Empty> : (
            <table className="table">
              <thead><tr><th>Borrower</th><th>Submitted</th><th className="num">Amount</th><th>Status</th><th className="num">Days in process</th><th>Last update</th></tr></thead>
              <tbody>{rows.map((d) => (
                <tr key={d.id} className="clickable" onClick={() => navigate(`/deal/${d.id}`)}>
                  <td><strong>{d.borrower_name}</strong>{d.business_name && <div className="muted small">{d.business_name}</div>}</td>
                  <td>{fmtDate(d.created_at)}</td>
                  <td className="num">{money(amt(d) || null)}{d.approved_amount ? <div className="muted small">approved</div> : null}</td>
                  <td><BrokerStatus stage={d.stage} /></td>
                  <td className="num">{isOpen(d) ? daysSince(d.created_at) : '—'}</td>
                  <td className="muted small">{ago(d.last_activity_at)}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function BrokerDealView() {
  const { id } = useParams();
  const { brokerDeals, brokerActivities, brokerMessage } = useStore();
  const navigate = useNavigate();
  const deal = brokerDeals.find((d) => d.id === id);
  const [msg, setMsg] = useState('');
  const [sending, setSending] = useState(false);
  if (!deal) return <div className="card narrow"><p>Deal not found.</p><button className="btn" onClick={() => navigate('/deals')}>Back to my deals</button></div>;
  const updates = brokerActivities.filter((a) => a.deal_id === deal.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const step = brokerStepIndex(deal.stage);
  const dead = DEAD_STAGES.has(deal.stage) || deal.stage === 'on_hold';

  return (
    <div className="broker-deal">
      <button className="link-btn small" onClick={() => navigate(-1)}>← Back</button>
      <div className="page-head">
        <div>
          <h1>{deal.borrower_name}</h1>
          <p className="muted">{[deal.business_name, [deal.property_city, deal.property_state].filter(Boolean).join(', '), `submitted ${fmtDate(deal.created_at)}`].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="broker-amount"><span>{deal.approved_amount ? 'Approved' : 'Requested'}</span><strong>{money(deal.approved_amount ?? deal.requested_amount)}</strong></div>
      </div>

      <div className="card">
        {dead ? (
          <div className={`banner ${deal.stage === 'declined' ? 'banner-bad' : 'banner-warn'}`} style={{ margin: 0 }}>Status: <strong>{brokerStageLabel(deal.stage)}</strong>. See updates below.</div>
        ) : (
          <ol className="tracker">
            {BROKER_STEPS.map((s, i) => (
              <li key={s} className={i < step ? 'done' : i === step ? 'current' : ''}>
                <span className="dot">{i < step ? '✓' : i + 1}</span>
                <span className="lbl">{brokerStageLabel(s)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h3>Updates</h3></div>
        <div className="activity-compose">
          <textarea rows={3} value={msg} placeholder="Send a note to the Business HELOCs team (new docs, borrower updates, questions)…" onChange={(e) => setMsg(e.target.value)} />
          <div className="right" style={{ margin: 0 }}>
            <button className="btn btn-primary" disabled={!msg.trim() || sending} onClick={async () => {
              setSending(true);
              try { await brokerMessage(deal.id, msg.trim()); setMsg(''); } finally { setSending(false); }
            }}>{sending ? 'Sending…' : 'Send'}</button>
          </div>
        </div>
        {updates.length === 0 ? <Empty>No updates yet.</Empty> : (
          <ol className="timeline">
            {updates.map((a) => (
              <li key={a.id} className={`tl-${a.type}`}>
                <div className="tl-dot" />
                <div className="tl-body">
                  <div className="tl-meta"><strong>{a.author}</strong> · {fmtDateTime(a.created_at)}</div>
                  <div className="tl-text">{a.body}</div>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

type Draft = Partial<Deal> & { broker_notes?: string | null };

export function BrokerSubmit() {
  const { submitBrokerDeal, uploadFile, accessToken, notify } = useStore();
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [uploadedPath, setUploadedPath] = useState<string | null>(null);
  const [d, setD] = useState<Draft>({ occupancy: 'primary' });
  const [filled, setFilled] = useState<Set<string>>(new Set());
  const [warnings, setWarnings] = useState<string[]>([]);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const hint = (k: string, extra?: string) => [filled.has(k) ? 'From application — please check' : null, extra].filter(Boolean).join(' · ') || undefined;

  const pick = (f: File | null | undefined) => {
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) { notify('That file is over 25 MB'); return; }
    if (f.type && !ACCEPTED_FILE_TYPES.includes(f.type)) { notify('Upload a PDF or a photo (JPG/PNG)'); return; }
    setFile(f); setUploadedPath(null); setFilled(new Set()); setWarnings([]);
  };

  // Guardrail hook for the future reader. Disabled until VITE_APP_READER_ENABLED=true.
  const read = async () => {
    if (!file) return;
    setReading(true);
    try {
      const path = uploadedPath ?? (await uploadFile(file));
      setUploadedPath(path);
      const r = await readApplication(path, await accessToken());
      if (!r.ok) { notify(r.message); return; }
      const mapped = extractToDealFields(r.extract);
      const { purpose: _ignored, ...fields } = mapped.fields; // purpose is set by our team on the offer, not by the broker
      setD((x) => ({ ...x, ...fields, application_extract: { fields: mapped.fields, sources: r.extract.sources ?? {}, read_at: new Date().toISOString() } }));
      setFilled(new Set(mapped.filledKeys as string[]));
      setWarnings(mapped.warnings);
    } finally { setReading(false); }
  };

  const canSubmit = !!d.borrower_name?.trim() && (!!file || !!d.borrower_phone || !!d.borrower_email);

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const { purpose: _p, ...payload } = d;
      const id = await submitBrokerDeal(payload, file, uploadedPath);
      notify('Deal submitted — we’ll be in touch');
      navigate(`/deal/${id}`);
    } finally { setSaving(false); }
  };

  return (
    <div className="broker-submit">
      <div className="page-head"><div><h1>Submit a deal</h1><p className="muted">Upload the borrower’s application. Only the borrower’s name is required — we’ll take it from there.</p></div></div>

      <div className="card">
        <h3>1. Application</h3>
        <label className={`dropzone ${dragOver ? 'over' : ''} ${file ? 'has-file' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); pick(e.dataTransfer.files?.[0]); }}>
          <input type="file" accept={ACCEPT_ATTR} hidden onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          {file ? (
            <><span className="dz-icon">📄</span><strong>{file.name}</strong><span className="muted small">{(file.size / 1024 / 1024).toFixed(1)} MB · click to replace</span></>
          ) : (
            <><span className="dz-icon">⬆</span><strong>Drop the application here, or click to choose</strong><span className="muted small">PDF or photo (JPG, PNG), up to 25 MB</span></>
          )}
        </label>
        <div className="reader-row">
          <button className="btn" disabled={!file || reading || !readerEnabled} onClick={read}>{reading ? 'Reading…' : 'Fill in from application'}</button>
          <span className="muted small">{readerEnabled ? 'We’ll read the application and pre-fill the form below for you to check. Only the home address is used — never the business address.' : 'Automatic reading is coming soon. For now, just upload the file — our team will key it in.'}</span>
        </div>
        {warnings.length > 0 && <div className="banner banner-warn">{warnings.map((w) => <div key={w}>• {w}</div>)}</div>}
      </div>

      <div className="card">
        <h3>2. Borrower details</h3>
        <p className="muted small">Fill in what you know. Name is required; add a phone or email if you’re not attaching an application.</p>
        <div className="grid3">
          <Field label="Borrower name *" hint={hint('borrower_name')}><TextInput value={d.borrower_name} onChange={set('borrower_name') as any} /></Field>
          <Field label="Business name" hint={hint('business_name')}><TextInput value={d.business_name} onChange={set('business_name')} /></Field>
          <Field label="Co-borrower" hint={hint('co_borrower_name')}><TextInput value={d.co_borrower_name} onChange={set('co_borrower_name')} /></Field>
          <Field label="Phone" hint={hint('borrower_phone')}><TextInput type="tel" value={d.borrower_phone} onChange={set('borrower_phone')} /></Field>
          <Field label="Email" hint={hint('borrower_email')}><TextInput type="email" value={d.borrower_email} onChange={set('borrower_email')} /></Field>
          <Field label="Credit (if known)" hint={hint('fico_band')}><TextInput value={d.fico_band} onChange={set('fico_band')} placeholder="e.g. 720–739" /></Field>
        </div>
        <h4 className="mt">Home address</h4>
        <p className="muted small" style={{ marginTop: -6 }}>The borrower’s <strong>home</strong> — the property the HELOC is on. Not the business address.</p>
        <div className="grid3">
          <Field label="Street" span={2} hint={hint('property_address')}><TextInput value={d.property_address} onChange={set('property_address')} /></Field>
          <Field label="City" hint={hint('property_city')}><TextInput value={d.property_city} onChange={set('property_city')} /></Field>
          <Field label="State" hint={hint('property_state')}><TextInput value={d.property_state} onChange={set('property_state')} maxLength={2} /></Field>
          <Field label="ZIP" hint={hint('property_zip')}><TextInput value={d.property_zip} onChange={set('property_zip')} maxLength={10} /></Field>
        </div>
        <h4 className="mt">The ask</h4>
        <div className="grid3">
          <Field label="Est. home value" hint={hint('property_value')}><NumInput prefix="$" value={d.property_value} onChange={set('property_value')} /></Field>
          <Field label="Mortgage balance(s)" hint={hint('existing_liens')}><NumInput prefix="$" value={d.existing_liens} onChange={set('existing_liens')} /></Field>
          <Field label="Amount requested" hint={hint('requested_amount')}><NumInput prefix="$" value={d.requested_amount} onChange={set('requested_amount')} /></Field>
          <Field label="Use of funds" span={3} hint={hint('purpose_of_funds')}><TextInput value={d.purpose_of_funds} onChange={set('purpose_of_funds')} placeholder="e.g. Equipment, payroll, pay off MCA positions" /></Field>
          <Field label="Notes for our team" span={3}><textarea rows={3} value={d.broker_notes ?? ''} onChange={(e) => set('broker_notes')(e.target.value || null)} placeholder="Anything we should know — timing, other offers, borrower situation" /></Field>
        </div>
      </div>

      <div className="submit-bar">
        <span className="muted small">{canSubmit ? 'Ready to submit.' : 'Add the borrower’s name and an application (or a phone/email).'}</span>
        <button className="btn btn-primary" disabled={!canSubmit || saving} onClick={submit}>{saving ? 'Submitting…' : 'Submit deal'}</button>
      </div>
    </div>
  );
}
