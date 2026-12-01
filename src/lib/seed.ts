// Sample data for demo mode only. Never loaded when Supabase is configured.
import type { Activity, AppSettings, Broker, Deal, DealFile, Lender, Offer, Payment, Profile, TableName } from './types';

const iso = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();
const day = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const DEMO_ADMIN_ID = 'u-admin';

export function buildSeed(): Record<TableName, any[]> {
  const profiles: Profile[] = [
    { id: DEMO_ADMIN_ID, email: 'mmorrow@example.com', full_name: 'Matthew Morrow', role: 'admin', loa_split_pct: 0, active: true, broker_id: null },
    { id: 'u-loa1', email: 'jordan@example.com', full_name: 'Jordan Ellis (sample)', role: 'loa', loa_split_pct: 0, active: true, broker_id: null },
    { id: 'u-loa2', email: 'priya@example.com', full_name: 'Priya Shah (sample)', role: 'loa', loa_split_pct: 0, active: true, broker_id: null },
    { id: 'u-broker1', email: 'dana@example.com', full_name: 'Dana Cole (sample)', role: 'broker', loa_split_pct: 0, active: true, broker_id: 'b1' },
  ];

  const lenders: Lender[] = [
    { id: 'l-figure', name: 'Figure', default_bps: 400, business_bps: null, broker_eligible: true, broker_split_pct: 50, manual_comp: false, allowed_purpose: 'business', active: true, sort_order: 1 },
    { id: 'l-lit', name: 'Lit Financial', default_bps: 125, business_bps: null, broker_eligible: false, broker_split_pct: 0, manual_comp: false, allowed_purpose: 'consumer', active: true, sort_order: 2 },
    { id: 'l-aven', name: 'Aven', default_bps: 125, business_bps: null, broker_eligible: false, broker_split_pct: 0, manual_comp: false, allowed_purpose: 'any', active: true, sort_order: 3 },
    { id: 'l-nifty', name: 'NiftyDoor', default_bps: 125, business_bps: null, broker_eligible: false, broker_split_pct: 0, manual_comp: false, allowed_purpose: 'any', active: true, sort_order: 4 },
    { id: 'l-oneoff', name: 'One-off (DSCR / Refi / Other)', default_bps: 0, business_bps: null, broker_eligible: false, broker_split_pct: 0, manual_comp: true, allowed_purpose: 'any', active: true, sort_order: 5 },
  ];

  const brokers: Broker[] = [
    { id: 'b1', company: 'Summit Ridge Funding (sample)', contact_name: 'Dana Cole', email: 'dana@example.com', phone: '(555) 201-4410', agreement_on_file: true, w9_on_file: true, notes: 'Sends mostly restaurant & trades owners.', active: true },
    { id: 'b2', company: 'Velocity Advance Group (sample)', contact_name: 'Marcus Hill', email: 'marcus@example.com', phone: '(555) 309-1182', agreement_on_file: true, w9_on_file: false, notes: 'Need W-9 before first payout.', active: true },
    { id: 'b3', company: 'Ironwood Business Capital (sample)', contact_name: 'Sofia Reyes', email: 'sofia@example.com', phone: '(555) 778-0045', agreement_on_file: true, w9_on_file: true, notes: null, active: true },
    { id: 'b4', company: 'Lakeshore MCA Partners (sample)', contact_name: 'Tom Brandt', email: 'tom@example.com', phone: '(555) 640-2290', agreement_on_file: false, w9_on_file: false, notes: 'New relationship — agreement out for signature.', active: true },
  ];

  type Seed = Partial<Deal> & { borrower_name: string };
  const base = (s: Seed, i: number): Deal => ({
    id: `d${i + 1}`,
    created_at: iso(30 - i),
    updated_at: iso(1),
    created_by: DEMO_ADMIN_ID,
    borrower_email: null, borrower_phone: null, business_name: null,
    property_address: null, property_city: null, property_state: 'MI', property_zip: null,
    occupancy: 'primary', purpose: 'business',
    property_value: null, existing_liens: null, fico_band: null,
    requested_amount: null, approved_amount: null, initial_draw: null, rate: null,
    lender_id: 'l-figure', loan_type: 'HELOC', lender_loan_number: null,
    broker_id: null, loa_id: 'u-loa1', stage: 'received',
    next_action: null, next_action_due: null, expected_close: null, funded_date: null,
    comp_bps_override: null, manual_gross_comp: null,
    locked_bps: null, locked_broker_pct: null, locked_loa_pct: null,
    docs: {}, notes: null, last_activity_at: iso(1),
    source: 'internal', submitted_by: null, co_borrower_name: null, purpose_of_funds: null, broker_notes: null,
    selected_offer_id: null, application_extract: null,
    ...s,
  });

  const seeds: Seed[] = [
    { borrower_name: 'Kevin Albright', business_name: 'Albright HVAC LLC', broker_id: 'b1', property_address: '4120 Maple Ridge Dr', property_city: 'Novi', property_value: 520000, existing_liens: 210000, fico_band: '740–759', requested_amount: 125000, stage: 'received', last_activity_at: iso(0), next_action: 'Intro call + soft pull consent', next_action_due: day(0), borrower_phone: '(555) 410-2231' },
    { borrower_name: 'Renee Okafor', business_name: 'Okafor Catering Co', broker_id: 'b2', property_city: 'Canton', property_value: 410000, existing_liens: 150000, fico_band: '700–719', requested_amount: 90000, stage: 'received', last_activity_at: iso(2), loa_id: 'u-loa2', next_action: 'Collect mortgage statement', next_action_due: day(1) },
    { borrower_name: 'Luis Ortega', business_name: 'Ortega Landscaping', broker_id: 'b3', property_city: 'Livonia', property_value: 365000, existing_liens: 120000, fico_band: '720–739', requested_amount: 80000, stage: 'prequal', last_activity_at: iso(1), next_action: 'Send Figure app link', next_action_due: day(1) },
    { borrower_name: 'Hannah Pruitt', business_name: 'Pruitt Dental Studio PLLC', broker_id: 'b1', property_city: 'Northville', property_value: 880000, existing_liens: 300000, fico_band: '780+', requested_amount: 250000, stage: 'prequal', last_activity_at: iso(8), loa_id: 'u-loa2', next_action: 'Follow up — borrower went quiet', next_action_due: day(-3) },
    { borrower_name: 'Darnell Fisher', business_name: 'Fisher Auto Body', broker_id: 'b4', property_city: 'Westland', property_value: 300000, existing_liens: 95000, fico_band: '680–699', requested_amount: 60000, stage: 'app_submitted', last_activity_at: iso(1), lender_loan_number: 'FG-55120', next_action: 'Confirm Plaid connected', next_action_due: day(2) },
    { borrower_name: 'Meredith Chang', purpose: 'consumer', broker_id: null, lender_id: 'l-aven', property_city: 'Plymouth', property_value: 615000, existing_liens: 280000, fico_band: '760–779', requested_amount: 100000, stage: 'app_submitted', last_activity_at: iso(3), loa_id: 'u-loa2', notes: 'Direct referral from past client — kitchen remodel.' },
    { borrower_name: 'Grant Whitaker', business_name: 'Whitaker Roofing Inc', broker_id: 'b2', property_city: 'Brighton', property_value: 540000, existing_liens: 260000, fico_band: '720–739', requested_amount: 140000, approved_amount: 135000, stage: 'processing', last_activity_at: iso(6), lender_loan_number: 'FG-55098', next_action: 'Upload EIN letter', next_action_due: day(-1), docs: { 'Borrower ID': true, 'Mortgage statement': true } },
    { borrower_name: 'Tasha Greene', business_name: 'Greene Fitness LLC', broker_id: 'b3', property_city: 'Farmington Hills', property_value: 450000, existing_liens: 180000, fico_band: '700–719', requested_amount: 110000, approved_amount: 110000, stage: 'underwriting', last_activity_at: iso(2), lender_loan_number: 'FG-55011', docs: { 'Borrower ID': true, 'Mortgage statement': true, 'Homeowners insurance': true, 'Income verification (Plaid / bank statements)': true } },
    { borrower_name: 'Owen Bassett', purpose: 'consumer', lender_id: 'l-nifty', property_city: 'South Lyon', property_value: 390000, existing_liens: 160000, fico_band: '740–759', requested_amount: 75000, approved_amount: 75000, stage: 'valuation_title', last_activity_at: iso(1), loa_id: 'u-loa2', expected_close: day(9) },
    { borrower_name: 'Priscilla Nunez', business_name: 'Nunez Cleaning Services', broker_id: 'b1', property_city: 'Wixom', property_value: 495000, existing_liens: 190000, fico_band: '760–779', requested_amount: 160000, approved_amount: 150000, initial_draw: 150000, rate: 8.75, stage: 'clear_to_close', last_activity_at: iso(0), lender_loan_number: 'FG-54970', expected_close: day(4), next_action: 'Schedule notary', next_action_due: day(1) },
    { borrower_name: 'Bryce Holloway', business_name: 'Holloway Electric', broker_id: 'b3', property_city: 'Milford', property_value: 620000, existing_liens: 240000, fico_band: '780+', requested_amount: 200000, approved_amount: 200000, initial_draw: 120000, rate: 8.25, stage: 'closing_scheduled', last_activity_at: iso(1), lender_loan_number: 'FG-54902', expected_close: day(2) },
    // Fresh broker-portal submissions (unassigned)
    { borrower_name: 'Marcus Delgado', business_name: 'Delgado Tile & Stone', broker_id: 'b1', source: 'broker_portal', purpose: null, submitted_by: 'u-broker1', loa_id: null, lender_id: null, property_address: '2290 Willow Bend Ct', property_city: 'Northville', property_zip: '48167', property_value: 610000, existing_liens: 240000, requested_amount: 175000, purpose_of_funds: 'Equipment and second truck', stage: 'received', last_activity_at: iso(0), broker_notes: 'Borrower is in a hurry — has a quote expiring Friday.', created_at: iso(0) },
    { borrower_name: 'Janelle Watts', broker_id: 'b3', source: 'broker_portal', purpose: null, loa_id: null, lender_id: null, stage: 'received', last_activity_at: iso(0), broker_notes: 'Application attached. Owns a daycare.', created_at: iso(0) },
    // Funded / closed
    { borrower_name: 'Angela Moretti', created_at: iso(55), business_name: 'Moretti Bakery LLC', broker_id: 'b1', property_city: 'Northville', property_value: 575000, existing_liens: 220000, fico_band: '740–759', requested_amount: 150000, approved_amount: 150000, initial_draw: 150000, rate: 8.5, stage: 'closed', funded_date: day(-24), last_activity_at: iso(10), lender_loan_number: 'FG-54511', locked_bps: 400, locked_broker_pct: 50, locked_loa_pct: 0 },
    { borrower_name: 'Victor Lindqvist', created_at: iso(40), business_name: 'Lindqvist Freight LLC', broker_id: 'b2', property_city: 'Ann Arbor', property_value: 430000, existing_liens: 170000, fico_band: '720–739', requested_amount: 100000, approved_amount: 90000, initial_draw: 90000, rate: 9.1, stage: 'comp_received', funded_date: day(-12), last_activity_at: iso(4), lender_loan_number: 'FG-54733', locked_bps: 400, locked_broker_pct: 50, locked_loa_pct: 0, next_action: 'Pay broker split (W-9 needed)', next_action_due: day(2) },
    { borrower_name: 'Celeste Park', created_at: iso(30), purpose: 'consumer', lender_id: 'l-aven', property_city: 'Canton', property_value: 505000, existing_liens: 230000, fico_band: '760–779', requested_amount: 120000, approved_amount: 120000, stage: 'funded', funded_date: day(-6), last_activity_at: iso(5), loa_id: 'u-loa2', locked_bps: 125, locked_broker_pct: 0, locked_loa_pct: 0 },
    { borrower_name: 'Ray Donovan Jr', created_at: iso(25), purpose: 'consumer', lender_id: 'l-lit', broker_id: 'b4', property_city: 'Livonia', property_value: 700000, existing_liens: 310000, fico_band: '740–759', requested_amount: 200000, approved_amount: 200000, stage: 'funded', funded_date: day(-3), last_activity_at: iso(3), lender_loan_number: 'LIT-20811', locked_bps: 125, locked_broker_pct: 0, locked_loa_pct: 0, notes: 'Came in through Lakeshore but borrower confirmed consumer purpose (debt consolidation) — no referral comp.' },
    { borrower_name: 'Imani Brooks', created_at: iso(75), business_name: 'Brooks Rental Holdings LLC', lender_id: 'l-oneoff', loan_type: 'DSCR', purpose: 'business', occupancy: 'investment', property_city: 'Detroit', property_value: 340000, requested_amount: 255000, approved_amount: 255000, manual_gross_comp: 4250, stage: 'closed', funded_date: day(-40), last_activity_at: iso(20), locked_bps: null, locked_broker_pct: 0, locked_loa_pct: 0 },
    // Side lanes
    { borrower_name: 'Neil Cartwright', business_name: 'Cartwright Signs', broker_id: 'b2', property_city: 'Taylor', property_value: 260000, existing_liens: 205000, fico_band: '640–659', requested_amount: 50000, stage: 'declined', last_activity_at: iso(9), notes: 'CLTV too high after AVM came in low.' },
    { borrower_name: 'Felicia Grant', business_name: 'Grant Event Rentals', broker_id: 'b4', property_city: 'Howell', property_value: 410000, existing_liens: 140000, fico_band: '700–719', requested_amount: 90000, stage: 'on_hold', last_activity_at: iso(12), loa_id: 'u-loa2', notes: 'Waiting on spouse to sign off on title.' },
  ];
  const deals = seeds.map(base);

  const idOf = (name: string) => deals.find((d) => d.borrower_name === name)!.id;
  const payments: Payment[] = [
    { id: 'p1', deal_id: idOf('Angela Moretti'), kind: 'lender_received', amount: 6000, paid_on: day(-14), method: 'ACH', reference: 'Figure comp stmt', notes: null, created_by: DEMO_ADMIN_ID, created_at: iso(14) },
    { id: 'p2', deal_id: idOf('Angela Moretti'), kind: 'broker_paid', amount: 3000, paid_on: day(-11), method: 'ACH', reference: null, notes: null, created_by: DEMO_ADMIN_ID, created_at: iso(11) },
    { id: 'p3', deal_id: idOf('Victor Lindqvist'), kind: 'lender_received', amount: 3600, paid_on: day(-4), method: 'ACH', reference: 'Figure comp stmt', notes: null, created_by: DEMO_ADMIN_ID, created_at: iso(4) },
    { id: 'p4', deal_id: idOf('Imani Brooks'), kind: 'lender_received', amount: 4250, paid_on: day(-33), method: 'Wire', reference: 'Closing disclosure', notes: null, created_by: DEMO_ADMIN_ID, created_at: iso(33) },
  ];

  const brokerName = (id: string | null) => brokers.find((b) => b.id === id)?.company ?? 'direct';
  const activities: Activity[] = [];
  const act = (a: Omit<Activity, 'visibility'> & { visibility?: Activity['visibility'] }) => activities.push({ visibility: 'internal', ...a });
  deals.forEach((d) => {
    if (d.source === 'broker_portal') act({ id: `a-${d.id}-0`, deal_id: d.id, user_id: d.submitted_by, type: 'system', body: 'Submitted through the broker portal', created_at: d.created_at, visibility: 'broker' });
    else act({ id: `a-${d.id}-0`, deal_id: d.id, user_id: DEMO_ADMIN_ID, type: 'system', body: `Deal created — source: ${brokerName(d.broker_id)}`, created_at: d.created_at });
    if (d.stage !== 'received') act({ id: `a-${d.id}-1`, deal_id: d.id, user_id: d.loa_id, type: 'stage', body: `Moved to ${d.stage.replace(/_/g, ' ')}`, created_at: d.last_activity_at });
  });
  act({ id: 'a-x1', deal_id: 'd4', user_id: 'u-loa2', type: 'call', body: 'Left voicemail, texted app link again.', created_at: iso(8) });
  act({ id: 'a-x2', deal_id: 'd10', user_id: 'u-loa1', type: 'note', body: 'CTC received from Figure. Borrower prefers evening notary.', created_at: iso(0) });
  act({ id: 'a-x3', deal_id: 'd10', user_id: 'u-loa1', type: 'stage', body: 'Status: Clear to close', created_at: iso(0), visibility: 'broker' });
  act({ id: 'a-x4', deal_id: 'd10', user_id: DEMO_ADMIN_ID, type: 'note', body: 'Approved at $150K. Notary is being scheduled this week.', created_at: iso(0), visibility: 'broker' });
  act({ id: 'a-x6', deal_id: 'd1', user_id: 'u-broker1', type: 'note', body: 'Borrower just sent the mortgage statement — forwarding to you now.', created_at: iso(0), visibility: 'broker' });
  act({ id: 'a-x5', deal_id: 'd4', user_id: 'u-loa2', type: 'note', body: 'We’ve reached out twice — can you nudge the borrower to finish the application?', created_at: iso(3), visibility: 'broker' });

  const offers: Offer[] = [];
  const offer = (o: Partial<Offer> & { id: string; deal_id: string; lender_id: string }) => offers.push({
    status: 'offered', purpose: 'business', line_amount: null, initial_draw: null, rate: null, term_months: null, fees: null, lender_ref: null,
    expires_on: null, notes: null, created_by: DEMO_ADMIN_ID, created_at: iso(2), updated_at: iso(2), ...o,
  });
  // Grant Whitaker (d7): three competing offers
  offer({ id: 'o1', deal_id: 'd7', lender_id: 'l-figure', line_amount: 135000, initial_draw: 135000, rate: 8.95, term_months: 120, fees: 4.99, lender_ref: 'FG-55098', expires_on: day(12), status: 'selected' });
  offer({ id: 'o2', deal_id: 'd7', lender_id: 'l-aven', line_amount: 150000, initial_draw: 50000, rate: 8.49, term_months: 360, fees: 0, expires_on: day(20), notes: 'Card-based line; higher limit' });
  offer({ id: 'o3', deal_id: 'd7', lender_id: 'l-nifty', line_amount: 120000, rate: 9.25, term_months: 300, status: 'pending', notes: 'Waiting on AVM' });
  // Tasha Greene (d8): two
  offer({ id: 'o4', deal_id: 'd8', lender_id: 'l-figure', line_amount: 110000, initial_draw: 110000, rate: 9.1, term_months: 120, fees: 4.99, status: 'selected', lender_ref: 'FG-55011' });
  offer({ id: 'o5', deal_id: 'd8', lender_id: 'l-aven', line_amount: 95000, rate: 8.75, status: 'declined', notes: 'Borrower wanted full amount' });
  // Marcus Delgado (portal deal): business Figure vs. consumer Lit Financial, purpose undecided
  offer({ id: 'o6', deal_id: deals.find((d) => d.borrower_name === 'Marcus Delgado')!.id, lender_id: 'l-figure', purpose: 'business', line_amount: 175000, initial_draw: 175000, rate: 9.15, term_months: 120, fees: 4.99, expires_on: day(14) });
  offer({ id: 'o7', deal_id: deals.find((d) => d.borrower_name === 'Marcus Delgado')!.id, lender_id: 'l-lit', purpose: 'consumer', line_amount: 175000, initial_draw: 175000, rate: 8.65, term_months: 120, fees: 3.99, expires_on: day(14), notes: 'Only if funds are for personal use' });
  deals.find((d) => d.id === 'd7')!.selected_offer_id = 'o1';
  deals.find((d) => d.id === 'd8')!.selected_offer_id = 'o4';

  const deal_files: DealFile[] = [
    { id: 'f1', deal_id: deals.find((d) => d.borrower_name === 'Marcus Delgado')!.id, storage_path: 'u-broker1/sample-application.pdf', file_name: 'Delgado_application.pdf', kind: 'application', uploaded_by: 'u-broker1', created_at: iso(0) },
    { id: 'f2', deal_id: deals.find((d) => d.borrower_name === 'Janelle Watts')!.id, storage_path: 'u-x/sample-application-2.pdf', file_name: 'Watts HELOC app.pdf', kind: 'application', uploaded_by: null, created_at: iso(0) },
  ];

  const app_settings: AppSettings[] = [{
    id: 1,
    stale_days: 5,
    require_staff_mfa: true,
    require_broker_mfa: false,
    idle_minutes: 60,
    docs_template: ['Signed application', 'Borrower ID', 'Mortgage statement', 'Homeowners insurance', 'Income verification (Plaid / bank statements)', 'Business docs (Articles / EIN letter)', 'Signed broker referral / disclosure', 'Title / valuation', 'Closing docs signed'],
  }];

  return { profiles, lenders, brokers, deals, activities, payments, app_settings, offers, deal_files };
}
