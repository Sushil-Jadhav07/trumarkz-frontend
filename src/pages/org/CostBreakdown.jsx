import { LoadingSkeleton } from '@/components/shared/LoadingSkeleton';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckSquare, ReceiptText, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { StepWizard } from '@/components/ui/StepWizard';
import { useApp } from '@/context/AppContext';
import { HUMAN_VERIFICATION_STEPS, HUMAN_VERIFICATION_STEP_META, HUMAN_VERIFICATION_STEP_ROUTES } from '@/data/humanVerificationFlow';
import { verificationAPI, getApiError } from '@/services/api';
import { getIndustryTypeList } from '@/utils/verificationFlow';
import { submitOcrDraft } from '@/utils/ocrSubmission';
import { BulkHumanResolvedUsers } from '@/components/shared/BulkHumanResolvedUsers';
import { validateHumanExcelEmails } from '@/utils/humanEmail';
import { validateHumanExcelPhones, humanPhoneBackendMessage } from '@/utils/humanPhone';
import { uploadErrorText } from '@/utils/uploadErrors';
import { useBatchGuard } from '@/hooks/useBatchGuard';
import { isReadyForCosting } from '@/utils/uploadDraft';
import { BatchGuardNotices } from '@/components/shared/BatchGuardNotices';

const formatCurrency = (value) => `₹${Number(value).toLocaleString('en-IN')}`;

// Default certificate design used since the template-picker step was removed
// from this flow — matches CERTIFICATE_TEMPLATES[0] in CertificatePreview.jsx.
const DEFAULT_HUMAN_TEMPLATE = 'classic-blue';

