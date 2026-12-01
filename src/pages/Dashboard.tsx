import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDealDrawer } from '../components/Layout';
import { Empty, Kpi, StageBadge } from '../components/ui';
import { ledgerStatus, lineAmount } from '../lib/comp';
import { DEAD_STAGES, FUNDED_STAGES, STAGES, isActiveStage } from '../lib/constants';
import { compact, daysSince, daysUntil, fmtDate, money } from '../lib/format';
import { useStore } from '../lib/store';

export function Dashboard() {
  const { deals, brokers, isAdmin, me, compOf, paymentsOf, brokerOf, settings, profiles, updateDeal, filesOf, activities } = useStore();
  const drawer = useDealDrawer();
  const navigate = useNavigate();

  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const yr = String(now.getFullYear());

  const s = useMemo(() => {
    const active = deals.filter((d) => isActiveStage(d.stage));
    const funded = deals.filter((d) => FUNDED_STAGES.has(d.stage));
    const fundedMTD = funded.filter((d) => d.funded_date?.startsWith(ym));
    const fundedYTD = funded.filter((d) => d.funded_date?.startsWith(yr));
    const sumLine = (xs: typeof deals) => xs.reduce((a, d) => a + lineAmount(d), 0);
    const sumNet = (xs: typeof deals) => xs.reduce((a, d) => a + compOf(d).net, 0);
    let owedToMe = 0, owedToBrokers = 0;
    funded.forEach((d) => {
      const l = ledgerStatus(compOf(d), paymentsOf(d.id));
      owedToMe += l.owedToMe; owedToBrokers += l.owedToBroker;
    });
    const byStage = STAGES.map((st) => {
      const xs = deals.filter((d) => d.stage === st.key);
      return { ...st, count: xs.length, amount: sumLine(xs) };
    });
    const maxStage = Math.max(1, ...byStage.map((b) => b.amount));

    const overdue = active.filter((d) => d.next_action_due && daysUntil(d.next_action_due) < 0);
    const dueToday = active.filter((d) => d.next_action_due && daysUntil(d.next_action_due) === 0);
    const stale = active.filter((d) => daysSince(d.last_activity_at) >= settings.stale_days);
    // Broker wrote last and nobody on the team has touched the deal since.
    const brokerIds = new Set(profiles.filter((p) => p.role === 'broker').map((p) => p.id));
    const lastByDeal = new Map<string, (typeof activities)[number]>();
    activities.forEach((a) => { const cur = lastByDeal.get(a.deal_id); if (!cur || a.created_at > cur.created_at) lastByDeal.set(a.deal_id, a); });
    const brokerMsg = new Set(deals.filter((d) => { const a = lastByDeal.get(d.id); return a && a.type === 'note' && a.user_id && brokerIds.has(a.user_id); }).map((d) => d.id));
    const msgDeals = deals.filter((d) => brokerMsg.has(d.id) && !DEAD_STAGES.has(d.stage));
    const attention = [...new Map([...msgDeals, ...overdue, ...dueToday, ...stale].map((d) => [d.id, d])).values()]
      .sort((a, b) => Number(brokerMsg.has(b.id)) - Number(brokerMsg.has(a.id)) || (a.next_action_due ?? '9999').localeCompare(b.next_action_due ?? '9999'));

    const leaderboard = brokers.map((b) => {
      const xs = deals.filter((d) => d.broker_id === b.id);
      const f = xs.filter((d) => FUNDED_STAGES.has(d.stage));
      const decided = xs.filter((d) => FUNDED_STAGES.has(d.stage) || DEAD_STAGES.has(d.stage));
      return { b, sent: xs.length, active: xs.filter((d) => isActiveStage(d.stage)).length, funded: f.length, fundedAmt: sumLine(f), pull: decided.length ? (f.length / decided.length) * 100 : null };
    }).filter((r) => r.sent > 0).sort((a, b) => b.fundedAmt - a.fundedAmt || b.sent - a.sent).slice(0, 6);

    // Funded comp by month, last 6 months
    const months: { key: string; label: string; gross: number; net: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const xs = funded.filter((d) => d.funded_date?.startsWith(key));
      months.push({ key, label: dt.toLocaleDateString('en-US', { month: 'short' }), gross: xs.reduce((a, d) => a + compOf(d).gross, 0), net: sumNet(xs) });
    }
    const maxMonth = Math.max(1, ...months.map((m) => m.gross));

    return { active, fundedMTD, fundedYTD, sumLine, sumNet, owedToMe, owedToBrokers, byStage, maxStage, attention, overdue, stale, leaderboard, months, maxMonth, brokerMsg, msgCount: msgDeals.length };
  }, [deals, brokers, compOf, paymentsOf, settings.stale_days, ym, yr, activities, profiles]);

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Good {now.getHours() < 12 ? 'morning' : now.getHours() < 17 ? 'afternoon' : 'evening'}{me?.full_name ? `, ${me.full_name.split(' ')[0]}` : ''}</h1>
          <p className="muted">{s.active.length} active deals · {s.attention.length} need attention</p>
        </div>
      </div>

      <div className="kpis">
        <Kpi label="Active pipeline" value={compact(s.sumLine(s.active))} sub={`${s.active.length} deals in process`} />
        {isAdmin && <Kpi label="Expected net in pipeline" value={compact(s.sumNet(s.active))} sub="if everything active funds" />}
        <Kpi label="Funded this month" value={compact(s.sumLine(s.fundedMTD))} sub={`${s.fundedMTD.length} deal${s.fundedMTD.length === 1 ? "" : "s"}${isAdmin ? ` · ${money(s.sumNet(s.fundedMTD))} net` : ''}`} tone="good" />
        <Kpi label="Funded YTD" value={compact(s.sumLine(s.fundedYTD))} sub={`${s.fundedYTD.length} deal${s.fundedYTD.length === 1 ? "" : "s"}${isAdmin ? ` · ${money(s.sumNet(s.fundedYTD))} net` : ''}`} />
        {isAdmin && <Kpi label="Owed to you" value={money(s.owedToMe)} sub="funded, comp not yet received" tone={s.owedToMe > 0 ? 'warn' : undefined} />}
        {isAdmin && <Kpi label="You owe brokers" value={money(s.owedToBrokers)} sub="earned splits not yet paid" tone={s.owedToBrokers > 0 ? 'bad' : undefined} />}
      </div>

      {isAdmin && (() => {
        const inbox = deals.filter((d) => !d.loa_id && !FUNDED_STAGES.has(d.stage) && !DEAD_STAGES.has(d.stage)).sort((a, b) => b.created_at.localeCompare(a.created_at));
        if (!inbox.length) return null;
        return (
          <section className="card inbox">
            <div className="card-head"><h3>New & unassigned ({inbox.length})</h3><span className="muted small">Broker-portal submissions and deals without an LOA</span></div>
            <ul className="attn-list">
              {inbox.map((d) => (
                <li key={d.id} onClick={() => drawer.open(d.id)}>
                  <div>
                    <strong>{d.borrower_name}</strong>{d.source === 'broker_portal' && <span className="tag tag-portal">Portal</span>}{filesOf(d.id).length > 0 && <span className="tag">📎 Application</span>}
                    <div className="muted small">{brokerOf(d)?.company ?? 'Direct'} · {money(d.requested_amount)} requested · {daysSince(d.created_at) === 0 ? 'today' : `${daysSince(d.created_at)}d ago`}{d.broker_notes ? ` · “${d.broker_notes.slice(0, 70)}${d.broker_notes.length > 70 ? '…' : ''}”` : ''}</div>
                  </div>
                  <select className="inline-select" value="" onClick={(e) => e.stopPropagation()} onChange={(e) => e.target.value && updateDeal(d.id, { loa_id: e.target.value })}>
                    <option value="">Assign…</option>
                    {profiles.filter((p) => p.active && (p.role === 'admin' || p.role === 'loa')).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                  </select>
                </li>
              ))}
            </ul>
          </section>
        );
      })()}

      <div className="dash-grid">
        <section className="card">
          <div className="card-head"><h3>Pipeline by stage</h3></div>
          <div className="stage-bars">
            {s.byStage.map((b) => (
              <button key={b.key} className="stage-bar" onClick={() => navigate(`/pipeline?view=list&stage=${b.key}`)} title={`${b.count} deals`}>
                <span className="sb-label">{b.label}</span>
                <span className="sb-track"><span className="sb-fill" style={{ width: `${(b.amount / s.maxStage) * 100}%`, background: b.color }} /></span>
                <span className="sb-val">{b.count} · {compact(b.amount)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="card-head"><h3>Needs attention</h3><span className="muted small">{s.msgCount ? `${s.msgCount} broker message${s.msgCount > 1 ? "s" : ""} · ` : ""}{s.overdue.length} overdue · {s.stale.length} stale ({settings.stale_days}d+)</span></div>
          {s.attention.length === 0 ? <Empty>Nothing overdue. Nice.</Empty> : (
            <ul className="attn-list">
              {s.attention.slice(0, 8).map((d) => {
                const due = d.next_action_due ? daysUntil(d.next_action_due) : null;
                const idle = daysSince(d.last_activity_at);
                return (
                  <li key={d.id} onClick={() => drawer.open(d.id, s.brokerMsg.has(d.id) ? 'activity' : undefined)}>
                    <div>
                      <strong>{d.borrower_name}</strong> <StageBadge stage={d.stage} />
                      <div className="muted small">{d.next_action ?? 'No next action set'}{brokerOf(d) ? ` · ${brokerOf(d)!.company}` : ''}</div>
                    </div>
                    <div className="attn-tags">
                      {s.brokerMsg.has(d.id) && <span className="tag tag-portal">Broker message</span>}
                      {due != null && due < 0 && <span className="tag tag-bad">{-due}d overdue</span>}
                      {due === 0 && <span className="tag tag-warn">Due today</span>}
                      {idle >= settings.stale_days && <span className="tag">Idle {idle}d</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="card">
          <div className="card-head"><h3>Broker leaderboard</h3></div>
          {s.leaderboard.length === 0 ? <Empty>No broker deals yet.</Empty> : (
            <table className="table compact-table">
              <thead><tr><th>Broker</th><th className="num">Sent</th><th className="num">Active</th><th className="num">Funded</th><th className="num">Pull-thru</th><th className="num">Funded $</th></tr></thead>
              <tbody>{s.leaderboard.map((r) => (
                <tr key={r.b.id}><td>{r.b.company}</td><td className="num">{r.sent}</td><td className="num">{r.active}</td><td className="num">{r.funded}</td>
                  <td className="num">{r.pull == null ? '—' : `${r.pull.toFixed(0)}%`}</td><td className="num">{compact(r.fundedAmt)}</td></tr>
              ))}</tbody>
            </table>
          )}
        </section>

        {isAdmin ? (
          <section className="card">
            <div className="card-head"><h3>Comp by funded month</h3><span className="legend"><i className="lg-gross" />Gross <i className="lg-net" />Net</span></div>
            <div className="month-chart">
              {s.months.map((m) => (
                <div key={m.key} className="mc-col" title={`${m.label}: gross ${money(m.gross)}, net ${money(m.net)}`}>
                  <div className="mc-val">{m.gross ? compact(m.gross) : ''}</div>
                  <div className="mc-bars">
                    <span className="mc-gross" style={{ height: `${(m.gross / s.maxMonth) * 100}%` }} />
                    <span className="mc-net" style={{ height: `${(m.net / s.maxMonth) * 100}%` }} />
                  </div>
                  <div className="mc-label">{m.label}</div>
                </div>
              ))}
            </div>
          </section>
        ) : (
          <section className="card">
            <div className="card-head"><h3>Closing soon</h3></div>
            {(() => {
              const xs = s.active.filter((d) => d.expected_close).sort((a, b) => a.expected_close!.localeCompare(b.expected_close!)).slice(0, 6);
              return xs.length === 0 ? <Empty>No expected close dates set.</Empty> : (
                <ul className="attn-list">{xs.map((d) => (
                  <li key={d.id} onClick={() => drawer.open(d.id)}><div><strong>{d.borrower_name}</strong> <StageBadge stage={d.stage} /></div><span className="muted small">{fmtDate(d.expected_close)}</span></li>
                ))}</ul>
              );
            })()}
          </section>
        )}
      </div>
    </div>
  );
}
