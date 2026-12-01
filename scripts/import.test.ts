// Tests for CSV import parsing and mapping.
import { mapCsv, matchStage, parseCsv, parseDate, parseMoney, TEMPLATE_EXAMPLE, TEMPLATE_HEADERS } from '../src/lib/importCsv';
import { buildSeed } from '../src/lib/seed';

let fails = 0;
const ok = (name: string, cond: boolean, got?: unknown) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  (got ${JSON.stringify(got)})`}`); };
const seed = buildSeed();
const ctx = { lenders: seed.lenders, brokers: seed.brokers, profiles: seed.profiles, existing: seed.deals };

// parser
let t = parseCsv('﻿a,b,c\r\n1,"x, y","he said ""hi"""\n\n2,"multi\nline",3\n');
ok('parse: BOM + CRLF + quotes + blank lines', t.length === 3 && t[1][1] === 'x, y' && t[1][2] === 'he said "hi"' && t[2][1] === 'multi\nline', t);
t = parseCsv('a,b\n1,');
ok('parse: trailing empty cell', t[1].length === 2 && t[1][1] === '', t);

// values
ok('money: $150,000', parseMoney('$150,000') === 150000);
ok('money: 150k', parseMoney('150k') === 150000);
ok('money: junk', parseMoney('lots') === 'bad');
ok('date: ISO', parseDate('2026-12-05') === '2026-12-05');
ok('date: US', parseDate('12/5/2026') === '2026-12-05');
ok('date: 2-digit year', parseDate('1/9/27') === '2027-01-09');
ok('date: impossible', parseDate('2/30/2026') === 'bad');
ok('stage: label', matchStage('Clear to close') === 'clear_to_close');
ok('stage: synonym', matchStage('CTC') === 'clear_to_close' && matchStage('dead') === 'withdrawn');
ok('stage: blank -> received', matchStage('') === 'received');
ok('stage: unknown', matchStage('purple') === null);

// template round-trip
const csv = [TEMPLATE_HEADERS, TEMPLATE_EXAMPLE].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\n');
let r = mapCsv(parseCsv(csv), ctx);
ok('template: all headers recognized', r.unknownHeaders.length === 0, r.unknownHeaders);
const row = r.rows[0];
ok('template row: no errors', row.errors.length === 0, row.errors);
ok('template row: lender Figure + business', row.deal.lender_id === 'l-figure' && row.deal.purpose === 'business', row.deal);
ok('template row: broker matched by name', row.deal.broker_id === 'b1', row.deal.broker_id);
ok('template row: stage processing', row.deal.stage === 'processing');
ok('template row: money parsed', row.deal.property_value === 550000 && row.deal.requested_amount === 150000);
ok('template row: fico band', row.deal.fico_band === '740–759', row.deal.fico_band);

// messy real-world sheet
r = mapCsv(parseCsv([
  'Client,Company,Address,Value,Mortgage Balance,Amount,Status,Lender,Purpose,Referred By,Assigned To,Funded,Credit Score,E-mail',
  'Bob Jones,Jones Plumbing,9 Elm St,400000,150000,$90k,Funded,lit,,Brand New Broker LLC,Jordan,11/2/2026,712,bob@x.com',
  ',No Name Co,,,,,,,,,,,,',
  'Ann Lee,,,,,abc,purple,Chase,Personal,direct,Nobody,13/40/2026,,not-an-email',
  'Cara Figure,,,,,100000,UW,Figure,Consumer,,,,,',
  'Angela Moretti,Moretti Bakery LLC,,,,150000,Closed,Figure,Business,,,10/1/2026,,',
].join('\n')), ctx);
const [bob, noname, ann, cara, dupe] = r.rows;
ok('messy: aliases mapped', r.unknownHeaders.length === 0, r.unknownHeaders);
ok('messy: lit -> Lit Financial, purpose consumer from lender', bob.deal.lender_id === 'l-lit' && bob.deal.purpose === 'consumer' && bob.errors.length === 0, bob);
ok('messy: 90k parsed', bob.deal.requested_amount === 90000);
ok('messy: unknown broker flagged for creation', bob.newBroker === 'Brand New Broker LLC' && !bob.deal.broker_id);
ok('messy: LOA matched by first name', bob.deal.loa_id === 'u-loa1', bob.deal.loa_id);
ok('messy: funded date parsed', bob.deal.funded_date === '2026-11-02' && bob.deal.stage === 'funded');
ok('messy: missing name is an error', noname.errors.some((e) => e.includes('Borrower name')));
ok('messy: bad amount/stage/lender/date are errors', ann.errors.length === 4, ann.errors);
ok('messy: bad email + unknown LOA are warnings', ann.warnings.length === 2, ann.warnings);
ok('messy: "direct" means no broker', ann.newBroker === null && !ann.deal.broker_id);
ok('messy: Figure + consumer rejected', cara.errors.some((e) => e.includes('only does business')), cara.errors);
ok('messy: duplicate of existing deal flagged', dupe.duplicate === true, dupe);

console.log(fails ? `\n${fails} FAILED` : '\nAll import checks passed');
process.exit(fails ? 1 : 0);
