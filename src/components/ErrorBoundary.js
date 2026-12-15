import React from 'react';
import { trackEvent } from '../analytics';

/**
 * Catches render/runtime errors in the report subtree so a single bad route's
 * data can't unmount the whole authenticated app. Without this, an uncaught
 * error bubbles to the root, React tears down everything, and the only thing
 * left to render is the login screen — so a crash *looks* like being logged
 * out. Here we show a recoverable panel instead and log what actually threw.
 */
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Surface the real cause (console for us, analytics so we can spot which
    // places/days trigger it) rather than silently dropping to login.
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary] report crashed:', error, info?.componentStack);
    try {
      trackEvent('report_crash', {
        message: String(error && error.message ? error.message : error).slice(0, 180),
        context: this.props.context || 'report',
      });
    } catch (e) {
      /* analytics must never throw from the fallback */
    }
  }

  componentDidUpdate(prevProps) {
    // When the user navigates (place/activity/date changes via resetKey),
    // clear the error so the next view gets a fresh attempt.
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        this.props.fallback || (
          <div className="report-crash-screen" role="alert">
            <h2>Something broke loading this view</h2>
            <p>
              This usually clears up on a reload. If it keeps happening on a
              busy day, try a different date or switch to another area.
            </p>
            <button type="button" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        )
      );
    }
    return this.props.children;
  }
}

export default ErrorBoundary;
