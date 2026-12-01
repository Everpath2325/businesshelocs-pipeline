import { useMemo, useState } from 'react';
import { mapCsv, parseCsv, TEMPLATE_EXAMPLE, TEMPLATE_HEADERS, type ImportResult } from '../lib/importCsv';
import { stageDef } from '../lib/constants';
import { downloadCsv, money } from '../lib/format';
import { useStore } from '../lib/store';
import { Check } from './ui';

const MAX_ROWS = 2000;

export function ImportDeals() {
  const { lenders, brokers, profiles, deals, saveBroker, importDeals, notify } = useStore();
  const [fileName, setFileName] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [skipDupes, setSkipDupes] = useState(true);
  const [createBrokers, setCreateBrokers] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [done, setDone] = useState<number | null>(null);

  const read = async (f: File) => {
    setDone(null);
    const text = await f.text();
    const table = parseCsv(text);
    if (table.length < 2) { notify('That file has no rows to import'); return; }
    if (table.length - 1 > MAX_ROWS) { notify(`Please split the file — max ${MAX_ROWS} rows at a time`); return; }
    setFileName(f.name);
    setResult(mapCsv(table, { lenders, brokers, profiles, existing: deals }));
  };

  const plan = useMemo(() => {
    if (!result) return null;
    const valid = result.rows.filter((r) => !r.errors.length && !(skipDupes && r.duplicate));
    const errored = result.rows.filter((r) => r.errors.length);
    const dupes = result.rows.filter((r) => !r.errors.length && r.duplicate);
    const newBrokers = [...new Set(valid.map((r) => r.newBroker).filter(Boolean) as string[])];
    return { valid, errored, dupes, newBrokers };
  }, [result, skipDupes]);

  const run = async () => {
    if (!plan || !plan.valid.length) return;
    setProgress(0);
    try {
      const brokerIds = new Map<string, string>();
      if (createBrokers) {
        for (const name of plan.newBrokers) {
          const b = await saveBroker({ company: name, active: true, agreement_on_file: false, w9_on_file: false });
          brokerIds.set(name, b.id);
        }
      }
      const rows = plan.valid.map((r) => ({ ...r.deal, ...(r.newBroker && brokerIds.has(r.newBroker) ? { broker_id: brokerIds.get(r.newBroker)! } : {}) }));
      const n = await importDeals(rows, setProgress);
      setDone(n);
      setResult(null); setFileName(null);
      notify(`Imported ${n} deal${n === 1 ? '' : 's'}`);
    } finally { setProgress(null); }
  };

  return (
    <section className="card">
      <div className="card-head"><h3>Import existing deals</h3>
        <button className="btn btn-sm" onClick={() => downloadCsv('businesshelocs-import-template.csv', [TEMPLATE_HEADERS, TEMPLATE_EXAMPLE])}>Download template</button>
      </div>
      <p className="muted small">Bring your current pipeline in from a spreadsheet (save it as CSV). Column names are matched loosely, so “Client”, “Status” or “Referred By” work too. Nothing is saved until you review the preview and click Import. Payment history isn’t imported; record received comp on each deal afterwards.</p>
      <label className="btn upload-btn">
        {fileName ? `📄 ${fileName} — choose another` : 'Choose CSV file'}
        <input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) read(f); }} />
      </label>
      {done != null && <div className="banner banner-info">Imported {done} deal{done === 1 ? '' : 's'}. They’re on the Pipeline now, each tagged “Imported from CSV” in its activity.</div>}

      {result && plan && (
        <div className="import-preview">
          <div className="import-summary">
            <span className="tag tag-good">{plan.valid.length} ready</span>
            {plan.errored.length > 0 && <span className="tag tag-bad">{plan.errored.length} need fixing</span>}
            {plan.dupes.length > 0 && <span className="tag tag-warn">{plan.dupes.length} look like duplicates</span>}
            {result.unknownHeaders.length > 0 && <span className="muted small">Ignored columns: {result.unknownHeaders.join(', ')}</span>}
          </div>
          <div className="row-gap" style={{ margin: '8px 0' }}>
            {plan.dupes.length > 0 && <Check checked={skipDupes} onChange={setSkipDupes} label="Skip likely duplicates" />}
            {plan.newBrokers.length > 0 && <Check checked={createBrokers} onChange={setCreateBrokers} label={`Create ${plan.newBrokers.length} new broker${plan.newBrokers.length > 1 ? 's' : ''}: ${plan.newBrokers.join(', ')}`} />}
          </div>
          <div className="import-table">
            <table className="table compact-table">
              <thead><tr><th>Row</th><th>Borrower</th><th>Stage</th><th>Lender</th><th>Broker</th><th className="num">Amount</th><th>Issues</th></tr></thead>
              <tbody>
                {result.rows.map((r) => {
                  const skipped = r.errors.length > 0 || (skipDupes && r.duplicate);
                  const lender = lenders.find((l) => l.id === r.deal.lender_id);
                  const broker = brokers.find((b) => b.id === r.deal.broker_id);
                  return (
                    <tr key={r.line} className={skipped ? 'row-skip' : ''}>
                      <td>{r.line}</td>
                      <td>{r.deal.borrower_name || <span className="muted">—</span>}</td>
                      <td>{r.deal.stage ? stageDef(r.deal.stage).label : '—'}</td>
                      <td>{lender?.name ?? '—'}</td>
                      <td>{broker?.company ?? (r.newBroker ? <span>{r.newBroker} <span className="tag">new</span></span> : '—')}</td>
                      <td className="num">{money(r.deal.approved_amount ?? r.deal.requested_amount ?? null)}</td>
                      <td className="issues">
                        {r.errors.map((e) => <div key={e} className="text-bad">✕ {e}</div>)}
                        {r.warnings.map((w) => <div key={w} className="text-warn">! {w}</div>)}
                        {skipped && !r.errors.length && <div className="muted">Skipped</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="right row-gap">
            <button className="btn" onClick={() => { setResult(null); setFileName(null); }}>Cancel</button>
            <button className="btn btn-primary" disabled={!plan.valid.length || progress != null} onClick={run}>
              {progress != null ? `Importing… ${progress}/${plan.valid.length}` : `Import ${plan.valid.length} deal${plan.valid.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
