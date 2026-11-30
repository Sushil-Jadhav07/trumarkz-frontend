import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { StepFooter } from '@/components/shared/StepFooter';
import { Button } from '@/components/ui/Button';
import { StepWizard } from '@/components/ui/StepWizard';
import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import { TemplatePicker, templateBadge } from '@/components/shared/TemplatePicker';
import { useApp } from '@/context/AppContext';
import { useAuth } from '@/context/AuthContext';
import { useHumanTemplates } from '@/hooks/useHumanTemplates';
import {
  PRODUCT_VERIFICATION_STEPS, PRODUCT_VERIFICATION_STEP_META, PRODUCT_VERIFICATION_STEP_ROUTES,
  WARRANTY_VERIFICATION_STEPS, WARRANTY_VERIFICATION_STEP_META, WARRANTY_VERIFICATION_STEP_ROUTES,
} from '@/data/productVerificationFlow';
import { ORG_DEFAULT_CHOICE, resolveTemplateChoice, templateChoiceOf } from '@/utils/humanTemplates';

// Product and Warranty: which template the batch uses (the step before the data is uploaded).
export const ProductChooseTemplate = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { selectedProductSector, selectedProductService, selectedProductVerifications, productTemplateChoice, setProductTemplateChoice } = useApp();
  const isWarranty = selectedProductService?.id === 'warranty';
  const templates = useHumanTemplates(user?.id, isWarranty ? 'warranty' : 'product');
  // Decided on arrival, so the page does not swap views while it is leaving.
  const [redirect] = useState(() => {
    if (!selectedProductSector || !selectedProductService) return '/org/create-batch';
    if (!isWarranty && selectedProductVerifications.length === 0) return '/org/product/verifications';
    return '';
  });
  useEffect(() => {
    if (redirect) navigate(redirect, { replace: true });
  }, [redirect, navigate]);

  const choice = productTemplateChoice?.ownerId === user?.id ? productTemplateChoice : null;
  const resolved = templates.status === 'ok' ? resolveTemplateChoice(templates.options, choice) : null;
  const selected = resolved?.option || null;
  const apply = (option) => { setProductTemplateChoice(templateChoiceOf(option, user.id)); navigate('/org/product/data'); };

  if (redirect) return <AuthLayout title="Product template" />;

  const steps = isWarranty ? WARRANTY_VERIFICATION_STEPS : PRODUCT_VERIFICATION_STEPS;
  const meta = isWarranty ? WARRANTY_VERIFICATION_STEP_META : PRODUCT_VERIFICATION_STEP_META;
  const routes = isWarranty ? WARRANTY_VERIFICATION_STEP_ROUTES : PRODUCT_VERIFICATION_STEP_ROUTES;

  return (
    <AuthLayout title="Product template" footer={<StepFooter onBack={() => navigate(isWarranty ? '/org/product/service' : '/org/product/verifications')} onNext={() => apply(selected)} nextDisabled={!selected} />}>
      <div className="w-full mx-auto lg:max-w-none">
        <StepWizard steps={steps} currentStep={meta.template.currentStep} stepRoutes={routes} variant="numbered" />
        <span className={templateBadge}>{meta.template.label}</span>
        <h1 className="mt-1 font-sora text-[22px] font-bold leading-7 text-brand-dark">Choose a template</h1>
        <p className="font-inter text-[13px] text-slate-500">Select how your {isWarranty ? 'warranty' : 'product'} certificates will look.</p>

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
              <Button size="sm" variant="outline" onClick={() => apply(ORG_DEFAULT_CHOICE)}>Continue with your organization’s default</Button>
            </div>
          </div>
        )}

        {templates.status === 'ok' && <TemplatePicker orgId={user?.id} options={templates.options} selected={selected} onChoose={(option) => setProductTemplateChoice(templateChoiceOf(option, user.id))} />}
      </div>
    </AuthLayout>
  );
};

export default ProductChooseTemplate;
