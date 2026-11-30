import React, { createContext, useContext, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useOrganizationNotifications } from '@/hooks/useOrganizationNotifications';
import { isConsentPage } from '@/utils/consent';
import { isCertificateAccessPage } from '@/utils/certificateAccess';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import toast from 'react-hot-toast';
import { resolveHumanPermission } from '@/utils/humanPhone';
import { sectorFromIndustry, batchIndustryResolution } from '@/utils/industry';
import { isUnsentDraft, planHumanDraft } from '@/utils/batchDraft';
import { draftSummary, emptyUploadDraft, hasUploadData, restoreUploadDraft, revokeDraftPreviews, storedUploadDraft } from '@/utils/uploadDraft';

const AppContext = createContext(null);
const STORAGE_KEY = 'trumarkz_app_state';

const readStoredState = () => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
};

export const AppProvider = ({ children }) => {
  const persistedState = readStoredState();
  const { user, role, isAuthenticated } = useAuth();
  const { pathname } = useLocation();
  const notificationState = useOrganizationNotifications(isAuthenticated && role === 'organization' && user?.id && !isConsentPage(pathname) && !isCertificateAccessPage(pathname) ? `${user.id}:${user.organizationId || ''}` : null);
  const publicTokenPage = isConsentPage(pathname) || isCertificateAccessPage(pathname) || pathname === '/upload' || pathname.startsWith('/verification/manual/upload/') || pathname.startsWith('/skills/verify/upload/');
  const browserPush = usePushNotifications(isAuthenticated && user?.id && !publicTokenPage ? user.id : null, (payload) => {
    if (role !== 'organization') return;
    const body = typeof payload.notification?.body === 'string' ? payload.notification.body : 'A batch was deleted by the superadmin and is no longer available.';
    toast(`Batch Deleted\n${body}`, { id: payload.messageId ? `push-${payload.messageId}` : undefined });
    notificationState.fetchNotifications(); // Read real persisted history, never fabricate a row.
  });

  const [batchEntityType, setBatchEntityType]   = useState(persistedState.batchEntityType ?? 'human');
  const [selectedIndustry, setSelectedIndustry] = useState(persistedState.selectedIndustry ?? null);
  const [selectedVerifications, setSelectedVerifications] = useState(persistedState.selectedVerifications ?? []);
  const [selectedPermission, setSelectedPermissionState] = useState(persistedState.selectedPermission ?? 'private');
  // Human default comes from this organization unless the operator explicitly
  // chooses another mode. Keep the existing Product/Warranty preference intact.
  const [humanPermissionChoice, setHumanPermissionChoice] = useState(persistedState.humanPermissionChoice ?? null);
  const humanPermission = resolveHumanPermission(humanPermissionChoice?.ownerId === user?.id && user?.id ? humanPermissionChoice.value : undefined, user?.permissionMode);
  const setSelectedPermission = (value) => {
    setSelectedPermissionState(value);
    setHumanPermissionChoice({ ownerId: user?.id, value });
  };
  const [selectedHumanTemplate, setSelectedHumanTemplate] = useState(persistedState.selectedHumanTemplate ?? 'classic-blue');
  const [selectedTemplate, setSelectedTemplate] = useState(null);
  const [selectedFields, setSelectedFields] = useState([]);
  const [batchData, setBatchData] = useState(null);
  // The chosen template and the Data step's input, kept while the user moves between steps.
  const [templateChoice, setTemplateChoice] = useState(persistedState.templateChoice ?? null);
  const [uploadDraft, setUploadDraft] = useState(() => restoreUploadDraft(persistedState.uploadDraft));
  const [credentialData, setCredentialData] = useState(null);
  const [currentRecord, setCurrentRecord] = useState(null);
  const [cartDocuments, setCartDocuments] = useState([]);

  // Which user and batch industry the wizard was checked against. Kept in memory only, so a reload
  // checks the profile again.
  const [humanIndustryResolution, setHumanIndustryResolution] = useState(null);
  // Why a draft or selection is gone, shown on a wizard's first step to the account it is addressed to.
  const [notice, setNotice] = useState(null);
  const draftNotice = notice && notice.ownerId === user?.id ? notice.text : '';
  const dismissDraftNotice = () => setNotice(null);
  const updateUploadDraft = (key, value) => setUploadDraft((current) => {
    const base = current && current.ownerId === user?.id ? current : emptyUploadDraft(user?.id);
    return { ...base, [key]: typeof value === 'function' ? value(base[key]) : value };
  });
  const clearUploadDraft = () => {
    revokeDraftPreviews(uploadDraft);
    setUploadDraft(null);
  };
  // After a successful submission the next batch starts clean; the result stays on screen.
  const finishHumanDraft = () => { clearUploadDraft(); setTemplateChoice(null); };
  // A template belongs to the organization, not the industry, so an industry change keeps it.
  const clearHumanDraft = ({ keepTemplate = false } = {}) => {
    setSelectedVerifications([]);
    setSelectedTemplate(null);
    setSelectedFields([]);
    setBatchData(null);
    clearUploadDraft();
    if (!keepTemplate) setTemplateChoice(null);
  };
  const discardHumanDraft = () => { clearHumanDraft(); dismissDraftNotice(); };
  // The profile may have changed: the wizard checks it again before the next step renders. The draft is
  // kept until that check shows whether it still fits.
  const markHumanIndustryUnresolved = () => setHumanIndustryResolution(null);
  const applyHumanBatchIndustry = ({ industries, userId, newBatch = false }) => {
    const next = industries.map((industry) => ({ ...industry, ownerId: userId }));
    const upload = uploadDraft?.ownerId === userId ? uploadDraft : null;
    const plan = planHumanDraft({ current: selectedIndustry, next, batchData, upload, selectedChecks: selectedVerifications.length, newBatch });
    if (plan.reset) clearHumanDraft({ keepTemplate: plan.changed });
    if (plan.lost) {
      const { upload, created, name, from, to } = plan.lost;
      const title = name ? ` “${name}”` : '';
      const what = created
        ? `Batch${title} was created, but not all of its details were saved; check it in Batches. The unfinished copy here was`
        : upload ? `Your unsent batch${title} was` : 'Your selected checks were';
      setNotice({ ownerId: userId, text: `${what} cleared because your industry changed from ${from} to ${to}.` });
    }
    setSelectedIndustry(next);
    setBatchEntityType('human');
    setHumanIndustryResolution(batchIndustryResolution(userId, next[0]?.name));
    const draft = plan.offerResume
      ? draftSummary({ batchData, draft: upload, templateLabel: templateChoice?.label, permission: humanPermission ?? selectedPermission })
      : null;
    return { ...plan, draft };
  };
  // Product verification flow state
  const [selectedProductSector, setSelectedProductSector] = useState(persistedState.selectedProductSector ?? null);
  const [selectedProductVerifications, setSelectedProductVerifications] = useState(persistedState.selectedProductVerifications ?? []);
  const [selectedProductService, setSelectedProductService] = useState(persistedState.selectedProductService ?? null);
  const [selectedProductTemplate, setSelectedProductTemplate] = useState(persistedState.selectedProductTemplate ?? 'product-classic');
  const [productBatchData, setProductBatchData] = useState(null);
  // The template chosen on the Product / Warranty Template step ({ ownerId, id, label, name }).
  const [productTemplateChoice, setProductTemplateChoice] = useState(persistedState.productTemplateChoice ?? null);

  // Which user and Product industry the Product wizard was checked against. Kept in memory only, so a
  // reload checks the profile again.
  const [productIndustryResolution, setProductIndustryResolution] = useState(null);
  const markProductIndustryUnresolved = () => setProductIndustryResolution(null);
  // Puts the resolved Product industry (with its warranty_support) into the wizard. A new batch starts
  // clean; otherwise a draft is kept while it still fits, and only what depends on a changed industry
  // (or on Warranty no longer being offered) is cleared, with a notice saying why.
  const applyProductIndustry = ({ industry, userId, profile, newBatch = false }) => {
    const next = sectorFromIndustry(industry, userId);
    // A sector saved before owners were recorded is compared by industry only.
    const sameOwner = !!selectedProductSector && (!selectedProductSector.ownerId || selectedProductSector.ownerId === userId);
    const same = sameOwner && selectedProductSector.id === next.id;
    const warrantyOffered = next.warrantySupport === 'required' || next.warrantySupport === 'optional';
    const hadWork = selectedProductVerifications.length > 0 || !!productBatchData;
    let cleared = '';
    if (newBatch) {
      setSelectedProductVerifications([]);
      setSelectedProductService(null);
      setProductBatchData(null);
      setProductTemplateChoice(null);
    } else if (sameOwner && !same) {
      setSelectedProductVerifications([]);
      setProductBatchData(null);
      if (hadWork) cleared = `Your Product industry changed from ${selectedProductSector.title} to ${next.title}, so your selected checks and unsent data were cleared.`;
    }
    if (!newBatch && selectedProductService?.id === 'warranty' && !warrantyOffered) {
      setSelectedProductService(null);
      setProductBatchData(null);
      setProductTemplateChoice(null);
      cleared = cleared || `Warranty isn’t available for ${next.title}, so your Warranty selection was cleared.`;
    }
    if (cleared) setNotice({ ownerId: userId, text: cleared });
    setBatchEntityType('product');
    setSelectedProductSector(next);
    setProductIndustryResolution({ userId, industryType: profile?.industryType, batchIndustryType: profile?.batchIndustryType });
    return { changed: !same, cleared: !!cleared };
  };

  // The account the stored wizard state belongs to.
  const [accountId, setAccountId] = useState(persistedState.accountId ?? null);
  // Another account signed in in this browser: nothing of the previous account's batches carries over.
  useEffect(() => {
    if (!user?.id) return;
    const otherProduct = (!!accountId && accountId !== user.id) || (!!productTemplateChoice?.ownerId && productTemplateChoice.ownerId !== user.id);
    const otherHuman = (Array.isArray(selectedIndustry)
      && selectedIndustry.some((industry) => industry?.ownerId && industry.ownerId !== user.id))
      || [uploadDraft, templateChoice].some((item) => item?.ownerId && item.ownerId !== user.id);
    setAccountId(user.id);
    if (!otherProduct && !otherHuman) return;
    const lost = (otherProduct && (!!productBatchData || selectedProductVerifications.length > 0))
      || (otherHuman && (isUnsentDraft(batchData) || selectedVerifications.length > 0
        || hasUploadData(uploadDraft) || !!uploadDraft?.lostFiles?.length));
    if (otherProduct) {
      setSelectedProductSector(null);
      setSelectedProductVerifications([]);
      setSelectedProductService(null);
      setProductBatchData(null);
      setProductTemplateChoice(null);
      setProductIndustryResolution(null);
    }
    if (otherHuman) {
      clearHumanDraft();
      setSelectedIndustry(null);
      setHumanIndustryResolution(null);
    }
    // Says what happened without showing anything that belonged to the other account.
    setNotice(lost ? { ownerId: user.id, text: 'Unfinished batch details from another account in this browser were cleared.' } : null);
    // Only an account change triggers this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          batchEntityType,
          selectedIndustry,
          selectedVerifications,
          selectedPermission,
          humanPermissionChoice,
          selectedHumanTemplate,
          selectedProductSector,
          selectedProductVerifications,
          selectedProductService,
          selectedProductTemplate,
          accountId,
          templateChoice,
          productTemplateChoice,
          uploadDraft: storedUploadDraft(uploadDraft),
        })
      );
    } catch {
      // Ignore persistence failures.
    }
  }, [batchEntityType, selectedIndustry, selectedVerifications, selectedPermission, humanPermissionChoice, selectedHumanTemplate, selectedProductSector, selectedProductVerifications, selectedProductService, selectedProductTemplate, accountId, templateChoice, productTemplateChoice, uploadDraft]);

  return (
    <AppContext.Provider value={{
      batchEntityType, setBatchEntityType,
      selectedIndustry, setSelectedIndustry,
      humanIndustryResolution, applyHumanBatchIndustry, markHumanIndustryUnresolved, discardHumanDraft,
      draftNotice, dismissDraftNotice,
      selectedVerifications, setSelectedVerifications,
      selectedPermission, setSelectedPermission,
      humanPermission,
      selectedHumanTemplate, setSelectedHumanTemplate,
      selectedTemplate, setSelectedTemplate,
      selectedFields, setSelectedFields,
      batchData, setBatchData,
      templateChoice, setTemplateChoice,
      uploadDraft, updateUploadDraft, finishHumanDraft,
      credentialData, setCredentialData,
      currentRecord, setCurrentRecord,
      cartDocuments, setCartDocuments,
      ...notificationState,
      browserPush,
      selectedProductSector, setSelectedProductSector,
      selectedProductVerifications, setSelectedProductVerifications,
      selectedProductService, setSelectedProductService,
      selectedProductTemplate, setSelectedProductTemplate,
      productBatchData, setProductBatchData,
      productTemplateChoice, setProductTemplateChoice,
      productIndustryResolution, applyProductIndustry, markProductIndustryUnresolved,
    }}>
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => useContext(AppContext);
