export interface StageDef {
  key: string;
  label: string;
  group: 'active' | 'funded' | 'closed' | 'side';
  color: string;
}

// Main flow, in order.
export const STAGES: StageDef[] = [
  { key: 'received',          label: 'Received',           group: 'active', color: '#64748b' },
  { key: 'prequal',           label: 'Pre-qual',           group: 'active', color: '#0ea5e9' },
  { key: 'app_submitted',     label: 'App submitted',      group: 'active', color: '#6366f1' },
  { key: 'processing',        label: 'Processing',         group: 'active', color: '#8b5cf6' },
  { key: 'underwriting',      label: 'Underwriting',       group: 'active', color: '#a855f7' },
  { key: 'valuation_title',   label: 'Valuation & title',  group: 'active', color: '#d946ef' },
  { key: 'clear_to_close',    label: 'Clear to close',     group: 'active', color: '#f59e0b' },
  { key: 'closing_scheduled', label: 'Closing scheduled',  group: 'active', color: '#f97316' },
  { key: 'funded',            label: 'Funded',             group: 'funded', color: '#16a34a' },
  { key: 'comp_received',     label: 'Comp received',      group: 'funded', color: '#059669' },
  { key: 'closed',            label: 'Closed / paid out',  group: 'closed', color: '#0f766e' },
];

// Side lanes.
export const SIDE_STAGES: StageDef[] = [
  { key: 'on_hold',   label: 'On hold',   group: 'side', color: '#a3a3a3' },
  { key: 'declined',  label: 'Declined',  group: 'side', color: '#dc2626' },
  { key: 'withdrawn', label: 'Withdrawn', group: 'side', color: '#78716c' },
];

export const ALL_STAGES = [...STAGES, ...SIDE_STAGES];

export const stageDef = (key: string): StageDef =>
  ALL_STAGES.find((s) => s.key === key) ?? { key, label: key, group: 'active', color: '#64748b' };

export const FUNDED_STAGES = new Set(['funded', 'comp_received', 'closed']);
export const DEAD_STAGES = new Set(['declined', 'withdrawn']);
export const isActiveStage = (k: string) => stageDef(k).group === 'active';

export const FICO_BANDS = ['780+', '760–779', '740–759', '720–739', '700–719', '680–699', '660–679', '640–659', '<640'];
export const LOAN_TYPES = ['HELOC', 'HELOAN', 'DSCR', 'Cash-out refi', 'Rate/term refi', 'HEI', 'Other'];

/** Stage names as brokers see them (no internal comp/payout stages). */
const BROKER_LABELS: Record<string, string> = {
  received: 'Received', prequal: 'In review', app_submitted: 'Application submitted', processing: 'Processing',
  underwriting: 'Underwriting', valuation_title: 'Appraisal & title', clear_to_close: 'Approved — clear to close',
  closing_scheduled: 'Closing scheduled', funded: 'Funded', comp_received: 'Funded', closed: 'Funded',
  on_hold: 'On hold', declined: 'Declined', withdrawn: 'Withdrawn',
};
export const brokerStageLabel = (k: string) => BROKER_LABELS[k] ?? 'In progress';
/** Ordered steps shown on the broker's progress tracker. */
export const BROKER_STEPS = ['received', 'prequal', 'app_submitted', 'underwriting', 'clear_to_close', 'closing_scheduled', 'funded'];
export const brokerStepIndex = (stage: string) => {
  const order = STAGES.map((s) => s.key);
  const i = order.indexOf(stage);
  if (i < 0) return -1;
  let idx = 0;
  BROKER_STEPS.forEach((step, n) => { if (order.indexOf(step) <= i) idx = n; });
  return idx;
};

export const OFFER_STATUSES = [
  { key: 'pending', label: 'Pending' },
  { key: 'offered', label: 'Offered' },
  { key: 'selected', label: 'Selected' },
  { key: 'declined', label: 'Declined' },
  { key: 'expired', label: 'Expired' },
] as const;

/** Broker-facing stage groups, in order, for the portal dashboard and board. */
export interface BrokerGroup { key: string; label: string; color: string; stages: string[]; side?: boolean }
export const BROKER_GROUPS: BrokerGroup[] = [
  { key: 'received',        label: 'Received',                  color: '#64748b', stages: ['received'] },
  { key: 'review',          label: 'In review',                 color: '#0ea5e9', stages: ['prequal'] },
  { key: 'app',             label: 'Application submitted',     color: '#6366f1', stages: ['app_submitted'] },
  { key: 'processing',      label: 'Processing & underwriting', color: '#8b5cf6', stages: ['processing', 'underwriting'] },
  { key: 'appraisal',       label: 'Appraisal & title',         color: '#d946ef', stages: ['valuation_title'] },
  { key: 'approved',        label: 'Approved — clear to close', color: '#f59e0b', stages: ['clear_to_close'] },
  { key: 'closing',         label: 'Closing scheduled',         color: '#f97316', stages: ['closing_scheduled'] },
  { key: 'funded',          label: 'Funded',                    color: '#16a34a', stages: ['funded', 'comp_received', 'closed'] },
  { key: 'on_hold',         label: 'On hold',                   color: '#a3a3a3', stages: ['on_hold'], side: true },
  { key: 'declined',        label: 'Declined / withdrawn',      color: '#dc2626', stages: ['declined', 'withdrawn'], side: true },
];
export const brokerGroupOf = (stage: string) => BROKER_GROUPS.find((g) => g.stages.includes(stage)) ?? BROKER_GROUPS[0];
