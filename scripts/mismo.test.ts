import { readFileSync } from 'node:fs';
import { DOMParser } from '@xmldom/xmldom';
import { parseMismo, representativeScore } from '../src/lib/mismo';
import { extractToDealFields } from '../src/lib/applicationReader';

// xmldom logs parse problems to the console; keep test output clean.
class QuietParser {
  parseFromString(s: string, t: string) {
    // Browsers return a <parsererror> document for any well-formedness error; mirror that strictness.
    const fail = (e: unknown) => { throw new Error(String(e)); };
    return new DOMParser({ errorHandler: { warning: () => {}, error: fail, fatalError: fail } }).parseFromString(s, t) as unknown as Document;
  }
}
const parse = (xml: string) => parseMismo(xml, QuietParser as any);

let fails = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { fails++; console.log(`FAIL  ${label}\n      got:  ${JSON.stringify(got)}\n      want: ${JSON.stringify(want)}`); }
};
const yes = (label: string, cond: boolean) => { if (!cond) { fails++; console.log(`FAIL  ${label}`); } };

// ---------------------------------------------------------------- MISMO 3.4
{
  const r = parse(readFileSync('scripts/fixtures/mismo34.xml', 'utf8'));
  yes('3.4 parses', r.ok);
  if (r.ok) {
    const { data } = r; const x = data.extract;
    eq('3.4 version', data.version, 'MISMO 3.4');
    eq('3.4 borrower (primary by classification)', x.borrower_name, 'Dana Whitfield');
    eq('3.4 co-borrower with suffix', x.co_borrower_name, 'Sam Whitfield Jr');
    eq('3.4 email', x.borrower_email, 'dana@whitfieldhvac.com');
    eq('3.4 phone prefers mobile', x.borrower_phone, '2485550199');
    eq('3.4 self-employed business name', x.business_name, 'Whitfield Heating & Air LLC');
    eq('3.4 home = subject property', x.home_address, { street: '482 Maple Ridge Dr', city: 'Northville', state: 'MI', zip: '48167-1234' });
    eq('3.4 occupancy', x.occupancy, 'primary');
    eq('3.4 value', x.property_value, 650000);
    eq('3.4 liens = only mortgage linked to subject', x.existing_liens, 310000);
    eq('3.4 requested = HELOC max balance', x.requested_amount, 150000);
    eq('3.4 credit = primary middle score', x.credit_score, 741);
    eq('3.4 lender loan number', data.loan_number, 'LF-2026-0042');
    eq('3.4 originator company', data.originator_company, 'Summit Capital Partners');
    eq('3.4 originator name', data.originator_name, 'Matthew Morrow');
    eq('3.4 purpose left for offers', x.purpose, null);
    eq('3.4 no warnings on a clean file', x.warnings, []);

    const m = extractToDealFields(x, { purposeSetOnOffers: true });
    eq('3.4 mapped address', [m.fields.property_address, m.fields.property_city, m.fields.property_state, m.fields.property_zip], ['482 Maple Ridge Dr', 'Northville', 'MI', '48167-1234']);
    eq('3.4 mapped FICO band', m.fields.fico_band, '740–759');
    eq('3.4 no purpose warning when set on offers', m.warnings, []);
    const blob = JSON.stringify({ data, m });
    for (const secret of ['123456789', '987-65-4321', '1979-04-12', '9100 Industrial', 'Plymouth']) yes(`3.4 never carries "${secret}"`, !blob.includes(secret));
  }
}

// ---------------------------------------------------------------- MISMO 2.3.1
{
  const r = parse(readFileSync('scripts/fixtures/mismo231.xml', 'utf8'));
  yes('2.3.1 parses', r.ok);
  if (r.ok) {
    const { data } = r; const x = data.extract;
    eq('2.3.1 version', data.version, 'MISMO 2.3.1');
    eq('2.3.1 borrower', x.borrower_name, 'Luis Ortega');
    eq('2.3.1 co-borrower none', x.co_borrower_name, null);
    eq('2.3.1 email', x.borrower_email, 'luis@ortegalandscaping.com');
    eq('2.3.1 phone', x.borrower_phone, '7345550123');
    eq('2.3.1 business', x.business_name, 'Ortega Landscaping Inc');
    eq('2.3.1 home', x.home_address, { street: '2210 Cedar Ln', city: 'Canton', state: 'MI', zip: '48187' });
    eq('2.3.1 value', x.property_value, 420000);
    eq('2.3.1 liens exclude paid-off HELOC', x.existing_liens, 201500);
    eq('2.3.1 requested', x.requested_amount, 90000);
    eq('2.3.1 credit middle', x.credit_score, 695);
    eq('2.3.1 loan number', data.loan_number, 'APX-7781');
    eq('2.3.1 originator', data.originator_company, 'Apex Funding Group');
    yes('2.3.1 payoff warning', (x.warnings ?? []).some((w) => /paid off/.test(w)));
    const m = extractToDealFields(x, { purposeSetOnOffers: true });
    yes('2.3.1 home = business address warning', m.warnings.some((w) => /matches the business address/.test(w)));
    eq('2.3.1 band', m.fields.fico_band, '680–699');
    const blob = JSON.stringify({ data, m });
    for (const secret of ['111-22-3333', '1984-02-03']) yes(`2.3.1 never carries "${secret}"`, !blob.includes(secret));
  }
}

