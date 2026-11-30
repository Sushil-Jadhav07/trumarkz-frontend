import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { authAPI, industryTypesAPI, getApiError } from '@/services/api';
import { parseIndustryTypes } from '@/utils/industryTypes';
import { resolveProductIndustry } from '@/utils/industry';

// The active Product industries with their warranty_support. An answer that is not the Product list
// (an older backend ignores the list type) is an error, never a guess.
const readProductList = async () => {
  const { data } = await industryTypesAPI.list('product');
  const items = parseIndustryTypes(data, 'product');
  if (!items) throw new Error('The Product industry list could not be read.');
  return items.map((item) => ({ name: item.name, warrantySupport: item.warrantySupport }));
};

// Reads the Product industry the backend resolved from the Profile and puts it into the Product wizard.
// `status`: idle | loading | ok | service_type_unset | unset | unsupported | config | error.
export const useProductBatchIndustry = () => {
  const { user, updateUserProfile } = useAuth();
  const app = useApp();
  const latest = useRef(null);
  latest.current = { user, app, updateUserProfile };
  const [state, setState] = useState({ status: 'idle' });
  const mounted = useRef(true);
  const busy = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // `newBatch` marks a New Batch click: the Product draft starts clean. A call while one is already
  // running is ignored, so a batch cannot be started twice.
  const resolve = useCallback(async ({ newBatch = false, onResolved, onNotApplicable } = {}) => {
    if (busy.current) return;
    busy.current = true;
    setState({ status: 'loading' });
    try {
      const result = await resolveProductIndustry({ readProfile: authAPI.getCurrentUser, readList: readProductList });
      if (!mounted.current) return;
      const current = latest.current;
      current.updateUserProfile(result.profile);
      if (result.status !== 'ok') {
        current.app.markProductIndustryUnresolved();
        // A Human organization is not an error: the caller moves on, and the loading view stays until then.
        if (result.status === 'not_applicable') onNotApplicable?.();
        else setState(result);
        return;
      }
      const plan = current.app.applyProductIndustry({
        industry: result.industry, userId: current.user?.id, profile: result.profile, newBatch,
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
