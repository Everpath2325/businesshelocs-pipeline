import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useDealDrawer } from '../components/Layout';
import { Empty, PurposeBadge, StageBadge } from '../components/ui';
import { cltv, lineAmount } from '../lib/comp';
import { ALL_STAGES, FUNDED_STAGES, SIDE_STAGES, STAGES, stageDef } from '../lib/constants';
import { compact, daysSince, daysUntil, downloadCsv, fmtDate, money } from '../lib/format';
import { useStore } from '../lib/store';
import type { Deal } from '../lib/types';

type SortKey = 'borrower' | 'stage' | 'amount' | 'lender' | 'broker' | 'updated' | 'due' | 'net';

export function Pipeline() {
  const { deals, lenders, brokers, profiles, isAdmin, moveStage, lenderOf, brokerOf, loaOf, compOf, settings, offersOf } = useStore();
  const drawer = useDealDrawer();
  const [params, setParams] = useSearchParams();
  const view = (params.get('view') as 'board' | 'list') ?? 'board';
  const stageFilter = params.get('stage');
  const setParam = (k: string, v: string | null) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }); };

  const [q, setQ] = useState('');
  const [lender, setLender] = useState('');
  const [broker, setBroker] = useState('');
  const [loa, setLoa] = useState('');
  const [purpose, setPurpose] = useState('');
  const [showSide, setShowSide] = useState(false);
  const [showClosed, setShowClosed] = useState(true);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'updated', dir: -1 });
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return deals.filter((d) => {
      if (lender && d.lender_id !== lender) return false;
      if (broker === '__direct' ? d.broker_id : broker && d.broker_id !== broker) return false;
      if (loa && d.loa_id !== loa) return false;
      if (purpose && (purpose === '__none' ? d.purpose != null : d.purpose !== purpose)) return false;
      if (stageFilter && d.stage !== stageFilter) return false;
      if (term) {
        const hay = [d.borrower_name, d.business_name, d.property_city, d.lender_loan_number, brokerOf(d)?.company, d.borrower_email, d.borrower_phone].join(' ').toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [deals, q, lender, broker, loa, purpose, stageFilter, brokerOf]);

  const columns = [...STAGES.filter((s) => showClosed || s.key !== 'closed'), ...(showSide ? SIDE_STAGES : [])];

  const sorted = useMemo(() => {
    const val = (d: Deal): string | number => {
      switch (sort.k) {
        case 'borrower': return d.borrower_name.toLowerCase();
        case 'stage': return ALL_STAGES.findIndex((s) => s.key === d.stage);
        case 'amount': return lineAmount(d);
        case 'lender': return lenderOf(d)?.name ?? '';
        case 'broker': return brokerOf(d)?.company ?? '';
        case 'due': return d.next_action_due ?? '9999';
        case 'net': return compOf(d).net;
        default: return d.updated_at;
      }
    };
    return [...filtered].sort((a, b) => (val(a) < val(b) ? -1 : val(a) > val(b) ? 1 : 0) * sort.dir);
  }, [filtered, sort, lenderOf, brokerOf, compOf]);

  const th = (k: SortKey, label: string, num = false) => (
    <th className={`sortable ${num ? 'num' : ''}`} onClick={() => setSort((s) => ({ k, dir: s.k === k ? (-s.dir as 1 | -1) : 1 }))}>
      {label}{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
    </th>
  );

  const exportCsv = () => {
    const rows: (string | number | null)[][] = [[
      'Borrower', 'Business', 'Stage', 'Purpose', 'Lender', 'Loan type', 'Broker', 'LOA', 'City', 'State', 'Property value', 'Existing liens',
      'Requested', 'Approved', 'CLTV %', 'FICO', 'Next action', 'Due', 'Expected close', 'Funded', 'Loan #',
      ...(isAdmin ? ['Comp bps', 'Gross comp', 'Broker share', 'Net comp'] : []), 'Created',
    ]];
    sorted.forEach((d) => {
      const c = compOf(d);
      const cl = cltv(d);
      rows.push([
        d.borrower_name, d.business_name, stageDef(d.stage).label, d.purpose, lenderOf(d)?.name ?? '', d.loan_type, brokerOf(d)?.company ?? 'Direct', loaOf(d)?.full_name ?? '',
        d.property_city, d.property_state, d.property_value, d.existing_liens, d.requested_amount, d.approved_amount, cl == null ? '' : cl.toFixed(1), d.fico_band,
        d.next_action, d.next_action_due, d.expected_close, d.funded_date, d.lender_loan_number,
        ...(isAdmin ? [c.bps ?? 'manual', c.gross, c.broker, c.net] : []), d.created_at.slice(0, 10),
      ]);
    });
    downloadCsv(`pipeline-${new Date().toISOString().slice(0, 10)}.csv`, rows);
  };

  const anyFilter = q || lender || broker || loa || purpose || stageFilter;

  return (
    <div className="pipeline-page">
      <div className="page-head">
        <div><h1>Pipeline</h1><p className="muted">{filtered.length} deals · {compact(filtered.filter((d) => !FUNDED_STAGES.has(d.stage)).reduce((a, d) => a + lineAmount(d), 0))} not yet funded</p></div>
        <div className="seg">
          <button className={view === 'board' ? 'active' : ''} onClick={() => setParam('view', null)}>Board</button>
          <button className={view === 'list' ? 'active' : ''} onClick={() => setParam('view', 'list')}>List</button>
        </div>
      </div>

      <div className="toolbar">
        <input className="search" placeholder="Search borrower, business, city, loan #…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={lender} onChange={(e) => setLender(e.target.value)}><option value="">All lenders</option>{lenders.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
        <select value={broker} onChange={(e) => setBroker(e.target.value)}><option value="">All sources</option><option value="__direct">Direct (no broker)</option>{brokers.map((b) => <option key={b.id} value={b.id}>{b.company}</option>)}</select>
        {isAdmin && <select value={loa} onChange={(e) => setLoa(e.target.value)}><option value="">All LOAs</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>}
        <select value={purpose} onChange={(e) => setPurpose(e.target.value)}><option value="">Any purpose</option><option value="business">Business</option><option value="consumer">Consumer</option><option value="__none">Not set yet</option></select>
        {view === 'list' && (
          <select value={stageFilter ?? ''} onChange={(e) => setParam('stage', e.target.value || null)}><option value="">All stages</option>{ALL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
        )}
        {view === 'board' && <>
          <label className="check"><input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /><span>Closed</span></label>
          <label className="check"><input type="checkbox" checked={showSide} onChange={(e) => setShowSide(e.target.checked)} /><span>On hold / declined / withdrawn</span></label>
        </>}
        {anyFilter && <button className="link-btn" onClick={() => { setQ(''); setLender(''); setBroker(''); setLoa(''); setPurpose(''); setParam('stage', null); }}>Clear filters</button>}
        <div className="spacer" />
        <button className="btn" onClick={exportCsv}>Export CSV</button>
      </div>

      {view === 'board' ? (
        <div className="board">
          {columns.map((col) => {
            const items = filtered.filter((d) => d.stage === col.key).sort((a, b) => (a.next_action_due ?? '9999').localeCompare(b.next_action_due ?? '9999'));
            const total = items.reduce((a, d) => a + lineAmount(d), 0);
            return (
              <div key={col.key}
                className={`column ${overCol === col.key ? 'drop' : ''} ${col.group === 'side' ? 'column-side' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setOverCol(col.key); }}
                onDragLeave={() => setOverCol((c) => (c === col.key ? null : c))}
                onDrop={(e) => { e.preventDefault(); setOverCol(null); if (dragId) moveStage(dragId, col.key); setDragId(null); }}>
                <div className="col-head" style={{ borderTopColor: col.color }}>
                  <span>{col.label}</span><span className="col-count">{items.length}</span>
                  <div className="col-total">{compact(total)}</div>
                </div>
                <div className="col-body">
                  {items.map((d) => {
                    const due = d.next_action_due ? daysUntil(d.next_action_due) : null;
                    const idle = daysSince(d.last_activity_at);
                    const stale = col.group === 'active' && idle >= settings.stale_days;
                    const b = brokerOf(d);
                    return (
                      <div key={d.id} className={`deal-card ${dragId === d.id ? 'dragging' : ''}`} draggable
                        onDragStart={(e) => { setDragId(d.id); e.dataTransfer.effectAllowed = 'move'; }}
                        onDragEnd={() => { setDragId(null); setOverCol(null); }}
                        onClick={() => drawer.open(d.id)}>
                        <div className="dc-top"><strong>{d.borrower_name}</strong><span className="dc-amt">{lineAmount(d) ? money(lineAmount(d)) : '—'}</span></div>
                        {d.business_name && <div className="dc-biz">{d.business_name}</div>}
                        <div className="dc-meta">
                          <span className="chip">{lenderOf(d)?.name.split(' ')[0] ?? 'No lender'}</span>
                          <PurposeBadge purpose={d.purpose} />
                          {isAdmin && compOf(d).net > 0 && <span className="dc-net">{money(compOf(d).net)} net</span>}
                        </div>
                        <div className="dc-src">{b ? b.company : 'Direct'}{loaOf(d) && isAdmin ? ` · ${loaOf(d)!.full_name?.split(' ')[0]}` : ''}</div>
                        {(d.source === 'broker_portal' || !d.loa_id || offersOf(d.id).length > 0) && (
                          <div className="dc-flags">
                            {d.source === 'broker_portal' && <span className="tag tag-portal">Portal</span>}
                            {!d.loa_id && <span className="tag tag-warn">Unassigned</span>}
                            {offersOf(d.id).length > 0 && <span className="tag">{offersOf(d.id).length} offer{offersOf(d.id).length > 1 ? 's' : ''}</span>}
                          </div>
                        )}
                        {(d.next_action || stale) && (
                          <div className="dc-next">
                            {d.next_action && <span className={due != null && due < 0 ? 'text-bad' : due === 0 ? 'text-warn' : ''}>→ {d.next_action}{d.next_action_due ? ` · ${due! < 0 ? `${-due!}d overdue` : due === 0 ? 'today' : fmtDate(d.next_action_due)}` : ''}</span>}
                            {stale && <span className="tag">Idle {idle}d</span>}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {items.length === 0 && <div className="col-empty">Drop deals here</div>}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card table-card">
          {sorted.length === 0 ? <Empty>No deals match these filters.</Empty> : (
            <table className="table">
              <thead><tr>
                {th('borrower', 'Borrower')}{th('stage', 'Stage')}<th>Purpose</th>{th('lender', 'Lender')}{th('broker', 'Source')}
                {th('amount', 'Line', true)}<th className="num">CLTV</th>{isAdmin && th('net', 'Net comp', true)}{th('due', 'Next action')}{th('updated', 'Updated')}
              </tr></thead>
              <tbody>
                {sorted.map((d) => {
                  const due = d.next_action_due ? daysUntil(d.next_action_due) : null;
                  const cl = cltv(d);
                  return (
                    <tr key={d.id} className="clickable" onClick={() => drawer.open(d.id)}>
                      <td><strong>{d.borrower_name}</strong>{d.business_name && <div className="muted small">{d.business_name}</div>}</td>
                      <td><StageBadge stage={d.stage} /></td>
                      <td><PurposeBadge purpose={d.purpose} /></td>
                      <td>{lenderOf(d)?.name ?? '—'}</td>
                      <td>{brokerOf(d)?.company ?? <span className="muted">Direct</span>}</td>
                      <td className="num">{money(lineAmount(d))}</td>
                      <td className={`num ${cl != null && cl > 85 ? 'text-warn' : ''}`}>{cl == null ? '—' : `${cl.toFixed(0)}%`}</td>
                      {isAdmin && <td className="num">{money(compOf(d).net)}</td>}
                      <td>{d.next_action ? <span className={due != null && due < 0 ? 'text-bad' : ''}>{d.next_action}{d.next_action_due && <span className="muted small"> · {fmtDate(d.next_action_due)}</span>}</span> : <span className="muted">—</span>}</td>
                      <td className="muted small">{daysSince(d.updated_at) === 0 ? 'Today' : `${daysSince(d.updated_at)}d ago`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
