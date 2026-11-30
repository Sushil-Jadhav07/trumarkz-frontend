// What happens to the human wizard's draft (selected checks, uploaded file or documents) once the saved
// profile industry has been resolved.
import { isSameBatchIndustry } from './industry.js';

// Uploaded to the wizard but not (completely) created on the server yet.
export const isUnsentDraft = (batchData) => !!batchData && !batchData.uploadResponse && !!(batchData.file || batchData.ocrDraft);

const names = (industries) => industries.map((industry) => industry.name).join(', ');

// current / next: selected industries (each with ownerId; names are the backend's batch_industry_type).
// selectedChecks: how many checks are selected. newBatch: the user clicked New Batch.
// -> changed      the industry or account differs from the draft's
//    reset        discard the draft (it no longer fits, or a New Batch follows one that was sent)
//    offerResume  New Batch while an unsent draft still fits: ask, never discard silently
//    lost         set when this account's unsent draft or selected checks are discarded, to tell the user
export const planHumanDraft = ({ current, next, batchData, selectedChecks = 0, newBatch = false }) => {
  const changed = !isSameBatchIndustry(current, next);
  const unsent = isUnsentDraft(batchData);
  const sameAccount = Array.isArray(current) && current.length > 0 && current.every((industry) => industry.ownerId === next[0]?.ownerId);
  return {
    changed,
    reset: changed || (newBatch && !!batchData && !unsent),
    offerResume: !changed && newBatch && unsent,
    lost: changed && sameAccount && (unsent || selectedChecks > 0)
      // created: the batch already exists on the server and only its reviewed details are unfinished
      ? { upload: unsent, created: unsent && !!batchData.ocrSubmission?.response, name: (unsent && batchData.batchName) || '', from: names(current), to: names(next) }
      : null,
  };
};
