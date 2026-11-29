import { useState, useEffect, useRef } from 'react';
import { WifiOff, Wifi, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

/**
 * NetworkToast
 * Shows a persistent offline banner when navigator.onLine is false,
 * and a transient "Back online" confirmation when reconnected.
 * Also accepts a `supabaseError` prop (networkError from AuthContext)
 * to show a Supabase-specific reconnect prompt.
 */
export default function NetworkToast({ supabaseError }) {
  const { refreshProfile } = useAuth();
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [showBack, setShowBack] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const backTimerRef = useRef(null);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setDismissed(false);
      setShowBack(true);
      refreshProfile?.().catch(() => {});
      clearTimeout(backTimerRef.current);
      backTimerRef.current = setTimeout(() => setShowBack(false), 3000);
    };
    const handleOffline = () => {
      setIsOnline(false);
      setShowBack(false);
      setDismissed(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      clearTimeout(backTimerRef.current);
    };
  }, [refreshProfile]);

  const handleRetry = async () => {
    setRetrying(true);
    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) throw new Error('offline');
      await fetch('/site.webmanifest', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(4000) });
      await refreshProfile?.();
      setDismissed(true);
    } catch (err) {
      console.error('[NETWORK] Manual reconnect probe failed:', err?.message);
    } finally {
      setRetrying(false);
    }
  };

  if (showBack) {
    return (
      <div className="network-toast is-online" role="status" aria-live="polite">
        <Wifi size={16} aria-hidden="true" />
        <span>Back online</span>
      </div>
    );
  }

  if (!isOnline && !dismissed) {
    return (
      <div className="network-toast is-offline" role="status" aria-live="polite">
        <WifiOff size={18} color="#d97706" aria-hidden="true" />
        <div className="network-toast-copy">
          <strong>No Internet Connection</strong>
          <span>Your workout data is saved locally.</span>
        </div>
        <button type="button" className="network-toast-close" aria-label="Dismiss offline notification" onClick={() => setDismissed(true)}>
          <X size={16} />
        </button>
      </div>
    );
  }

  if (isOnline && (supabaseError === 'network' || supabaseError === 'offline') && !dismissed) {
    return (
      <div className="network-toast is-error" role="alert">
        <WifiOff size={18} color="#d92d20" aria-hidden="true" />
        <div className="network-toast-copy">
          <strong>Server Unreachable</strong>
          <span>Could not connect to database.</span>
        </div>
        <button type="button" className="network-toast-retry" onClick={handleRetry} disabled={retrying}>
          <RefreshCw size={12} className={retrying ? 'spin' : undefined} aria-hidden="true" />
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
        <button type="button" className="network-toast-close" aria-label="Dismiss server notification" onClick={() => setDismissed(true)}>
          <X size={16} />
        </button>
      </div>
    );
  }

  return null;
}
