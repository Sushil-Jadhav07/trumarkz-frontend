import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Eye, Info, RefreshCw } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { StepWizard } from '@/components/ui/StepWizard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { CreatedBatchLock } from '@/components/shared/CreatedBatchLock';
import { TemplatePreview } from '@/components/shared/TemplatePreview';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useHumanTemplates } from '@/hooks/useHumanTemplates';
import { HUMAN_VERIFICATION_STEPS, HUMAN_VERIFICATION_STEP_META, HUMAN_VERIFICATION_STEP_ROUTES } from '@/data/humanVerificationFlow';
import { ORG_DEFAULT_CHOICE, resolveTemplateChoice, templateChoiceOf } from '@/utils/humanTemplates';

const hasImage = (option) => !!(option?.config?.image_url || option?.config?.image_updated_at);
const badge = 'inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 font-inter text-xs font-medium text-brand-blue';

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
  const [preview, setPreview] = useState(null);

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
    <AuthLayout title="Create batch">
      <div className="mx-auto w-full max-w-[1120px]">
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

            {templates.status === 'ok' && (
              <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
                <section className="rounded-2xl border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-sora text-sm font-semibold text-brand-dark">Available templates</h2>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-inter text-xs text-slate-600">{templates.options.length} template{templates.options.length === 1 ? '' : 's'}</span>
                  </div>
                  <div role="radiogroup" aria-label="Template" className="mt-2.5 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
                    {templates.options.map((option) => {
                      const on = selected?.label === option.label;
                      return (
                        <div key={option.id} className={clsx('relative flex flex-col rounded-xl border p-2.5 transition-colors', on ? 'border-brand-blue bg-blue-50/40 ring-1 ring-brand-blue/30' : 'border-slate-200 bg-white hover:border-blue-300')}>
                          <button type="button" role="radio" aria-checked={on} onClick={() => choose(option)} className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
                            <span aria-hidden="true" className={clsx('mb-1.5 flex h-4 w-4 items-center justify-center self-end rounded-full border', on ? 'border-brand-blue bg-brand-blue text-white' : 'border-slate-300 bg-white')}>
                              {on && <Check size={10} strokeWidth={3} />}
                            </span>
                            {/* The height follows the window; the whole image is fitted inside it. */}
                            <TemplatePreview orgId={user?.id} option={option} className="h-[clamp(110px,calc(100dvh-570px),250px)] w-full bg-white" />
                            <span className={clsx('mt-2 flex flex-wrap items-center gap-2', hasImage(option) && 'pr-20')}>
                              <span className="font-sora text-[13px] font-semibold text-brand-dark [overflow-wrap:anywhere]">{option.name}</span>
                              {option.isDefault && <span className={badge}>Default</span>}
                            </span>
                            {!option.config && <span className="mt-0.5 font-inter text-xs text-slate-500">The built-in certificate layout</span>}
                          </button>
                          {hasImage(option) && (
                            <button type="button" onClick={() => setPreview(option)} aria-label={`Preview ${option.name}`} className="absolute bottom-3 right-2.5 inline-flex items-center gap-1.5 font-inter text-xs font-semibold text-brand-blue hover:underline"><Eye size={14} /> Preview</button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="mt-2.5 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 font-inter text-xs text-slate-600"><Info size={14} className="shrink-0 text-brand-blue" /> Your template applies to all records in this batch.</p>
                </section>

                <aside className="rounded-2xl border border-slate-200 bg-white p-3" aria-label="Selected template">
                  <h2 className="font-sora text-sm font-semibold text-brand-dark">Selected template</h2>
                  {selected ? (
                    <>
                      <TemplatePreview orgId={user?.id} option={selected} className="mt-2.5 h-[clamp(140px,calc(100dvh-545px),310px)] w-full" />
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <p className="font-sora text-sm font-semibold text-brand-dark [overflow-wrap:anywhere]">{selected.name}</p>
                        <span className={badge}>Selected</span>
                      </div>
                      <p className="mt-0.5 font-inter text-xs text-slate-500">You can change this before uploading data.</p>
                    </>
                  ) : <p className="mt-2 font-inter text-sm text-slate-500">No template selected.</p>}
                </aside>
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-2">
              <Button variant="outline" onClick={() => navigate('/org/permissions')}><ArrowLeft size={16} /> Back to Permissions</Button>
              <Button disabled={!selected} onClick={() => choose(selected, { next: true })}>Continue to Data <ArrowRight size={16} /></Button>
            </div>
          </>
        )}
      </div>

      {preview && (
        <Modal isOpen onClose={() => setPreview(null)} title={preview.name} size="xl" bodyClassName="!p-4">
          <TemplatePreview orgId={user?.id} option={preview} fitScreen className="min-h-[200px] w-full" />
        </Modal>
      )}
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
