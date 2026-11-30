import { useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw, UserCog } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useHumanBatchIndustry } from '@/hooks/useHumanBatchIndustry';
import { authAPI, getApiError } from '@/services/api';
import { isBatchIndustryReady, resolveBatchIndustry } from '@/utils/industry';
import { batchOrigin } from '@/utils/batchOrigin';

// `message` for service_type_unset / unset / unsupported is the backend's industry_type_message.
const COPY = {
  service_type_unset: ({ message }) => ({
    title: 'Choose your service type',
    body: message || 'Select Human or Product verification in your Profile and save it before creating a batch.',
    profile: 'Open Profile',
    retry: 'Check again',
  }),
  unset: ({ message }) => ({
    title: 'Add your organization’s industry',
    body: message || 'Set your industry in Profile before creating a Human batch.',
    profile: 'Update Profile',
    retry: 'Check again',
  }),
  unsupported: ({ profileName, message }) => ({
    title: profileName ? `“${profileName}” isn’t available for Human batches` : 'Update your industry',
    body: message || 'Please update your industry in Profile.',
    profile: 'Update Profile',
    retry: 'Check again',
  }),
  // The backend could not look the industry up: the saved value may well be fine.
  config: () => ({
    title: 'Industry settings are unavailable',
    body: 'We couldn’t check your industry just now, so a batch can’t be started. Nothing in your Profile needs to change. Please try again.',
    retry: 'Retry',
  }),
  error: ({ message }) => ({
    title: 'Couldn’t check your profile',
    body: message || 'Please try again.',
    retry: 'Retry',
  }),
};

// What a batch shows instead of the wizard while the profile industry is being resolved, or when it can't be.
export const BatchIndustryStatus = ({ status, profileName, message, onRetry }) => {
  const navigate = useNavigate();
  const copy = COPY[status]?.({ profileName, message });
  return (
    <AuthLayout title="Create Batch">
      {!copy ? (
        <LoadingSkeleton variant="choices" rows={6} label="Checking your organization’s profile" />
      ) : (
        <div role="alert" className="mx-auto mt-10 max-w-md rounded-2xl border border-amber-100 bg-amber-50 p-6 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100">
            <AlertTriangle size={18} className="text-amber-600" />
          </div>
          <p className="mt-4 font-sora text-base font-semibold text-amber-900">{copy.title}</p>
          <p className="mt-1.5 font-inter text-sm leading-6 text-amber-700">{copy.body}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <Button variant="outline" size="md" onClick={() => navigate(batchOrigin())}>Back</Button>
            {copy.retry && <Button variant={copy.profile ? 'outline' : 'primary'} size="md" icon={RefreshCw} onClick={onRetry}>{copy.retry}</Button>}
            {copy.profile && <Button variant="primary" size="md" icon={UserCog} onClick={() => navigate('/account/profile')}>{copy.profile}</Button>}
          </div>
        </div>
      )}
    </AuthLayout>
  );
};

// Layout route around the human wizard steps. A refresh, a direct link, another account in this browser or
// a changed profile industry is re-resolved before a step renders; if the industry turns out to be
// different, the old selections are already cleared and the user starts again at Verifications.
export const HumanIndustryGate = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { user } = useAuth();
  const { humanIndustryResolution, selectedIndustry, batchEntityType } = useApp();
  const { resolve, ...state } = useHumanBatchIndustry();
  const ready = isBatchIndustryReady({ resolution: humanIndustryResolution, user, selectedIndustry, batchEntityType });

  // While redirecting, the old step must not render: it would mount inside the page that is leaving and
  // the route transition (AnimatePresence "wait") would keep it on screen under the new URL.
  const [redirecting, setRedirecting] = useState(false);

  const leaveFor = (to) => {
    setRedirecting(true);
    navigate(to, { replace: true });
  };
  const check = () => resolve({
    onResolved: ({ changed }) => { if (changed && pathname !== '/org/verifications') leaveFor('/org/verifications'); },
    // A Product organization on a Human step: New Batch takes it to the Product flow.
    onNotApplicable: () => leaveFor('/org/create-batch'),
  });

  useEffect(() => {
    if (!ready) check();
    // Only a change in readiness starts a check; failures wait for the user to retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return ready && !redirecting ? <Outlet /> : <BatchIndustryStatus {...state} onRetry={check} />;
};

// Layout route around the product wizard steps: they open only with a saved Product service type.
export const ProductServiceGate = () => {
  const navigate = useNavigate();
  const { user, updateUserProfile } = useAuth();
  const ready = user?.serviceType === 'product';
  const [state, setState] = useState({ status: 'loading' });
  const [redirecting, setRedirecting] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  // The saved type may have changed since sign-in, so it is read again before turning anyone away.
  const check = async () => {
    if (busy.current) return;
    busy.current = true;
    setState({ status: 'loading' });
    try {
      const result = await resolveBatchIndustry({ readProfile: authAPI.getCurrentUser });
      if (!mounted.current) return;
      const { serviceType } = result.profile;
      if (serviceType === 'human') {
        setRedirecting(true);
        navigate('/org/create-batch', { replace: true });
      } else if (!serviceType) {
        setState({ status: 'service_type_unset', message: result.message });
      }
      updateUserProfile(result.profile);
    } catch (error) {
      if (mounted.current) setState({ status: 'error', message: getApiError(error, error?.message) });
    } finally {
      busy.current = false;
    }
  };

  useEffect(() => {
    if (!ready) check();
    // Only a change in readiness starts a check; failures wait for the user to retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return ready && !redirecting ? <Outlet /> : <BatchIndustryStatus {...state} onRetry={check} />;
};
