import { useState } from 'react';
import { useStore } from '../lib/store';
import type { Deal } from '../lib/types';
import { DealForm } from './DealForm';
import { Modal } from './ui';
import { ACCEPT_ATTR, MAX_FILE_BYTES, extractToDealFields, readApplication, readerEnabled } from '../lib/applicationReader';

export function NewDealModal({ onClose, onCreated, defaults }: { onClose: () => void; onCreated: (id: string) => void; defaults?: Partial<Deal> }) {
  const { lenders, me, createDeal, notify, attachFile, uploadFile, accessToken } = useStore();
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [draft, setDraft] = useState<Partial<Deal>>({
    purpose: null,
    occupancy: 'primary',
    stage: 'received',
    lender_id: null, // usually set by selecting an offer
    loan_type: 'HELOC',
    loa_id: me?.id ?? null,
    docs: {},
    ...defaults,
  });
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!draft.borrower_name?.trim()) { notify('Borrower name is required'); return; }
    setSaving(true);
    try {
      const rec = await createDeal({ ...draft, borrower_name: draft.borrower_name.trim() });
      if (file) await attachFile(rec.id, file);
      onCreated(rec.id);
    } finally { setSaving(false); }
  };

  return (
    <Modal title="New deal" onClose={onClose} width={860}
      footer={<>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Create deal'}</button>
      </>}>
      <div className="app-attach">
        <label className="btn btn-sm upload-btn">
          {file ? `📄 ${file.name}` : '📎 Attach application (optional)'}
          <input type="file" accept={ACCEPT_ATTR} hidden onChange={(e) => {
            const f = e.target.files?.[0]; e.target.value = '';
            if (f && f.size > MAX_FILE_BYTES) { notify('That file is over 25 MB'); return; }
            if (f) setFile(f);
          }} />
        </label>
        {file && <button className="link-btn small" onClick={() => setFile(null)}>Remove</button>}
        <button className="btn btn-sm" disabled={!file || !readerEnabled || reading} title={readerEnabled ? '' : 'Application reader not turned on yet'} onClick={async () => {
          if (!file) return;
          setReading(true);
          try {
            const path = await uploadFile(file);
            const r = await readApplication(path, await accessToken());
            if (!r.ok) { notify(r.message); return; }
            const m = extractToDealFields(r.extract);
            setDraft((d) => ({ ...d, ...m.fields }));
            setWarnings(m.warnings);
          } finally { setReading(false); }
        }}>{reading ? 'Reading…' : 'Fill from application'}</button>
        {!readerEnabled && <span className="muted small">Auto-fill coming soon</span>}
      </div>
      {warnings.length > 0 && <div className="banner banner-warn">{warnings.map((w) => <div key={w}>• {w}</div>)}</div>}
      <DealForm value={draft} onChange={(p) => setDraft((d) => ({ ...d, ...p }))} />
    </Modal>
  );
}