// ---------------------------------------------------------------- fallbacks
{
  const xml = readFileSync('scripts/fixtures/mismo34.xml', 'utf8')
    .replace(/<COLLATERALS>[\s\S]*?<\/COLLATERALS>/, '')            // no subject property
    .replace(/<OwnedPropertySubjectIndicator>true/, '<OwnedPropertySubjectIndicator>false') // nothing marked subject
    .replace(/<RELATIONSHIPS>[\s\S]*?<\/RELATIONSHIPS>/, '');        // no lien links
  const r = parse(xml);
  yes('fallback parses', r.ok);
  if (r.ok) {
    const x = r.data.extract;
    eq('fallback home = current residence', x.home_address?.street, '482 Maple Ridge Dr');
    yes('fallback residence warning', (x.warnings ?? []).some((w) => /current residence/.test(w)));
    eq('fallback liens unknown with 2 properties', x.existing_liens, null);
    yes('fallback liens warning', (x.warnings ?? []).some((w) => /more than one property/.test(w)));
    eq('fallback occupancy unknown', x.occupancy, null);
  }
}
{
  // Only a business address anywhere → no home address mapped
  const xml = `<MESSAGE><DEAL_SETS><DEAL_SET><DEALS><DEAL><PARTIES><PARTY><INDIVIDUAL><NAME><FirstName>A</FirstName><LastName>B</LastName></NAME></INDIVIDUAL>
    <ROLES><ROLE><BORROWER><EMPLOYERS><EMPLOYER><ADDRESS><AddressLineText>1 Shop Rd</AddressLineText><PostalCode>48000</PostalCode></ADDRESS>
    <EMPLOYMENT><EmploymentBorrowerSelfEmployedIndicator>true</EmploymentBorrowerSelfEmployedIndicator></EMPLOYMENT></EMPLOYER></EMPLOYERS></BORROWER>
    <ROLE_DETAIL><PartyRoleType>Borrower</PartyRoleType></ROLE_DETAIL></ROLE></ROLES></PARTY></PARTIES></DEAL></DEALS></DEAL_SET></DEAL_SETS></MESSAGE>`;
  const r = parse(xml);
  yes('business-only parses', r.ok);
  if (r.ok) {
    eq('business address never becomes home', r.data.extract.home_address, null);
    const m = extractToDealFields(r.data.extract, { purposeSetOnOffers: true });
    eq('no property address mapped', m.fields.property_address, undefined);
    yes('asks for home address', m.warnings.some((w) => /No home address/.test(w)));
  }
}

// ---------------------------------------------------------------- bad files
const bad = (label: string, input: string, re: RegExp) => {
  const r = parse(input);
  yes(`${label} rejected`, !r.ok);
  if (!r.ok) yes(`${label} message (${r.error})`, re.test(r.error));
};
bad('empty', '   ', /empty/);
bad('Fannie 3.2', 'EH  000000\n000 1.1 3.20\n00A Y', /3\.2/);
bad('plain text', 'hello there', /isn't an XML/);
bad('broken XML', '<MESSAGE><DEAL_SETS><DEAL', /valid XML|couldn't be read/);
bad('other XML', '<?xml version="1.0"?><rss><channel/></rss>', /isn't a MISMO/);
bad('no borrower', '<MESSAGE><DEAL_SETS><DEAL_SET><DEALS><DEAL><LOANS><LOAN/></LOANS></DEAL></DEALS></DEAL_SET></DEAL_SETS></MESSAGE>', /No borrower/);
{
  // External entities must not be fetched or expanded into the deal
  const r = parse(`<?xml version="1.0"?><!DOCTYPE m [<!ENTITY x SYSTEM "file:///etc/passwd">]><MESSAGE><DEAL_SETS><DEAL_SET><DEALS><DEAL><PARTIES><PARTY><INDIVIDUAL><NAME><FirstName>&x;</FirstName><LastName>Z</LastName></NAME></INDIVIDUAL><ROLES><ROLE><ROLE_DETAIL><PartyRoleType>Borrower</PartyRoleType></ROLE_DETAIL></ROLE></ROLES></PARTY></PARTIES></DEAL></DEALS></DEAL_SET></DEAL_SETS></MESSAGE>`);
  yes('external entity not expanded', !r.ok || !JSON.stringify(r.data).includes('root:'));
}

// ---------------------------------------------------------------- scores
eq('score: 3 → middle', representativeScore([700, 650, 720]), 700);
eq('score: 2 → lower', representativeScore([700, 650]), 650);
eq('score: ignores junk', representativeScore([0, 9999, 701]), 701);
eq('score: none', representativeScore([]), null);

if (fails) { console.log(`${fails} MISMO check(s) failed`); process.exit(1); }
console.log('All MISMO checks passed');
