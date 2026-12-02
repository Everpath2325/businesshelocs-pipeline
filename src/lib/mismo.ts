/**
 * MISMO import — reads a MISMO XML loan file in the browser and turns it into
 * the same `ApplicationExtract` the application reader uses, so every rule in
 * `extractToDealFields()` (home address only, no SSNs/DOBs, etc.) applies.
 *
 * Supported:
 *   - MISMO 3.x (3.3 / 3.4 / ULAD) — root MESSAGE > DEAL_SETS > DEAL_SET > DEALS > DEAL
 *   - MISMO 2.3.x (legacy)         — root LOAN_APPLICATION, values in attributes
 * Not MISMO: Fannie Mae 3.2 (.fnm) flat files — rejected with a clear message.
 *
 * What is deliberately NEVER returned: taxpayer IDs / SSNs, birth dates, bank
 * accounts (never read at all), and the business/employer address (read only
 * to warn when it matches the home address, then dropped).
 *
 * The XML is parsed with the browser's DOMParser, which does not fetch
 * external entities or DTDs.
 */
import type { ApplicationExtract, ExtractedAddress } from './applicationReader';

export const MISMO_ACCEPT_ATTR = '.xml,text/xml,application/xml';
export const MISMO_MAX_BYTES = 25 * 1024 * 1024;

export interface MismoData {
  version: string;              // e.g. "MISMO 3.4", "MISMO 2.3.1"
  extract: ApplicationExtract;
  loan_number: string | null;   // lender loan number from the file, if present
  originator_company: string | null; // loan origination company / broker company named in the file
  originator_name: string | null;    // individual loan originator named in the file
  /** Loan terms some exports include (e.g. Figure): initial draw and note rate (%). */
  deal_extras: { initial_draw: number | null; rate: number | null };
}
export type MismoResult = { ok: true; data: MismoData } | { ok: false; error: string };

