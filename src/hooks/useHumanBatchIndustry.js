import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authAPI, getApiError } from '@/services/api';
import { resolveBatchIndustry } from '@/utils/industry';

// Reads the batch industry the backend resolved from the profile and puts it into the human batch wizard.
// `status`: idle | loading | ok | service_type_unset | unset | unsupported | config | error.
export const useHumanBatchIndustry = () => {
  const { user, updateUserProfile } = useAuth();
  const app = useApp();
  const latest = useRef(null);
  latest.current = { user, app, updateUserProfile };
  const [state, setState] = useState({ status: 'idle' });
  const mounted = useRef(true);
  const busy = useRef(false);
  // Leaving the screen discards whatever is still on its way. (Set again on setup: React's development
  // mode runs this effect twice, and the first request must still count.)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // `newBatch` marks a New Batch click (a draft that was already sent is cleared; an unsent one is
  // offered back). A call while one is already running is ignored, so a batch cannot be started twice.
  const resolve = useCallback(async ({ newBatch = false, onResolved, onNotApplicable } = {}) => {
    if (busy.current) return;
    busy.current = true;
    setState({ status: 'loading' });
    try {
      const result = await resolveBatchIndustry({ readProfile: authAPI.getCurrentUser });
      if (!mounted.current) return;
      const current = latest.current;
      current.updateUserProfile(result.profile);
      if (result.status !== 'ok') {
        current.app.markHumanIndustryUnresolved();
        // A Product organization is not an error: the caller moves on, and the loading view stays until then.
        if (result.status === 'not_applicable') onNotApplicable?.();
        else setState(result);
        return;
      }
      const plan = current.app.applyHumanBatchIndustry({
        industries: result.industries, userId: current.user?.id, newBatch,
      });
      setState(result);
      onResolved?.(plan);
    } catch (error) {
      if (mounted.current) setState({ status: 'error', message: getApiError(error, error?.message) });
    } finally {
      busy.current = false;
    }
  }, []);

  return { ...state, resolve };
};
