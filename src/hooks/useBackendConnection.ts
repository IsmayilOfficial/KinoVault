import { useCallback, useEffect, useRef, useState } from 'react';

export type ConnectionStatus = 'connected' | 'reconnecting' | 'disconnected';

const HEALTH_POLL_INTERVAL_MS = 15000;
const HEALTH_TIMEOUT_MS = 4000;

export function useBackendConnection() {
  const [status, setStatus] = useState<ConnectionStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'disconnected' : 'connected'
  );
  const checkingRef = useRef(false);

  const checkHealth = useCallback(async (isManualRetry = false) => {
    if (checkingRef.current) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('disconnected');
      return;
    }

    checkingRef.current = true;
    if (isManualRetry) {
      setStatus('reconnecting');
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);

    try {
      const res = await fetch('/api/health', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!res.ok) {
        setStatus('disconnected');
        return;
      }
      const data = (await res.json()) as { ok?: boolean };
      setStatus(data?.ok ? 'connected' : 'disconnected');
    } catch {
      setStatus('disconnected');
    } finally {
      window.clearTimeout(timer);
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void checkHealth(false);

    const intervalId = window.setInterval(() => {
      void checkHealth(false);
    }, HEALTH_POLL_INTERVAL_MS);

    const handleOffline = () => setStatus('disconnected');
    const handleOnline = () => void checkHealth(true);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkHealth(false);
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [checkHealth]);

  return {
    status,
    retry: () => void checkHealth(true),
  };
}
