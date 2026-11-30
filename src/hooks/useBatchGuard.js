import { useCallback, useRef, useState } from 'react';
import { authAPI } from '@/services/api';
import { BatchChangedError, BatchCheckError, guardRequests, verifyBatch } from '@/utils/batchGuard';

// Pre-submission check for one wizard step. `verify` reads /auth/me fresh; the returned functions keep
// the same identity between renders, so they are safe as effect dependencies.
export const useBatchGuard = (expected) => {
  const latest = useRef(expected);
  latest.current = expected;
  const [change, setChange] = useState(null);
  const [checkFailed, setCheckFailed] = useState(false);

  const verify = useCallback(async () => {
    setCheckFailed(false);
    await verifyBatch(authAPI.getCurrentUser, latest.current);
  }, []);
  const protect = useCallback((api, methods) => guardRequests(api, methods, verify), [verify]);
  // True when the error came from the check; <BatchGuardNotices> then shows it.
  const handle = useCallback((error) => {
    if (error instanceof BatchChangedError) { setChange(error.change); return true; }
    if (error instanceof BatchCheckError) { setCheckFailed(true); return true; }
    return false;
  }, []);
  const reset = useCallback(() => setCheckFailed(false), []);

  return { verify, protect, handle, reset, change, checkFailed };
};
