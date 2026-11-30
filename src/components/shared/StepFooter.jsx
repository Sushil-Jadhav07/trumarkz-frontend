import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';

// The buttons of every batch step, passed to AuthLayout's `footer`, so their size, order and
// position are the same on all of them. `hint` says why the next button is disabled.
export const StepFooter = ({ onBack, backDisabled, onNext, nextDisabled, nextLabel = 'Continue', nextIcon = ArrowRight, hint }) => (
  <>
    {hint && <p className="self-center font-inter text-[13px] text-slate-500 sm:mr-auto">{hint}</p>}
    {onBack && (
      <Button variant="outline" size="sm" className="w-full sm:w-auto" disabled={backDisabled} onClick={onBack}>
        Back
      </Button>
    )}
    {onNext && (
      <Button size="sm" className="w-full sm:w-auto" disabled={nextDisabled} icon={nextIcon} onClick={onNext}>
        {nextLabel}
      </Button>
    )}
  </>
);

export default StepFooter;
