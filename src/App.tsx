import { BrowserRouter, HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { configMissing, isDemo } from './lib/backend';
import { Layout } from './components/Layout';
import { StoreProvider, useStore } from './lib/store';
import { Brokers } from './pages/Brokers';
import { Commissions } from './pages/Commissions';
import { Dashboard } from './pages/Dashboard';
import { Login } from './pages/Login';
import { Pipeline } from './pages/Pipeline';
import { Settings } from './pages/Settings';
import { BrokerPortal } from './pages/BrokerPortal';
import { Account } from './pages/Account';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MfaGateScreen } from './components/MfaScreens';

function Gate() {
  if (configMissing) return (
    <div className="center-screen"><div className="card narrow">
      <h2>Almost there</h2>
      <p className="muted">This deployment is missing its Supabase keys. In Vercel, add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> under Settings → Environment Variables, then redeploy.</p>
    </div></div>
  );
  return <AuthedGate />;
}

function AuthedGate() {
  const { authChecked, authUserId, ready, error, me, isAdmin, isBroker, signOut, mfaGate } = useStore();
  if (!authChecked) return <div className="center-screen"><div className="spinner" /></div>;
  if (!authUserId) return <Login />;
  if (!ready) return <div className="center-screen"><div className="spinner" /></div>;
  if (error) return (
    <div className="center-screen"><div className="card narrow">
      <h2>Couldn’t load data</h2><p className="muted">{error}</p>
      <p className="muted small">If this is a fresh install, make sure <code>supabase/schema.sql</code> has been run.</p>
      <button className="btn" onClick={signOut}>Sign out</button>
    </div></div>
  );
  if (!me) return (
    <div className="center-screen"><div className="card narrow">
      <h2>Account not set up</h2><p className="muted">You’re signed in, but no team profile exists for this account. Ask an admin to check Supabase.</p>
      <button className="btn" onClick={signOut}>Sign out</button>
    </div></div>
  );
  if (me.role === 'pending' || (me.role === 'broker' && !me.broker_id)) return (
    <div className="center-screen"><div className="card narrow">
      <h2>Almost in</h2><p className="muted">Your account ({me.email}) is set up, but an admin still needs to finish giving you access. You’ll be able to sign in as soon as they do.</p>
      <button className="btn" onClick={signOut}>Sign out</button>
    </div></div>
  );
  if (!me.active) return (
    <div className="center-screen"><div className="card narrow">
      <h2>Access disabled</h2><p className="muted">Your account has been deactivated.</p>
      <button className="btn" onClick={signOut}>Sign out</button>
    </div></div>
  );
  if (mfaGate) return <MfaGateScreen />;
  // Hosted app uses clean URLs (Supabase sign-in links arrive in the URL hash);
  // the single-file demo uses hash routing so it works from any path.
  const Router = isDemo ? HashRouter : BrowserRouter;
  if (isBroker) return <Router><BrokerPortal /></Router>;
  return (
    <Router>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="pipeline" element={<Pipeline />} />
          <Route path="brokers" element={<Brokers />} />
          <Route path="account" element={<Account />} />
          {isAdmin && <Route path="commissions" element={<Commissions />} />}
          {isAdmin && <Route path="settings" element={<Settings />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default function App() {
  return <ErrorBoundary><StoreProvider><Gate /></StoreProvider></ErrorBoundary>;
}
