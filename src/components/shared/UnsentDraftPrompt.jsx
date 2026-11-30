import { ArrowRight, FileClock } from 'lucide-react';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';

// Shown by New Batch when an upload was never sent. Nothing is discarded unless the user chooses to.
export const UnsentDraftPrompt = ({ draft, onResume, onDiscard }) => {
  const count = draft.recordCount || 0;
  // The documents were already turned into a batch on the server, but the reviewed details were not all saved.
  const { partlyCreated } = draft;
  return (
    <AuthLayout title="Create Batch">
      <div role="alert" className="mx-auto mt-10 max-w-md rounded-2xl border border-blue-100 bg-white p-6 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-brand-blue"><FileClock size={20} /></div>
        <p className="mt-4 font-sora text-base font-semibold text-brand-dark">{partlyCreated ? 'A batch is not finished' : 'You have an unsent batch'}</p>
        <p className="mt-1.5 font-inter text-sm leading-6 text-gray-600">
          <span className="font-semibold text-brand-dark">{draft.batchName || 'Untitled batch'}</span>
          {count ? ` · ${count} record${count === 1 ? '' : 's'}` : ''}{draft.fileName ? ` · ${draft.fileName}` : ''}.{' '}
          {partlyCreated
            ? 'It was created, but saving your reviewed details did not finish. Resume to finish it; starting a new batch leaves those details unsaved.'
            : 'It has not been created yet. Resume it, or discard it and start again.'}
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Button variant="outline" size="md" onClick={onDiscard}>Discard and start new</Button>
          <Button variant="primary" size="md" icon={ArrowRight} onClick={onResume}>Resume draft</Button>
        </div>
      </div>
    </AuthLayout>
  );
};

export default UnsentDraftPrompt;
