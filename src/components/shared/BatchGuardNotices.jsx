import { useNavigate } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { describeBatchChange } from '@/utils/batchGuard';

// What a step shows when the pre-submission check stops it. `createdAlready`: part of the batch is on
// the server from an earlier attempt.
export const BatchGuardNotices = ({ guard, onRetry, busy = false, createdAlready = false }) => {
  const navigate = useNavigate();
  const { change, checkFailed } = guard;
  // New Batch reads the profile again and opens the right step. Another account needs a fresh start:
  // a full load replaces everything the previous account had in memory.
  const leave = () => {
    if (change.type === 'account') window.location.assign('/dashboard');
    else navigate('/org/create-batch');
  };

  return (
    <>
      {checkFailed && (
        <div role="alert" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="font-inter text-xs leading-5 text-amber-800">We couldn’t check your account, so nothing was sent. Your work on this page is kept.</p>
          <Button variant="outline" size="sm" className="mt-2" icon={RefreshCw} disabled={busy} onClick={onRetry}>Retry</Button>
        </div>
      )}
      {change && (
        <Modal isOpen onClose={leave} title="Submission stopped" size="md">
          <p className="font-inter text-sm leading-6 text-brand-dark">{describeBatchChange(change)}</p>
          <p className="mt-2 font-inter text-sm leading-6 text-gray-600">
            {createdAlready
              ? `Nothing more was sent. This batch was already created, but not all of its details are saved. Check it in Batches${change.type === 'account' ? ' under the account that created it' : ''}.`
              : 'Nothing was sent.'}
          </p>
          <Modal.Footer className="flex justify-end">
            <Button variant="primary" size="md" icon={ArrowRight} onClick={leave}>Continue</Button>
          </Modal.Footer>
        </Modal>
      )}
    </>
  );
};

export default BatchGuardNotices;
