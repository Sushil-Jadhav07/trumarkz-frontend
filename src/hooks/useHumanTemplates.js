import { useCallback, useEffect, useState } from 'react';
import { adminAPI, getApiError } from '@/services/api';
import { templateOptions } from '@/utils/humanTemplates';

// The organization's templates for one kind of batch ('human', 'product' or 'warranty'). A failed request is reported, never replaced by a
// silent default.
export const useHumanTemplates = (orgId, spaceType = 'human') => {
  const [state, setState] = useState({ status: 'loading', options: [] });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!orgId) return undefined;
    let active = true;
    setState({ status: 'loading', options: [] });
    adminAPI.getSchemaConfigs(orgId, { spaceType, activeOnly: true })
      .then(({ data }) => {
        if (!active) return;
        if (!Array.isArray(data?.configs)) throw new Error('The template list could not be read.');
        setState({ status: 'ok', options: templateOptions(data.configs) });
      })
      .catch((error) => {
        if (active) setState({ status: 'error', options: [], message: getApiError(error, error?.message) });
      });
    return () => { active = false; };
  }, [orgId, spaceType, attempt]);

  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  return { ...state, retry };
};