// ---------------------------------------------------------------------------
// Tiny DOM helpers (namespace-agnostic: match on local names only)
// ---------------------------------------------------------------------------
type El = Element;
const localOf = (n: Node): string => {
  const e = n as Element;
  return e.localName || (e.nodeName ?? '').split(':').pop() || '';
};
const kids = (e: El | null | undefined): El[] => {
  if (!e) return [];
  const out: El[] = [];
  const cn = e.childNodes;
  for (let i = 0; i < cn.length; i++) if (cn[i].nodeType === 1) out.push(cn[i] as El);
  return out;
};
const kid = (e: El | null | undefined, name: string): El | null => kids(e).find((k) => localOf(k) === name) ?? null;
/** All elements reached by walking a slash path of child names, e.g. "PARTIES/PARTY". */
const all = (e: El | null | undefined, path: string): El[] => {
  let cur: El[] = e ? [e] : [];
  for (const step of path.split('/')) cur = cur.flatMap((c) => kids(c).filter((k) => localOf(k) === step));
  return cur;
};
const one = (e: El | null | undefined, path: string): El | null => all(e, path)[0] ?? null;
/** All descendants with this local name (depth-first, document order). */
const desc = (e: El | null | undefined, name: string): El[] => {
  const out: El[] = [];
  const walk = (n: El) => { for (const k of kids(n)) { if (localOf(k) === name) out.push(k); walk(k); } };
  if (e) walk(e);
  return out;
};
const txt = (e: El | null | undefined): string | null => {
  const t = e?.textContent?.replace(/\s+/g, ' ').trim();
  return t ? t : null;
};
/** Text of a child (or child path). */
const val = (e: El | null | undefined, path: string): string | null => txt(one(e, path));
/** Attribute by local name (ignores prefixes such as xlink:). */
const attr = (e: El | null | undefined, name: string): string | null => {
  if (!e?.attributes) return null;
  for (let i = 0; i < e.attributes.length; i++) {
    const a = e.attributes[i];
    const ln = a.localName || a.name.split(':').pop();
    if (ln === name) { const v = a.value?.trim(); return v ? v : null; }
  }
  return null;
};
const truthy = (v: string | null) => v != null && /^(true|y|yes|1)$/i.test(v);
const num = (v: string | null): number | null => {
  if (v == null) return null;
  const n = Number(v.replace(/[$,\s]/g, ''));
  return isFinite(n) ? n : null;
};
const pos = (v: string | null): number | null => { const n = num(v); return n != null && n > 0 ? n : null; };
const joinName = (...parts: (string | null)[]) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || null;
const KEEP_UPPER = new Set(['LLC', 'LLP', 'LP', 'INC', 'PLLC', 'PC', 'DBA', 'PO', 'NE', 'NW', 'SE', 'SW', 'II', 'III', 'IV', 'USA', 'HVAC']);
/** Some LOS exports are ALL CAPS ("1420 BARRON POINT RD"). Title-case those; leave mixed-case text alone. */
export function tidy(v: string | null | undefined): string | null {
  if (v == null) return null;
  const t = v.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  if (!/[A-Z]/.test(t) || t !== t.toUpperCase()) return t;
  return t.split(' ').map((w) => {
    const bare = w.replace(/[^A-Z0-9]/g, '');
    if (KEEP_UPPER.has(bare)) return w;
    if (/^\d+(ST|ND|RD|TH)$/.test(bare)) return w.toLowerCase();
    return w.toLowerCase().replace(/(^|[-'’(\/])([a-z])/g, (_, p1: string, c: string) => p1 + c.toUpperCase()).replace(/^Mc([a-z])/, (_, c: string) => 'Mc' + c.toUpperCase());
  }).join(' ');
}
const tidyAddr = (a: ExtractedAddress | null): ExtractedAddress | null => a && ({ ...a, street: tidy(a.street), city: tidy(a.city), state: a.state ? a.state.toUpperCase() : null });
const normStreet = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const sameAddr = (a: ExtractedAddress | null, b: ExtractedAddress | null) =>
  !!a?.street && !!b?.street && normStreet(a.street) === normStreet(b.street) && normStreet(a.zip).slice(0, 5) === normStreet(b.zip).slice(0, 5);

/** Middle score of a set (3 → middle, 2 → lower, 1 → itself) — the usual mortgage convention. */
export function representativeScore(scores: number[]): number | null {
  const s = scores.filter((n) => n >= 300 && n <= 900).sort((a, b) => a - b);
  if (!s.length) return null;
  if (s.length === 2) return s[0];
  return s[Math.floor((s.length - 1) / 2)];
}

const occupancyOf = (v: string | null): ApplicationExtract['occupancy'] => {
  if (!v) return null;
  if (/^primary/i.test(v)) return 'primary';
  if (/^second/i.test(v)) return 'second';
  if (/^invest/i.test(v)) return 'investment';
  return null;
};

// ---------------------------------------------------------------------------
// MISMO 3.x
// ---------------------------------------------------------------------------
function address3(a: El | null): ExtractedAddress | null {
  if (!a) return null;
  let street = val(a, 'AddressLineText')
    ?? joinName(val(a, 'AddressNumberText'), val(a, 'StreetPrimaryDirectionText'), val(a, 'StreetName'), val(a, 'StreetSuffixText'), val(a, 'StreetPostDirectionText'));
  const unit = val(a, 'AddressUnitIdentifier');
  if (street && unit && !street.toLowerCase().includes(unit.toLowerCase())) street = `${street} ${val(a, 'AddressUnitDesignatorType') ?? 'Unit'} ${unit}`;
  const extra = val(a, 'AddressAdditionalLineText');
  if (street && extra && !street.toLowerCase().includes(extra.toLowerCase())) street = `${street} ${extra}`;
  const out = { street: street ?? null, city: val(a, 'CityName'), state: val(a, 'StateCode'), zip: val(a, 'PostalCode') };
  return out.street || out.city || out.zip ? out : null;
}

const roleTypes = (party: El) => all(party, 'ROLES/ROLE').map((r) => ({ role: r, type: val(r, 'ROLE_DETAIL/PartyRoleType') }));
const partyName3 = (party: El): string | null => {
  const n = one(party, 'INDIVIDUAL/NAME');
  if (n) return val(n, 'FullName') ?? joinName(val(n, 'FirstName'), val(n, 'LastName'), val(n, 'SuffixName'));
  return val(party, 'LEGAL_ENTITY/LEGAL_ENTITY_DETAIL/FullName');
};

function parse3(root: El, version: string): MismoData {
  const sources: Record<string, string> = {};
  const warnings: string[] = [];
  const deals = desc(root, 'DEAL').filter((d) => kids(d).length > 0);
  if (deals.length > 1) warnings.push(`This file has ${deals.length} loans — only the first was read.`);
  const deal = deals[0];

  // ---- parties
  const parties = all(deal, 'PARTIES/PARTY');
  // A borrower is an individual whose role is "Borrower", or who carries a BORROWER block under
  // another role (Figure exports tag the borrower "Cosigner"). Explicit "Borrower" roles sort first.
  const borrowers = parties
    .filter((p) => !!kid(p, 'INDIVIDUAL'))
    .map((p) => {
      const rs = roleTypes(p);
      const explicit = rs.find((r) => r.type === 'Borrower');
      return { party: p, role: explicit?.role ?? rs.find((r) => !!kid(r.role, 'BORROWER'))?.role ?? null, explicit: !!explicit };
    })
    .filter((b): b is { party: El; role: El; explicit: boolean } => !!b.role)
    .sort((a, b) => Number(b.explicit) - Number(a.explicit));
  const primaryIdx = Math.max(0, borrowers.findIndex((b) => val(b.role, 'BORROWER/BORROWER_DETAIL/BorrowerClassificationType') === 'Primary'));
  const primary = borrowers[primaryIdx] ?? null;
  const co = borrowers.find((_, i) => i !== primaryIdx) ?? null;
  if (borrowers.length > 2) warnings.push(`${borrowers.length} borrowers on file — only the first two were read.`);

  const borrower_name = tidy(primary ? partyName3(primary.party) : null);
  if (borrower_name) sources.borrower_name = 'Borrower party name';
  const co_borrower_name = tidy(co ? partyName3(co.party) : null);

  // People on title who aren't borrowers (e.g. a spouse or relative) — shown, not mapped.
  const borrowerParties = new Set(borrowers.map((b) => b.party));
  const onTitle = parties
    .filter((p) => !!kid(p, 'INDIVIDUAL') && !borrowerParties.has(p) && roleTypes(p).some((r) => r.type === 'TitleHolder'))
    .map((p) => tidy(partyName3(p))).filter((n): n is string => !!n);
  if (onTitle.length) warnings.push(`Also on title (not a borrower): ${onTitle.join(', ')}.`);

  const contacts = primary ? all(primary.party, 'INDIVIDUAL/CONTACT_POINTS/CONTACT_POINT') : [];
  const borrower_email = contacts.map((c) => val(c, 'CONTACT_POINT_EMAIL/ContactPointEmailValue')).find(Boolean) ?? null;
  const phones = contacts
    .map((c) => ({ v: val(c, 'CONTACT_POINT_TELEPHONE/ContactPointTelephoneValue'), role: val(c, 'CONTACT_POINT_DETAIL/ContactPointRoleType') }))
    .filter((p) => p.v);
  const borrower_phone = (phones.find((p) => p.role === 'Mobile') ?? phones[0])?.v ?? null;

  // Current residence (used as a fallback and as a cross-check)
  const residences = primary ? all(primary.role, 'BORROWER/RESIDENCES/RESIDENCE') : [];
  const currentRes = residences.find((r) => val(r, 'RESIDENCE_DETAIL/BorrowerResidencyType') === 'Current') ?? null;
  const residenceAddr = tidyAddr(address3(one(currentRes, 'ADDRESS'))
    ?? address3(all(primary?.party, 'ADDRESSES/ADDRESS').find((a) => val(a, 'AddressType') === 'Current' && !!val(a, 'AddressLineText')) ?? null));

  // Self-employed business (name only goes on the deal; its address is only used to warn)
  const employers = primary ? all(primary.role, 'BORROWER/EMPLOYERS/EMPLOYER') : [];
  const selfEmp = employers.filter((e) => truthy(val(e, 'EMPLOYMENT/EmploymentBorrowerSelfEmployedIndicator')) && val(e, 'EMPLOYMENT/EmploymentStatusType') !== 'Previous');
  const entityParties = parties.filter((p) => !!kid(p, 'LEGAL_ENTITY') && roleTypes(p).some((r) => r.type === 'Borrower' || r.type === 'TitleHolder' || !!kid(r.role, 'BORROWER')));
  const business_name = tidy(selfEmp.map((e) => val(e, 'LEGAL_ENTITY/LEGAL_ENTITY_DETAIL/FullName')).find(Boolean)
    ?? entityParties.map((p) => val(p, 'LEGAL_ENTITY/LEGAL_ENTITY_DETAIL/FullName')).find(Boolean) ?? null);
  if (business_name) sources.business_name = selfEmp.length ? 'Self-employed business' : 'Company on the loan / title';
  // Business addresses are read ONLY to warn if one matches the home address; never returned.
  const business_address = selfEmp.map((e) => address3(one(e, 'ADDRESS'))).find(Boolean)
    ?? entityParties.flatMap((p) => all(p, 'ADDRESSES/ADDRESS')).map(address3).find((a) => !!a?.street) ?? null;

  // Credit: middle score of the primary borrower, else of everything on file
  let scores = primary ? desc(primary.party, 'CreditScoreValue').map((e) => num(txt(e))).filter((n): n is number => n != null) : [];
  if (!scores.length) {
    scores = desc(deal, 'CreditScoreValue').map((e) => num(txt(e))).filter((n): n is number => n != null);
    if (scores.length) sources.credit_score = 'Credit scores on file (not tied to a borrower)';
  } else sources.credit_score = 'Primary borrower credit scores (middle)';
  if (!scores.length) {
    scores = desc(deal, 'LoanLevelCreditScoreValue').map((e) => num(txt(e))).filter((n): n is number => n != null);
    if (scores.length) sources.credit_score = 'Loan-level credit score';
  }
  const credit_score = representativeScore(scores);

  // ---- subject property (the HELOC collateral = the home)
  const subject = one(deal, 'COLLATERALS/COLLATERAL/SUBJECT_PROPERTY');
  let home_address = tidyAddr(address3(one(subject, 'ADDRESS')));
  if (home_address?.street) sources.home_address = 'Subject property';
  // Occupancy: the usage field if present; else the subject address label (Figure: "Investment property");
  // else the borrower's intent to occupy; else primary if the subject is where the borrower lives.
  let occupancy = occupancyOf(val(subject, 'PROPERTY_DETAIL/PropertyUsageType'));
  if (!occupancy) {
    const label = `${val(subject, 'ADDRESS/AddressTypeOtherDescription') ?? ''} ${val(subject, 'ADDRESS/AddressType') ?? ''}`;
    if (/invest|rental/i.test(label)) occupancy = 'investment';
    else if (/second|vacation/i.test(label)) occupancy = 'second';
    else if (/primary\s*res|owner/i.test(label)) occupancy = 'primary';
    if (occupancy) sources.occupancy = 'Subject property address label';
  }
  if (!occupancy && primary && val(primary.role, 'BORROWER/DECLARATION/DECLARATION_DETAIL/IntentToOccupyType') === 'Yes') { occupancy = 'primary'; sources.occupancy = 'Borrower intends to occupy'; }
  if (!occupancy && residenceAddr && sameAddr(home_address, residenceAddr)) { occupancy = 'primary'; sources.occupancy = 'Subject property is the borrower\'s current address'; }

  // Owned properties (ULAD "real estate owned")
  const owned = desc(deal, 'OWNED_PROPERTY').map((op) => ({
    el: op,
    label: attr(op.parentNode as El, 'label') ?? attr(op, 'label'),
    subject: truthy(val(op, 'OWNED_PROPERTY_DETAIL/OwnedPropertySubjectIndicator')),
    addr: address3(one(op, 'PROPERTY/ADDRESS')),
    lienUpb: num(val(op, 'OWNED_PROPERTY_DETAIL/OwnedPropertyLienUPBAmount')),
    value: pos(val(op, 'PROPERTY/PROPERTY_DETAIL/PropertyEstimatedValueAmount')),
  }));
  const subjectOwned = owned.find((o) => o.subject) ?? (home_address ? owned.find((o) => sameAddr(o.addr, home_address)) : undefined) ?? null;

  if (!home_address?.street) {
    if (subjectOwned?.addr?.street) { home_address = tidyAddr(subjectOwned.addr); sources.home_address = 'Owned property marked as subject'; }
    else if (residenceAddr?.street) { home_address = residenceAddr; sources.home_address = 'Borrower current residence'; warnings.push('No subject property address in the file — used the borrower\'s current residence. Confirm it\'s the HELOC property.'); }
  } else if (occupancy === 'primary' && residenceAddr?.street && !sameAddr(home_address, residenceAddr)) {
    warnings.push('Subject property is marked as a primary residence but doesn\'t match the borrower\'s current address — confirm the property address.');
  } else if (occupancy && occupancy !== 'primary' && residenceAddr?.street && !sameAddr(home_address, residenceAddr)) {
    const where = [residenceAddr.street, [residenceAddr.city, residenceAddr.state].filter(Boolean).join(', ')].filter(Boolean).join(', ');
    warnings.push(`This HELOC is on ${occupancy === 'investment' ? 'an investment property' : 'a second home'}. The borrower lives at ${where}.`);
  }

  // Value
  let property_value = pos(val(subject, 'PROPERTY_VALUATIONS/PROPERTY_VALUATION/PROPERTY_VALUATION_DETAIL/PropertyValuationAmount'));
  if (property_value) sources.property_value = 'Property valuation';
  if (!property_value) { property_value = pos(val(subject, 'PROPERTY_DETAIL/PropertyEstimatedValueAmount')); if (property_value) sources.property_value = 'Estimated value (subject property)'; }
  if (!property_value && subjectOwned?.value) { property_value = subjectOwned.value; sources.property_value = 'Estimated value (owned property)'; }

  // Existing liens
  const liabilities = desc(deal, 'LIABILITY').map((l) => ({
    label: attr(l, 'label'),
    type: val(l, 'LIABILITY_DETAIL/LiabilityType'),
    upb: num(val(l, 'LIABILITY_DETAIL/LiabilityUnpaidBalanceAmount')),
    payoff: truthy(val(l, 'LIABILITY_DETAIL/LiabilityPayoffStatusIndicator')),
  })).filter((l) => l.type === 'MortgageLoan' || l.type === 'HELOC');
  const loansForLien = all(deal, 'LOANS/LOAN');
  const subjectLoanForLien = loansForLien.find((l) => attr(l, 'LoanRoleType') === 'SubjectLoan') ?? loansForLien[0] ?? null;
  const lienPriority = val(subjectLoanForLien, 'TERMS_OF_LOAN/LienPriorityType');
  let existing_liens: number | null = null;
  if (lienPriority === 'FirstLien') {
    existing_liens = 0; sources.existing_liens = 'This HELOC is in first lien position';
  } else if (subjectOwned?.lienUpb != null) {
    existing_liens = subjectOwned.lienUpb; sources.existing_liens = 'Lien balance on the subject property';
  } else if (subjectOwned?.label) {
    const rels = desc(deal, 'RELATIONSHIP').map((r) => ({ from: attr(r, 'from'), to: attr(r, 'to') }));
    const linked = liabilities.filter((l) => l.label && rels.some((r) => (r.from === l.label && r.to === subjectOwned.label) || (r.to === l.label && r.from === subjectOwned.label)));
    if (linked.length) {
      existing_liens = linked.filter((l) => !l.payoff).reduce((s, l) => s + (l.upb ?? 0), 0);
      sources.existing_liens = 'Mortgages linked to the subject property';
      if (linked.some((l) => l.payoff)) warnings.push('A mortgage on this property is marked to be paid off — it was left out of existing liens.');
    }
  }
  if (existing_liens == null && liabilities.length) {
    if (owned.length <= 1) {
      existing_liens = liabilities.filter((l) => !l.payoff).reduce((s, l) => s + (l.upb ?? 0), 0);
      sources.existing_liens = 'All mortgage balances on file';
      warnings.push('Existing liens were totaled from every mortgage on the file — confirm they\'re all on this property.');
    } else {
      warnings.push('Borrower owns more than one property and the file doesn\'t say which mortgages are on this one — enter existing liens manually.');
    }
  }
  if (existing_liens == null && !warnings.some((w) => /existing liens/i.test(w))) warnings.push('The file doesn\'t show existing mortgage balances on this property — enter existing liens manually.');

  // ---- loan
  const loans = all(deal, 'LOANS/LOAN');
  const loan = loans.find((l) => attr(l, 'LoanRoleType') === 'SubjectLoan') ?? loans[0] ?? null;
  let requested_amount = pos(val(loan, 'HELOC/HELOC_RULE/HELOCMaximumBalanceAmount')) ?? pos(txt(desc(loan, 'HELOCMaximumBalanceAmount')[0]));
  if (requested_amount) sources.requested_amount = 'HELOC maximum balance';
  if (!requested_amount) { requested_amount = pos(val(loan, 'TERMS_OF_LOAN/BaseLoanAmount')) ?? pos(val(loan, 'TERMS_OF_LOAN/NoteAmount')); if (requested_amount) sources.requested_amount = 'Loan amount'; }
  const ids = all(loan, 'LOAN_IDENTIFIERS/LOAN_IDENTIFIER');
  const lenderLoan = ids.find((i) => val(i, 'LoanIdentifierType') === 'LenderLoan');
  const initial_draw = pos(val(loan, 'DRAW/DRAW_ACTIVITIES/DRAW_ACTIVITY/LoanDrawAmount'));
  const rateRaw = num(val(loan, 'TERMS_OF_LOAN/NoteRatePercent')) ?? num(val(loan, 'LOAN_DETAIL/CurrentInterestRatePercent'));
  const rate = rateRaw != null && rateRaw > 0 && rateRaw < 30 ? Math.round(rateRaw * 1000) / 1000 : null;

  // ---- origination company (used only to suggest a matching broker)
  // A company tagged as the lender itself (LoanOriginatorType "Lender", e.g. your own company on a
  // Figure export) is not a referring broker, so it's never suggested as one.
  const orgParty = parties.find((p) => roleTypes(p).some((r) => (r.type === 'LoanOriginationCompany' || r.type === 'MortgageBroker')
    && !/^(Lender|Correspondent)$/.test(val(r.role, 'LOAN_ORIGINATOR/LoanOriginatorType') ?? '')));
  const lo = parties.find((p) => roleTypes(p).some((r) => r.type === 'LoanOriginator'));

  if (sameAddr(home_address, business_address)) warnings.push('Home address matches the business address on the application — confirm it is the borrower\'s residence.');

  return {
    version,
    loan_number: val(lenderLoan, 'LoanIdentifier'),
    originator_company: tidy(orgParty ? partyName3(orgParty) : null),
    originator_name: tidy(lo ? partyName3(lo) : null),
    deal_extras: { initial_draw, rate },
    extract: {
      borrower_name, co_borrower_name, borrower_email, borrower_phone, business_name,
      home_address, business_address: null, occupancy, property_value, existing_liens, requested_amount, credit_score,
      purpose_of_funds: null, purpose: null, sources, warnings,
    },
  };
}

// ---------------------------------------------------------------------------
// MISMO 2.3.x (values live in attributes)
// ---------------------------------------------------------------------------
function address2(e: El | null): ExtractedAddress | null {
  if (!e) return null;
  const out = { street: attr(e, '_StreetAddress'), city: attr(e, '_City'), state: attr(e, '_State'), zip: attr(e, '_PostalCode') };
  if (out.street && attr(e, '_StreetAddress2')) out.street = `${out.street} ${attr(e, '_StreetAddress2')}`;
  return out.street || out.city || out.zip ? out : null;
}

function parse2(root: El, version: string): MismoData {
  const sources: Record<string, string> = {};
  const warnings: string[] = [];
  const app = localOf(root) === 'LOAN_APPLICATION' ? root : desc(root, 'LOAN_APPLICATION')[0];

  const borrowers = kids(app).filter((k) => localOf(k) === '_BORROWER');
  const primary = borrowers.find((b) => attr(b, '_PrintPositionType') === 'Borrower') ?? borrowers[0] ?? null;
  const co = borrowers.find((b) => b !== primary) ?? null;
  if (borrowers.length > 2) warnings.push(`${borrowers.length} borrowers on file — only the first two were read.`);
  const name2 = (b: El | null) => b ? joinName(attr(b, '_FirstName'), attr(b, '_LastName'), attr(b, '_NameSuffix')) : null;

  const borrower_name = name2(primary);
  if (borrower_name) sources.borrower_name = 'Borrower';
  const contacts = primary ? kids(primary).filter((k) => localOf(k) === 'CONTACT_POINT') : [];
  const borrower_email = attr(contacts.find((c) => /email/i.test(attr(c, '_Type') ?? '')), '_Value');
  const borrower_phone = attr(primary, '_HomeTelephoneNumber')
    ?? attr(contacts.find((c) => /phone/i.test(attr(c, '_Type') ?? '')), '_Value');

  const residenceAddr = address2((primary ? kids(primary) : []).find((k) => localOf(k) === '_RESIDENCE' && attr(k, 'BorrowerResidencyType') === 'Current') ?? null);
  const selfEmp = (primary ? kids(primary) : []).filter((k) => localOf(k) === 'EMPLOYER' && truthy(attr(k, 'EmploymentBorrowerSelfEmployedIndicator')) && attr(k, 'EmploymentCurrentIndicator') !== 'N');
  const business_name = selfEmp.map((e) => attr(e, '_Name')).find(Boolean) ?? null;
  const business_address = selfEmp.map((e) => address2(e)).find(Boolean) ?? null;

  let scores = desc(primary ?? undefined, 'CREDIT_SCORE').map((c) => num(attr(c, '_Value'))).filter((n): n is number => n != null);
  if (!scores.length) scores = desc(app, 'CREDIT_SCORE').filter((c) => !attr(c, 'BorrowerID') || attr(c, 'BorrowerID') === attr(primary, 'BorrowerID')).map((c) => num(attr(c, '_Value'))).filter((n): n is number => n != null);
  const credit_score = representativeScore(scores);
  if (credit_score) sources.credit_score = 'Borrower credit scores (middle)';

  const property = kid(app, 'PROPERTY');
  let home_address = address2(property);
  if (home_address?.street) sources.home_address = 'Subject property';
  const occupancy = occupancyOf(attr(kid(app, 'LOAN_PURPOSE'), 'PropertyUsageType'));

  const reos = desc(app, 'REO_PROPERTY').map((r) => ({ el: r, id: attr(r, 'REO_ID'), subject: truthy(attr(r, '_SubjectIndicator')), addr: address2(r), lienUpb: num(attr(r, '_LienUPBAmount')), value: pos(attr(r, '_MarketValueAmount')) }));
  const subjectReo = reos.find((r) => r.subject) ?? (home_address ? reos.find((r) => sameAddr(r.addr, home_address)) : undefined) ?? null;
  if (!home_address?.street) {
    if (subjectReo?.addr?.street) { home_address = subjectReo.addr; sources.home_address = 'Real estate owned marked as subject'; }
    else if (residenceAddr?.street) { home_address = residenceAddr; sources.home_address = 'Borrower current residence'; warnings.push('No subject property address in the file — used the borrower\'s current residence. Confirm it\'s the HELOC property.'); }
  } else if (occupancy === 'primary' && residenceAddr?.street && !sameAddr(home_address, residenceAddr)) {
    warnings.push('Subject property is marked as a primary residence but doesn\'t match the borrower\'s current address — confirm the property address.');
  }

  const tx = kid(app, 'TRANSMITTAL_DATA');
  let property_value = pos(attr(tx, 'PropertyAppraisedValueAmount')) ?? pos(attr(tx, 'PropertyEstimatedValueAmount'));
  if (property_value) sources.property_value = 'Transmittal data';
  if (!property_value && subjectReo?.value) { property_value = subjectReo.value; sources.property_value = 'Real estate owned market value'; }

  const liabilities = desc(app, 'LIABILITY').map((l) => ({ type: attr(l, '_Type'), upb: num(attr(l, '_UnpaidBalanceAmount')), reo: attr(l, 'REO_ID'), payoff: truthy(attr(l, '_PayoffStatusIndicator')) }))
    .filter((l) => l.type === 'MortgageLoan' || l.type === 'HELOC');
  let existing_liens: number | null = null;
  if (subjectReo?.lienUpb != null) { existing_liens = subjectReo.lienUpb; sources.existing_liens = 'Lien balance on the subject property'; }
  else if (subjectReo?.id && liabilities.some((l) => l.reo === subjectReo.id)) {
    const linked = liabilities.filter((l) => l.reo === subjectReo.id);
    existing_liens = linked.filter((l) => !l.payoff).reduce((s, l) => s + (l.upb ?? 0), 0);
    sources.existing_liens = 'Mortgages linked to the subject property';
    if (linked.some((l) => l.payoff)) warnings.push('A mortgage on this property is marked to be paid off — it was left out of existing liens.');
  } else if (liabilities.length) {
    if (reos.length <= 1) {
      existing_liens = liabilities.filter((l) => !l.payoff).reduce((s, l) => s + (l.upb ?? 0), 0);
      sources.existing_liens = 'All mortgage balances on file';
      warnings.push('Existing liens were totaled from every mortgage on the file — confirm they\'re all on this property.');
    } else warnings.push('Borrower owns more than one property and the file doesn\'t say which mortgages are on this one — enter existing liens manually.');
  } else if (subjectReo) { existing_liens = 0; sources.existing_liens = 'No mortgages on file'; }

  const terms = kid(app, 'MORTGAGE_TERMS');
  const requested_amount = pos(attr(terms, 'BaseLoanAmount')) ?? pos(attr(terms, 'BorrowerRequestedLoanAmount'));
  if (requested_amount) sources.requested_amount = 'Loan amount';

  if (sameAddr(home_address, business_address)) warnings.push('Home address matches the business address on the application — confirm it is the borrower\'s residence.');

  return {
    version,
    loan_number: attr(terms, 'LenderCaseIdentifier'),
    originator_company: attr(kid(app, 'INTERVIEWER_INFORMATION'), 'InterviewersEmployerName'),
    originator_name: attr(kid(app, 'INTERVIEWER_INFORMATION'), 'InterviewersName'),
    deal_extras: { initial_draw: null, rate: (() => { const r = num(attr(terms, 'RequestedInterestRatePercent')); return r != null && r > 0 && r < 30 ? r : null; })() },
    extract: {
      borrower_name, co_borrower_name: name2(co), borrower_email, borrower_phone, business_name,
      home_address, business_address: null, occupancy, property_value, existing_liens, requested_amount, credit_score,
      purpose_of_funds: null, purpose: null, sources, warnings,
    },
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
type ParserCtor = new () => { parseFromString(s: string, type: string): Document };

export function parseMismo(xml: string, Parser?: ParserCtor): MismoResult {
  const text = xml.replace(/^﻿/, '').trim();
  if (!text) return { ok: false, error: 'The file is empty.' };
  if (!text.startsWith('<')) {
    if (/^EH |^00A |^000 /m.test(text)) return { ok: false, error: 'This looks like a Fannie Mae 3.2 (.fnm) file, not MISMO XML. Export the loan as MISMO 3.4 XML instead.' };
    return { ok: false, error: 'This isn\'t an XML file. Export the loan from your LOS as MISMO 3.4 XML.' };
  }
  const P: ParserCtor | undefined = Parser ?? (typeof DOMParser !== 'undefined' ? DOMParser : undefined);
  if (!P) return { ok: false, error: 'XML reading isn\'t available here.' };
  let doc: Document;
  try { doc = new P().parseFromString(text, 'application/xml'); } catch { return { ok: false, error: 'The file couldn\'t be read as XML.' }; }
  const root = doc?.documentElement;
  if (!root || localOf(root) === 'parsererror' || doc.getElementsByTagName('parsererror').length) return { ok: false, error: 'The file isn\'t valid XML — it may be damaged or incomplete.' };

  try {
    const isV3 = desc(root, 'DEAL').some((d) => kids(d).length > 0) && (localOf(root) === 'MESSAGE' || desc(root, 'DEAL_SETS').length > 0);
    const isV2 = localOf(root) === 'LOAN_APPLICATION' || desc(root, 'LOAN_APPLICATION').length > 0;
    let data: MismoData;
    if (isV3) {
      const ref = attr(root, 'MISMOReferenceModelIdentifier') ?? attr(root, 'MISMOVersionID') ?? '';
      const m = ref.match(/^(\d+\.\d+)/);
      data = parse3(root, `MISMO ${m ? m[1] : '3.x'}`);
    } else if (isV2) {
      const app = localOf(root) === 'LOAN_APPLICATION' ? root : desc(root, 'LOAN_APPLICATION')[0];
      data = parse2(root, `MISMO ${attr(app, 'MISMOVersionID') ?? '2.x'}`);
    } else {
      return { ok: false, error: 'This XML file isn\'t a MISMO loan file.' };
    }
    if (!data.extract.borrower_name) return { ok: false, error: 'No borrower name was found in this MISMO file.' };
    return { ok: true, data };
  } catch (e: any) {
    return { ok: false, error: `The MISMO file couldn't be read (${e?.message ?? 'unexpected format'}).` };
  }
}
