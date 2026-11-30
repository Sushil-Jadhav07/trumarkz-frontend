import { useApp } from '@/context/AppContext';

// Why unfinished batch details are gone, on the first step the user lands on.
export const DraftNotice = ({ className = '' }) => {
  const { draftNotice, dismissDraftNotice } = useApp();
  if (!draftNotice) return null;
  return (
    <div role="status" className={`flex items-start justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 font-inter ${className}`}>
      <span>{draftNotice}</span>
      <button type="button" onClick={dismissDraftNotice} className="shrink-0 font-semibold underline">Dismiss</button>
    </div>
  );
};

export default DraftNotice;
