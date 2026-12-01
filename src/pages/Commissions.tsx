import { useMemo, useState } from 'react';
import { useDealDrawer } from '../components/Layout';
import { Empty, Kpi, PurposeBadge, StageBadge } from '../components/ui';
import { ledgerStatus, lineAmount } from '../lib/comp';
import { FUNDED_STAGES, isActiveStage } from '../lib/constants';
import { downloadCsv, fmtDate, money, money2 } from '../lib/format';
import { useStore } from '../lib/store';

type Period = 'all' | 'mtd' | 'last' | 'ytd' | 'lastyear';
type Filter = 'all' | 'owed_me' | 'owed_broker';

export function Commissions() {
  const { deals, lenders, compOf, paymentsOf, lenderOf, brokerOf } = useStore();
  const drawer = useDealDrawer();
  const [period, setPeriod] = useState<Period>('ytd');
  const [filter, setFilter] = useState<Filter>('all');
  const [lender, setLender] = useState('');

  const inPeriod = (date: string | null) => {
    if (period === 'all') return true;
    if (!date) return false;
    const n = new Date();
    const y = n.getFullYear(), m = n.getMonth();
    const key = (yy: number, mm: number) => `${yy}-${String(mm + 1).padStart(2, '0')}`;
    if (period === 'mtd') return date.startsWith(key(y, m));
    if (period === 'last') { const d = new Date(y, m - 1, 1); return date.startsWith(key(d.getFullYear(), d.getMonth())); }
    if (period === 'ytd') return date.startsWith(String(y));
    return date.startsWith(String(y - 1));
  };

  const rows = useMemo(() => deals
    .filter((d) => FUNDED_STAGES.has(d.stage) && inPeriod(d.funded_date) && (!lender || d.lender_id === lender))
    .map((d) => { const c = compOf(d); return { d, c, l: ledgerStatus(c, paymentsOf(d.id)) }; })
    .sort((a, b) => (b.d.funded_date ?? '').localeCompare(a.d.funded_date ?? '')),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [deals, period, lender, compOf, paymentsOf]);

  const shown = rows.filter((r) => filter === 'all' || (filter === 'owed_me' ? r.l.owedToMe > 0.009 : r.l.owedToBroker > 0.009));
  const tot = rows.reduce((a, r) => ({
    volume: a.volume + r.c.baseAmount, gross: a.gross + r.c.gross, broker: a.broker + r.c.broker, loa: a.loa + r.c.loa, net: a.net + r.c.net,
    received: a.received + r.l.received, owedMe: a.owedMe + r.l.owedToMe, brokerPaid: a.brokerPaid + r.l.brokerPaid, owedBroker: a.owedBroker + r.l.owedToBroker,
  }), { volume: 0, gross: 0, broker: 0, loa: 0, net: 0, received: 0, owedMe: 0, brokerPaid: 0, owedBroker: 0 });

  const forecast = useMemo(() => deals.filter((d) => isActiveStage(d.stage) && (!lender || d.lender_id === lender))
    .map((d) => ({ d, c: compOf(d) })).sort((a, b) => b.c.net - a.c.net), [deals, lender, compOf]);
  const fTot = forecast.reduce((a, r) => a + r.c.net, 0);

  const exportCsv = () => downloadCsv(`commissions-${period}-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['Borrower', 'Business', 'Lender', 'Purpose', 'Broker', 'Funded date', 'Line amount', 'Bps', 'Gross comp', 'Received', 'Outstanding from lender', 'Broker share', 'Broker paid', 'Broker owed', 'LOA split', 'Net', 'Loan #'],
    ...shown.map(({ d, c, l }) => [d.borrower_name, d.business_name, lenderOf(d)?.name ?? '', d.purpose, brokerOf(d)?.company ?? 'Direct', d.funded_date,
      c.baseAmount, c.bps ?? 'manual', c.gross, l.received, l.owedToMe, c.broker, l.brokerPaid, l.owedToBroker, c.loa, c.net, d.lender_loan_number]),
  ]);

  return (
    <div>
      <div className="page-head">
        <div><h1>Commissions</h1><p className="muted">What you’ve earned, what’s been paid, and what you owe — by funded date</p></div>
        <button className="btn" onClick={exportCsv}>Export CSV</button>
      </div>

      <div className="toolbar">
        <div className="seg">
          {([['mtd', 'This month'], ['last', 'Last month'], ['ytd', 'YTD'], ['lastyear', 'Last year'], ['all', 'All time']] as [Period, string][]).map(([k, l]) => (
            <button key={k} className={period === k ? 'active' : ''} onClick={() => setPeriod(k)}>{l}</button>
          ))}
        </div>
        <select value={lender} onChange={(e) => setLender(e.target.value)}><option value="">All lenders</option>{lenders.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </div>

      <div className="kpis">
        <Kpi label="Funded volume" value={money(tot.volume)} sub={`${rows.length} deals`} />
        <Kpi label="Gross comp earned" value={money(tot.gross)} />
        <Kpi label="Broker splits" value={money(tot.broker)} sub={`${money(tot.brokerPaid)} paid`} />
        <Kpi label="Your net" value={money(tot.net)} tone="good" sub={tot.loa ? `after ${money(tot.loa)} LOA splits` : undefined} />
        <Kpi label="Outstanding from lenders" value={money(tot.owedMe)} tone={tot.owedMe > 0 ? 'warn' : undefined} sub={`${money(tot.received)} received`} />
        <Kpi label="Owed to brokers" value={money(tot.owedBroker)} tone={tot.owedBroker > 0 ? 'bad' : undefined} />
      </div>

      <div className="card table-card">
        <div className="card-head">
          <h3>Funded deals</h3>
          <div className="seg small-seg">
            <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>All</button>
            <button className={filter === 'owed_me' ? 'active' : ''} onClick={() => setFilter('owed_me')}>Awaiting lender comp</button>
            <button className={filter === 'owed_broker' ? 'active' : ''} onClick={() => setFilter('owed_broker')}>Broker payout due</button>
          </div>
        </div>
        {shown.length === 0 ? <Empty>No funded deals in this view.</Empty> : (
          <table className="table">
            <thead><tr>
              <th>Borrower</th><th>Lender</th><th>Funded</th><th className="num">Line</th><th className="num">Bps</th><th className="num">Gross</th>
              <th className="num">Received</th><th className="num">Broker share</th><th className="num">Broker paid</th><th className="num">Net</th><th>Status</th>
            </tr></thead>
            <tbody>
              {shown.map(({ d, c, l }) => (
                <tr key={d.id} className="clickable" onClick={() => drawer.open(d.id, 'comp')}>
                  <td><strong>{d.borrower_name}</strong><div className="muted small">{brokerOf(d)?.company ?? 'Direct'} · <PurposeBadge purpose={d.purpose} /></div></td>
                  <td>{lenderOf(d)?.name ?? '—'}</td>
                  <td>{fmtDate(d.funded_date)}</td>
                  <td className="num">{money(lineAmount(d))}</td>
                  <td className="num">{c.bps ?? 'manual'}</td>
                  <td className="num">{money2(c.gross)}</td>
                  <td className={`num ${l.owedToMe > 0.009 ? 'text-warn' : 'text-good'}`}>{money2(l.received)}</td>
                  <td className="num">{c.broker ? money2(c.broker) : <span className="muted">—</span>}</td>
                  <td className={`num ${l.owedToBroker > 0.009 ? 'text-bad' : ''}`}>{c.broker ? money2(l.brokerPaid) : <span className="muted">—</span>}</td>
                  <td className="num"><strong>{money2(c.net)}</strong></td>
                  <td>
                    {l.owedToMe > 0.009 && <span className="tag tag-warn">Awaiting comp</span>}
                    {l.owedToMe <= 0.009 && l.owedToBroker > 0.009 && <span className="tag tag-bad">Pay broker</span>}
                    {l.owedToMe <= 0.009 && l.owedToBroker <= 0.009 && <span className="tag tag-good">Settled</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <td colSpan={3}><strong>Total ({shown.length})</strong></td>
              <td className="num">{money(shown.reduce((a, r) => a + r.c.baseAmount, 0))}</td><td />
              <td className="num">{money2(shown.reduce((a, r) => a + r.c.gross, 0))}</td>
              <td className="num">{money2(shown.reduce((a, r) => a + r.l.received, 0))}</td>
              <td className="num">{money2(shown.reduce((a, r) => a + r.c.broker, 0))}</td>
              <td className="num">{money2(shown.reduce((a, r) => a + r.l.brokerPaid, 0))}</td>
              <td className="num"><strong>{money2(shown.reduce((a, r) => a + r.c.net, 0))}</strong></td><td />
            </tr></tfoot>
          </table>
        )}
      </div>

      <div className="card table-card">
        <div className="card-head"><h3>Pipeline forecast</h3><span className="muted small">Expected net if every active deal funds at its current amount: <strong>{money(fTot)}</strong></span></div>
        {forecast.length === 0 ? <Empty>No active deals.</Empty> : (
          <table className="table compact-table">
            <thead><tr><th>Borrower</th><th>Stage</th><th>Lender</th><th className="num">Line</th><th className="num">Bps</th><th className="num">Gross</th><th className="num">Broker</th><th className="num">Net</th></tr></thead>
            <tbody>{forecast.map(({ d, c }) => (
              <tr key={d.id} className="clickable" onClick={() => drawer.open(d.id, 'comp')}>
                <td>{d.borrower_name} <PurposeBadge purpose={d.purpose} /></td><td><StageBadge stage={d.stage} /></td><td>{lenderOf(d)?.name ?? '—'}</td>
                <td className="num">{money(c.baseAmount)}</td><td className="num">{c.bps ?? 'manual'}</td>
                <td className="num">{money(c.gross)}</td><td className="num">{c.broker ? money(c.broker) : '—'}</td><td className="num"><strong>{money(c.net)}</strong></td>
              </tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </div>
  );
}
