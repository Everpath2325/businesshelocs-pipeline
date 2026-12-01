import React from 'react';

/** Catches a crash in any screen and shows a recovery card instead of a blank page. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('App error:', error, info.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="center-screen">
        <div className="card narrow">
          <h2>Something went wrong</h2>
          <p className="muted">This screen hit an unexpected error. Your saved data is safe — reloading usually fixes it.</p>
          <details className="small muted"><summary>Details for support</summary><code>{String(this.state.error?.message ?? this.state.error)}</code></details>
          <div className="row-gap">
            <button className="btn btn-primary" onClick={() => window.location.reload()}>Reload</button>
            <button className="btn" onClick={() => { this.setState({ error: null }); window.location.assign('/'); }}>Go to dashboard</button>
          </div>
        </div>
      </div>
    );
  }
}
