import { useState } from 'react';
import { NavLink, Outlet, useSearchParams } from 'react-router-dom';
import { useStore } from '../lib/store';
import { DealDrawer } from './DealDrawer';
import { NewDealModal } from './NewDealModal';
import { MismoImport } from './MismoImport';
import { Modal } from './ui';

export function useDealDrawer() {
  const [params, setParams] = useSearchParams();
  return {
    open: (id: string, tab?: string) => {
      const p = new URLSearchParams(params);
      p.set('deal', id);
      if (tab) p.set('tab', tab); else p.delete('tab');
      setParams(p);
    },
    close: () => {
      const p = new URLSearchParams(params);
      p.delete('deal'); p.delete('tab');
      setParams(p);
    },
    id: params.get('deal'),
    tab: params.get('tab') as any,
  };
}

export function Layout() {
  const { me, isAdmin, demo, profiles, setDemoUser, signOut, toast, resetDemoData, ask, pendingAsk } = useStore();
  const drawer = useDealDrawer();
  const [newOpen, setNewOpen] = useState(false);
  const [mismoOpen, setMismoOpen] = useState(false);

  const nav = [
    { to: '/', label: 'Dashboard', icon: '◧' },
    { to: '/pipeline', label: 'Pipeline', icon: '▤' },
    { to: '/brokers', label: 'Brokers', icon: '◎' },
    ...(isAdmin ? [{ to: '/commissions', label: 'Commissions', icon: '$' }, { to: '/settings', label: 'Settings', icon: '⚙' }] : []),
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden><rect width="32" height="32" rx="7" fill="#f2c14e" /><path d="M8 17l8-7 8 7v7H8z" fill="#0f3d3e" /></svg>
          <div><strong>Business HELOCs</strong><span>Pipeline</span></div>
        </div>
        <nav>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              <span className="nav-icon">{n.icon}</span>{n.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          {demo ? (
            <div className="demo-box">
              <div className="demo-tag">Demo mode</div>
              <label className="small">Viewing as
                <select value={me?.id ?? ''} onChange={(e) => setDemoUser(e.target.value)}>
                  {profiles.map((p) => <option key={p.id} value={p.id}>{p.full_name} ({p.role === 'admin' ? 'Admin' : p.role === 'loa' ? 'LOA' : p.role === 'broker' ? 'Broker portal' : 'Pending'})</option>)}
                </select>
              </label>
              <NavLink to="/account" className="link-btn small">My account</NavLink>
              <button className="link-btn small" onClick={async () => (await ask('Reset all demo data back to the sample set?', { confirmLabel: 'Reset' })) && resetDemoData()}>Reset sample data</button>
            </div>
          ) : (
            <div className="me">
              <div className="avatar">{(me?.full_name ?? me?.email ?? '?').slice(0, 1).toUpperCase()}</div>
              <div className="me-text"><strong>{me?.full_name ?? me?.email}</strong><span>{isAdmin ? 'Admin' : 'LOA'}</span></div>
              <div className="me-links"><NavLink to="/account" className="link-btn small">My account</NavLink><button className="link-btn small" onClick={signOut}>Sign out</button></div>
            </div>
          )}
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <div />
          <div className="row-gap">
            <button className="btn" onClick={() => setMismoOpen(true)}>Upload MISMO</button>
            <button className="btn btn-primary" onClick={() => setNewOpen(true)}>+ New deal</button>
          </div>
        </div>
        <div className="page"><Outlet context={{ openNew: () => setNewOpen(true) }} /></div>
      </main>

      {drawer.id && <DealDrawer dealId={drawer.id} initialTab={drawer.tab ?? undefined} onClose={drawer.close} />}
      {mismoOpen && <MismoImport onClose={() => setMismoOpen(false)} onCreated={(id) => { setMismoOpen(false); drawer.open(id); }} />}
      {newOpen && <NewDealModal onClose={() => setNewOpen(false)} onCreated={(id) => { setNewOpen(false); drawer.open(id); }} />}
      {toast && <div className="toast">{toast}</div>}
      {pendingAsk && (
        <Modal title="Please confirm" width={440} onClose={() => pendingAsk.resolve(false)}
          footer={<>
            <button className="btn" onClick={() => pendingAsk.resolve(false)}>Cancel</button>
            <button className={`btn ${pendingAsk.danger ? 'btn-danger' : 'btn-primary'}`} autoFocus onClick={() => pendingAsk.resolve(true)}>{pendingAsk.confirmLabel ?? 'Confirm'}</button>
          </>}>
          <p style={{ margin: 0 }}>{pendingAsk.message}</p>
        </Modal>
      )}
    </div>
  );
}