export const CostBreakdown = () => {
  const navigate = useNavigate();
  const {
    batchEntityType,
    selectedIndustry,
    selectedVerifications,
    setSelectedVerifications,
    selectedPermission: storedPermission,
    humanPermission,
    batchData,
    setBatchData,
    uploadDraft,
    templateChoice,
    finishHumanDraft,
  } = useApp();
  const selectedPermission = batchEntityType === 'product' || batchEntityType === 'warranty' ? storedPermission : humanPermission ?? storedPermission;
  const [agreed,      setAgreed]      = useState(Boolean(batchData?.costConfirmed));
  const [allTypes,    setAllTypes]    = useState([]);
  const [typesLoading, setTypesLoading] = useState(true);
  const [submitting,  setSubmitting]  = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const guard = useBatchGuard({ userId: selectedIndustry?.[0]?.ownerId, flow: 'human', industry: selectedIndustry?.[0]?.name });
  // Created on the server by an earlier attempt, with details still to be saved.
  const partlyCreated = !!batchData?.ocrSubmission?.response && !batchData?.uploadResponse;
  useEffect(() => { setPhoneError(''); }, [selectedPermission, batchData?.file]);

  // Decided once, on arrival: Costing needs a batch prepared from what the Data step holds now.
  const [readyOnArrival] = useState(() => isReadyForCosting({
    batchData, draft: uploadDraft, templateLabel: templateChoice?.label, permission: selectedPermission,
  }));
  useEffect(() => {
    if (readyOnArrival) return;
    toast.error(batchData ? 'Your data or template changed. Continue from the Data step again.' : 'Upload your data first');
    navigate('/org/data', { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Stable string key to avoid infinite refetch from object reference changes
  const industryKey = (() => {
    if (!selectedIndustry) return '';
    const list = Array.isArray(selectedIndustry) ? selectedIndustry : [selectedIndustry];
    return list.map((ind) => ind?.name).filter(Boolean).sort().join(',');
  })();

  // Fetch verification types to look up name + price by UUID
  const fetchTypes = useCallback(async () => {
    setTypesLoading(true);
    try {
      const names = industryKey ? industryKey.split(',') : [];
      const { data } = await verificationAPI.getVerificationTypes({
        category:      batchEntityType || 'human',
        industry_type: names.length > 0 ? names : undefined,
      });
      const list = Array.isArray(data) ? data : (data?.verification_types || data?.types || data?.items || []);
      setAllTypes(list);
    } catch (err) {
      toast.error(getApiError(err, 'Failed to load verification type details'));
    } finally {
      setTypesLoading(false);
    }
  }, [batchEntityType, industryKey]);

  useEffect(() => { fetchTypes(); }, [fetchTypes]);

  const selectedChecks = useMemo(
    () => selectedVerifications.map((id) => allTypes.find((t) => t.id === id)).filter(Boolean),
    [selectedVerifications, allTypes]
  );

  const recordCount = batchData?.recordCount || 0;
  const totalCost   = selectedChecks.reduce((sum, item) => sum + ((item.price || 0) * recordCount), 0);

  const handleContinue = async () => {
    if (!agreed || typesLoading || selectedChecks.length === 0 || submitting) {
      toast.error('Confirm the total cost before continuing');
      return;
    }

    setBatchData((current) => ({
      ...(current || {}),
      costConfirmed: true,
    }));

    // A fully submitted batch is reused if the user returns to costing.
    if (batchData?.uploadResponse) {
      navigate('/org/batch-status');
      return;
    }

    if (!(batchData?.file || batchData?.ocrDraft)) {
      toast.error('Upload the completed Excel file again');
      navigate('/org/data');
      return;
    }

    // A check that is no longer offered must not be sent along unseen.
    if (!partlyCreated && selectedChecks.length !== selectedVerifications.length) {
      setSelectedVerifications(selectedChecks.map((item) => item.id));
      toast.error('Some selected checks are no longer available. Please review your checks.');
      navigate('/org/verifications');
      return;
    }

    setSubmitting(true);
    try {
      // Every request that creates something first re-reads the account.
      const checked = guard.protect(verificationAPI, ['bulkUpload', 'bulkUploadDocuments', 'uploadOcrPhoto', 'uploadHumanDocument']);
      if (partlyCreated) await guard.verify();
      if (batchData.ocrDraft) {
        const saved = batchData.ocrSubmission || {};
        const progress = {
          response: saved.response || null,
          completedIds: [...(saved.completedIds || [])],
          photoSavedIds: [...(saved.photoSavedIds || [])],
          savedAttachments: { ...(saved.savedAttachments || {}) },
        };
        const data = await submitOcrDraft({
          draft: batchData.ocrDraft, batchName: batchData.batchName.trim(),
          options: {
            batchType: 'human', industryType: getIndustryTypeList(selectedIndustry),
            verificationTypes: selectedVerifications.join(','),
            credentialVisibility: selectedPermission || 'private',
            schemaName: batchData.schemaName,
          },
          api: checked, progress,
          checkpoint: (state) => setBatchData((current) => ({
            ...current,
            ocrSubmission: { ...state, completedIds: [...state.completedIds],
              photoSavedIds: [...state.photoSavedIds], savedAttachments: { ...state.savedAttachments } },
          })),
        });
        const savedCount = data.successful_users.length;
        const skippedCount = batchData.ocrDraft.records.length - savedCount;
        setBatchData((current) => ({ ...current, uploadResponse: data, recordCount: savedCount, selectedHumanTemplate: DEFAULT_HUMAN_TEMPLATE }));
        setSelectedVerifications([]); // sent: the next batch starts clean, also after a reload
        finishHumanDraft();
        toast.success(skippedCount > 0
          ? `${savedCount} records saved, ${skippedCount} documents skipped. See Batch Status for details.`
          : 'Batch created and reviewed documents saved');
        return;
      }
      const workbook = XLSX.read(await batchData.file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 });
      validateHumanExcelEmails(rows, selectedPermission);
      validateHumanExcelPhones(rows, selectedPermission, { phoneColumns: batchData.phoneColumns || [], batchType: batchEntityType || 'human' });
      const { data } = await checked.bulkUpload(
        batchData.file,
        batchData.batchName.trim(),
        batchData.description || '',
        {
          industryType: getIndustryTypeList(selectedIndustry),
          verificationTypes: selectedVerifications.join(','),
          credentialVisibility: selectedPermission || 'private',
          schemaName: batchData.schemaName,
        }
      );

      // bulkUpload returns 200 even when every row was skipped (duplicate
      // email, missing required field, etc.) — total_uploaded === 0 there
      // means no user, and no real batch content, actually got created, so
      // a blind "Batch created successfully" would be actively misleading.
      const totalUploaded = data?.total_uploaded ?? (data?.successful_users?.length || 0);
      const totalSkipped = data?.total_skipped ?? (data?.skipped_users?.length || 0);
      const skippedUsers = data?.skipped_users || [];

      if (totalUploaded === 0) {
        // Deliberately NOT storing uploadResponse here — nothing was
        // actually created, so the top-of-function "already uploaded" guard
        // must not short-circuit a retry after the user fixes the file.
        const reasons = [...new Set([...skippedUsers.map((s) => s.reason), ...(data?.errors || []).map((row) => row.error)].filter(Boolean))];
        toast.error(
          reasons.length > 0
            ? `No users were added — ${reasons.join('; ')}`
            : `No users were added — all ${totalSkipped} row(s) were skipped`,
          { duration: 8000 }
        );
        return;
      }

      setBatchData((current) => ({
        ...(current || {}),
        selectedHumanTemplate: DEFAULT_HUMAN_TEMPLATE,
        uploadResponse: data,
      }));
      setSelectedVerifications([]);
      finishHumanDraft();

      if (totalSkipped > 0) {
        toast.success(`${totalUploaded} user${totalUploaded === 1 ? '' : 's'} created, ${totalSkipped} skipped — see Batch Status for details`);
      } else {
        toast.success('Batch created successfully');
      }
    } catch (error) {
      if (guard.handle(error)) return;
      const phoneMessage = humanPhoneBackendMessage(error);
      setPhoneError(phoneMessage);
      toast.error(phoneMessage || `${error?.holder ? `${error.holder}: ` : ''}${getApiError(error, error?.message || 'Failed to create batch')}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (batchData?.uploadResponse) return (
    <AuthLayout title="Batch Created">
      <Card className="space-y-4 p-5">
        <PageHeader title="Batch upload complete" subtitle={`${batchData.uploadResponse.total_uploaded ?? 0} users saved. Values below are confirmed by the server.`} />
        <BulkHumanResolvedUsers users={batchData.uploadResponse.successful_users || []} />
        {(batchData.uploadResponse.skipped_users || []).map((row, index) => <p key={`skip-${index}`} className="text-sm text-amber-700">{uploadErrorText(row).replace(/phone_number/g, 'Phone Number')}</p>)}
        {(batchData.uploadResponse.errors || []).map((row, index) => <p key={`error-${index}`} className="text-sm text-red-600">{uploadErrorText(row).replace(/phone_number/g, 'Phone Number')}</p>)}
        <Button onClick={() => navigate('/org/batch-status')} icon={ArrowRight}>View Batch Status</Button>
      </Card>
    </AuthLayout>
  );

  if (!readyOnArrival) return <AuthLayout title="Costing" />;

  return (
    <AuthLayout title="Costing">
      <div className="mx-auto w-full max-w-[1380px]">
        <StepWizard
          steps={HUMAN_VERIFICATION_STEPS}
          currentStep={HUMAN_VERIFICATION_STEP_META.cost.currentStep}
          stepRoutes={HUMAN_VERIFICATION_STEP_ROUTES}
          variant="numbered"
        />

        <section className="mt-4">
          <PageHeader
            title="Total Cost Breakdown"
            subtitle="Cost based on the uploaded users and selected checks."
          />
        </section>

        <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <Card className="border border-blue-100 p-5 shadow-[0_16px_40px_-36px_rgba(37,99,235,0.28)]">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-brand-blue">
                <ReceiptText size={18} />
              </div>
              <h3 className="font-sora text-lg font-semibold text-slate-950">Cost Summary</h3>
            </div>

            <div className="mt-5 space-y-3">
              {typesLoading ? (
                <LoadingSkeleton variant="list" label="Loading cost details" rows={3}/>
              ) : selectedChecks.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400 font-inter">
                  No verification checks selected. Go back and select checks.
                </p>
              ) : (
                selectedChecks.map((item) => (
                  <div key={item.id} className="flex items-center justify-between rounded-2xl border border-slate-100 px-4 py-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900">{item.name}</p>
                      <p className="mt-1 text-xs text-slate-400">
                        {formatCurrency(item.price)} × {recordCount} {recordCount === 1 ? 'user' : 'users'}
                      </p>
                    </div>
                    <p className="font-sora text-xl font-semibold text-slate-950">
                      {formatCurrency((item.price || 0) * recordCount)}
                    </p>
                  </div>
                ))
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-end justify-between gap-4 rounded-2xl bg-blue-50 px-4 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-500/70">Total cost</p>
                <p className="mt-2 font-sora text-3xl font-semibold text-brand-blue">{formatCurrency(totalCost)}</p>
              </div>

              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-white px-3 py-1.5 text-sm font-medium text-brand-blue">
                  {selectedChecks.length} Checks
                </span>
                <span className="rounded-full bg-white px-3 py-1.5 text-sm font-medium text-slate-700">
                  {recordCount} Users
                </span>
              </div>
            </div>
          </Card>

          <Card className="border border-blue-100 p-5 shadow-[0_16px_40px_-36px_rgba(37,99,235,0.28)]">
            <label className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-4">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(event) => setAgreed(event.target.checked)}
                className="mt-1 rounded border-slate-300 text-brand-blue focus:ring-brand-blue"
              />
              <span className="text-sm leading-6 text-slate-700">
                I agree to this verification cost.
              </span>
            </label>

            <div className="mt-4 rounded-2xl bg-blue-50 px-4 py-4">
              <div className="flex items-center gap-2 text-sm text-brand-blue">
                <CheckSquare size={16} />
                <span className="font-medium">Ready to create batch</span>
              </div>
              <p className="mt-2 text-xs leading-5 text-slate-500">
                Continuing creates the batch using the default certificate design.
              </p>
            </div>

            <div className="mt-5">
              {phoneError && <p role="alert" className="mb-3 text-sm text-red-600">{phoneError}</p>}
              <BatchGuardNotices guard={guard} onRetry={handleContinue} busy={submitting} createdAlready={partlyCreated} />
              {batchData?.ocrDraft && !batchData?.ocrSubmission?.response && <Button
                variant="outline" className="mb-3 w-full" disabled={submitting}
                onClick={() => navigate('/org/data')}
              >Edit documents &amp; assignments</Button>}
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={handleContinue}
                icon={ArrowRight}
                disabled={!agreed || typesLoading || selectedChecks.length === 0 || recordCount <= 0 || submitting}
              >
                {submitting ? 'Saving Batch...' : batchData?.ocrSubmission?.response ? 'Retry Submission' : 'Create Batch'}
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </AuthLayout>
  );
};

export default CostBreakdown;
