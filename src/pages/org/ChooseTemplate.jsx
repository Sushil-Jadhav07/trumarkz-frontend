import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { StepFooter } from '@/components/shared/StepFooter';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { StepWizard } from '@/components/ui/StepWizard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { CreatedBatchLock } from '@/components/shared/CreatedBatchLock';
import { TemplatePicker, templateBadge } from '@/components/shared/TemplatePicker';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useHumanTemplates } from '@/hooks/useHumanTemplates';
import { HUMAN_VERIFICATION_STEPS, HUMAN_VERIFICATION_STEP_META, HUMAN_VERIFICATION_STEP_ROUTES } from '@/data/humanVerificationFlow';
import { ORG_DEFAULT_CHOICE, resolveTemplateChoice, templateChoiceOf } from '@/utils/humanTemplates';

const badge = templateBadge;

// Step 3: which template the batch uses.
export const ChooseTemplate = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { selectedVerifications, templateChoice, setTemplateChoice, batchData, setBatchData } = useApp();
  const templates = useHumanTemplates(user?.id);
  // Both decided on arrival, so the page does not swap views while it is leaving.
  const [created] = useState(() => (batchData?.ocrSubmission?.response && !batchData.uploadResponse ? batchData : null));
  const [needsChecks] = useState(() => !created && selectedVerifications.length === 0);
  // A choice waiting for the user to accept that reviewed details will be cleared.
  const [pending, setPending] = useState(null);

  useEffect(() => {
    if (needsChecks) navigate('/org/verifications', { replace: true });
  }, [needsChecks, navigate]);

  const choice = templateChoice?.ownerId === user?.id ? templateChoice : null;
  const resolved = templates.status === 'ok' ? resolveTemplateChoice(templates.options, choice) : null;
  const selected = resolved?.option || null;
  const reviewed = batchData?.ocrDraft && !batchData.uploadResponse && !batchData.ocrSubmission?.response ? batchData : null;

  // Reviewed document details were checked against the previous template.
  const clearsReview = (option) => !!reviewed && reviewed.source?.templateLabel !== option.label;
  const apply = (option, { next } = {}) => {
    setTemplateChoice(templateChoiceOf(option, user.id));
    if (clearsReview(option)) setBatchData(null);
    if (next) navigate('/org/data');
  };
  const choose = (option, options) => {
    if (clearsReview(option)) setPending({ option, ...options });
    else apply(option, options);
  };

  if (needsChecks) return <AuthLayout title="Create batch" />;

  return (
    <AuthLayout title="Create batch" footer={created ? null : <StepFooter onBack={() => navigate('/org/permissions')} onNext={() => choose(selected, { next: true })} nextDisabled={!selected} />}>
      <div className="w-full mx-auto lg:max-w-none">
        <StepWizard steps={HUMAN_VERIFICATION_STEPS} currentStep={HUMAN_VERIFICATION_STEP_META.template.currentStep} stepRoutes={HUMAN_VERIFICATION_STEP_ROUTES} variant="numbered" />
        <span className={badge}>{HUMAN_VERIFICATION_STEP_META.template.label}</span>
        <h1 className="mt-1 font-sora text-[22px] font-bold leading-7 text-brand-dark">Choose a template</h1>
        <p className="font-inter text-[13px] text-slate-500">Select how your verification certificates will look.</p>

        {created ? <CreatedBatchLock batchName={created.batchName} /> : (
          <>
            {resolved?.status === 'missing' && (
              <div role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 font-inter text-sm text-amber-800">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>The template “{choice?.name || choice?.label || 'Standard template'}” is no longer available. Choose another to continue.</span>
              </div>
            )}

            {templates.status === 'loading' && <div className="mt-4"><LoadingSkeleton variant="cards" rows={2} label="Loading templates" /></div>}

            {templates.status === 'error' && (
              <div role="alert" className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <p className="font-sora text-base font-semibold text-amber-900">Templates couldn’t be loaded</p>
                <p className="mt-1 font-inter text-sm text-amber-800">{templates.message || 'Please try again.'} You can also continue without naming a template; the batch then uses your organization’s default.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" icon={RefreshCw} onClick={templates.retry}>Retry</Button>
                  <Button size="sm" variant="outline" onClick={() => choose(ORG_DEFAULT_CHOICE, { next: true })}>Continue with your organization’s default</Button>
                </div>
              </div>
            )}

            {templates.status === 'ok' && <TemplatePicker orgId={user?.id} options={templates.options} selected={selected} onChoose={(option) => choose(option)} />}
          </>
        )}
      </div>

      {pending && (
        <Modal isOpen onClose={() => setPending(null)} title="Change template?" size="md">
          <p className="font-inter text-sm leading-6 text-brand-dark">
            You reviewed the details of {reviewed?.recordCount} document{reviewed?.recordCount === 1 ? '' : 's'} with {reviewed?.templateName ? `“${reviewed.templateName}”` : 'the previous template'}. Changing to “{pending.option.name}” clears those reviewed details.
          </p>
          <p className="mt-2 font-inter text-sm leading-6 text-gray-600">Your documents, photos, and assigned Gender and Nationality are kept. You’ll review the details again after the Data step.</p>
          <Modal.Footer className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setPending(null)}>Keep current template</Button>
            <Button onClick={() => { const { option, next } = pending; setPending(null); apply(option, { next }); }}>Change template</Button>
          </Modal.Footer>
        </Modal>
      )}
    </AuthLayout>
  );
};

export default ChooseTemplate;
