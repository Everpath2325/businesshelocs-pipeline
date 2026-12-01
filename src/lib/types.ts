export type Role = 'admin' | 'loa' | 'broker' | 'pending';
export type Purpose = 'business' | 'consumer';
export type AllowedPurpose = 'any' | 'business' | 'consumer';
export type Occupancy = 'primary' | 'second' | 'investment';
export type OfferStatus = 'pending' | 'offered' | 'selected' | 'declined' | 'expired';
export type Visibility = 'internal' | 'broker';
export type PaymentKind = 'lender_received' | 'broker_paid' | 'loa_paid';
export type ActivityType = 'note' | 'call' | 'email' | 'stage' | 'system';

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  loa_split_pct: number;
  active: boolean;
  broker_id: string | null;
  email_notifications?: boolean;
  created_at?: string;
}

export interface Lender {
  id: string;
  name: string;
  default_bps: number;
  business_bps: number | null;
  broker_eligible: boolean;
  broker_split_pct: number;
  manual_comp: boolean;
  allowed_purpose: AllowedPurpose;
  active: boolean;
  sort_order: number;
  created_at?: string;
}

export interface Broker {
  id: string;
  company: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  agreement_on_file: boolean;
  w9_on_file: boolean;
  notes: string | null;
  active: boolean;
  created_at?: string;
}

export interface Deal {
  id: string;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  borrower_name: string;
  borrower_email: string | null;
  borrower_phone: string | null;
  business_name: string | null;
  property_address: string | null;
  property_city: string | null;
  property_state: string | null;
  property_zip: string | null;
  occupancy: Occupancy;
  purpose: Purpose | null;
  property_value: number | null;
  existing_liens: number | null;
  fico_band: string | null;
  requested_amount: number | null;
  approved_amount: number | null;
  initial_draw: number | null;
  rate: number | null;
  lender_id: string | null;
  loan_type: string | null;
  lender_loan_number: string | null;
  broker_id: string | null;
  loa_id: string | null;
  stage: string;
  next_action: string | null;
  next_action_due: string | null;
  expected_close: string | null;
  funded_date: string | null;
  comp_bps_override: number | null;
  manual_gross_comp: number | null;
  locked_bps: number | null;
  locked_broker_pct: number | null;
  locked_loa_pct: number | null;
  docs: Record<string, boolean>;
  notes: string | null;
  last_activity_at: string;
  source: 'internal' | 'broker_portal';
  submitted_by: string | null;
  co_borrower_name: string | null;
  purpose_of_funds: string | null;
  broker_notes: string | null;
  selected_offer_id: string | null;
  application_extract: Record<string, unknown> | null;
}

export interface Activity {
  id: string;
  deal_id: string;
  user_id: string | null;
  type: ActivityType;
  body: string;
  created_at: string;
  visibility: Visibility;
}

export interface Payment {
  id: string;
  deal_id: string;
  kind: PaymentKind;
  amount: number;
  paid_on: string;
  method: string | null;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface Offer {
  id: string;
  deal_id: string;
  lender_id: string | null;
  status: OfferStatus;
  purpose: Purpose | null;
  line_amount: number | null;
  initial_draw: number | null;
  rate: number | null;
  term_months: number | null;
  fees: number | null;
  lender_ref: string | null;
  expires_on: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DealFile {
  id: string;
  deal_id: string;
  storage_path: string;
  file_name: string;
  kind: string;
  uploaded_by: string | null;
  created_at: string;
}

/** What a broker user can see about a deal (mirrors the broker_deals_v view). */
export interface BrokerDeal {
  id: string;
  created_at: string;
  updated_at: string;
  borrower_name: string;
  business_name: string | null;
  property_city: string | null;
  property_state: string | null;
  requested_amount: number | null;
  approved_amount: number | null;
  stage: string;
  source: string;
  broker_notes: string | null;
  funded_date: string | null;
  last_activity_at: string;
}

export interface BrokerActivity {
  id: string;
  deal_id: string;
  type: ActivityType;
  body: string;
  created_at: string;
  author: string;
}

export interface AppSettings {
  id: number;
  stale_days: number;
  docs_template: string[];
  require_staff_mfa?: boolean;
  require_broker_mfa?: boolean;
  idle_minutes?: number;
}

export type TableName = 'profiles' | 'lenders' | 'brokers' | 'deals' | 'activities' | 'payments' | 'app_settings' | 'offers' | 'deal_files';
export type ViewName = 'broker_deals_v' | 'broker_activity_v';
