// Guardrail checks for the (future) application reader mapping.
import { extractToDealFields, scrub, type ApplicationExtract } from '../src/lib/applicationReader';

let fails = 0;
const ok = (name: string, cond: boolean, got?: unknown) => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : `  (got ${JSON.stringify(got)})`}`); };

const base: ApplicationExtract = {
  borrower_name: 'Jane Doe', co_borrower_name: null, borrower_email: 'jane@x.com', borrower_phone: '(555) 201-4410',
  business_name: 'Doe Bakery LLC',
  home_address: { street: '12 Maple Ln', city: 'Novi', state: 'mi', zip: '48375' },
  business_address: { street: '900 Main St Suite 4', city: 'Detroit', state: 'MI', zip: '48226' },
  occupancy: 'primary', property_value: 500000, existing_liens: 200000, requested_amount: 100000, credit_score: 742,
  purpose_of_funds: 'Equipment', purpose: 'business',
};

let m = extractToDealFields(base);
ok('uses home street', m.fields.property_address === '12 Maple Ln', m.fields.property_address);
ok('uses home city', m.fields.property_city === 'Novi');
ok('state upper-cased', m.fields.property_state === 'MI');
ok('business address never mapped', !JSON.stringify(m.fields).includes('Main St') && !JSON.stringify(m.fields).includes('Detroit'), m.fields);
ok('credit score -> band', m.fields.fico_band === '740–759', m.fields.fico_band);
ok('phone kept', m.fields.borrower_phone === '(555) 201-4410', m.fields.borrower_phone);

m = extractToDealFields({ ...base, home_address: null });
ok('no home address -> no property fields', m.fields.property_address == null && m.fields.property_city == null);
ok('no home address -> warning', m.warnings.some((w) => w.includes('No home address')));

m = extractToDealFields({ ...base, home_address: { ...base.business_address! } });
ok('home == business -> warning', m.warnings.some((w) => w.includes('matches the business address')));

m = extractToDealFields({ ...base, borrower_name: 'Jane Doe SSN 123-45-6789', purpose_of_funds: 'DOB 04/12/1980 acct 123456789012' });
ok('SSN scrubbed from name', !String(m.fields.borrower_name).includes('6789'), m.fields.borrower_name);
ok('DOB + account scrubbed', !/1980|123456789012/.test(String(m.fields.purpose_of_funds)), m.fields.purpose_of_funds);
ok('scrub keeps zip+4', scrub('48167-1234') === '48167-1234', scrub('48167-1234'));

m = extractToDealFields({ ...base, purpose: null });
ok('unclear purpose -> not set + warning', m.fields.purpose === undefined && m.warnings.some((w) => w.includes('purpose')));

m = extractToDealFields({ ...base, requested_amount: '$150,000' as unknown as number, property_value: -5 });
ok('money strings parsed', m.fields.requested_amount === 150000, m.fields.requested_amount);
ok('bad money dropped', m.fields.property_value === undefined, m.fields.property_value);

console.log(fails ? `\n${fails} FAILED` : '\nAll reader guardrail checks passed');
process.exit(fails ? 1 : 0);
