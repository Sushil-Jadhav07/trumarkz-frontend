import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useApp } from '@/context/AppContext';

// Shown on the Template and Data steps once the batch exists on the server but its reviewed details are
// not all saved: changing either step now could not change that batch.
export const CreatedBatchLock = ({ batchName }) => {
  const navigate = useNavigate();
  const { discardHumanDraft } = useApp();
  return (
    <div role="alert" className="mx-auto mt-6 max-w-lg rounded-2xl border border-blue-100 bg-white p-6 text-center">
      <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-brand-blue"><Lock size={20} /></div>
      <p className="mt-4 font-sora text-base font-semibold text-brand-dark">This batch was already created</p>
      <p className="mt-1.5 font-inter text-sm leading-6 text-gray-600">
        <span className="font-semibold text-brand-dark">{batchName || 'Untitled batch'}</span> exists, but not all of its details are saved, so its template and data can no longer change. Finish saving it from Costing, or start a new batch.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-3">
        <Button variant="outline" onClick={() => { discardHumanDraft(); navigate('/org/create-batch'); }}>Start a new batch</Button>
        <Button onClick={() => navigate('/org/costing')}>Go to Costing <ArrowRight size={16} /></Button>
      </div>
    </div>
  );
};

export default CreatedBatchLock;
