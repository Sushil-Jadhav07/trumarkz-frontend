import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';

// `variant="numbered"`: a bordered bar with numbered labels and no percentage (the Human batch steps).
export const StepWizard = ({ steps, currentStep, stepRoutes, variant }) => {
  const numbered = variant === 'numbered';
  const navigate   = useNavigate();
  const safeTotal  = Math.max(steps.length - 1, 1);
  const progress   = steps.length > 1 ? (currentStep / safeTotal) * 100 : 100;
  // On a narrow screen the numbered bar scrolls sideways: bring the current step into view.
  const bar = useRef(null);
  useEffect(() => {
    const box = bar.current;
    const active = box?.querySelector('[aria-current=step]');
    if (numbered && active) box.scrollLeft = active.offsetLeft - (box.clientWidth - active.offsetWidth) / 2;
  }, [numbered, currentStep]);

  const handleStepClick = (index) => {
    if (index >= currentStep) return;           // only completed steps
    if (!stepRoutes?.[index]) return;           // no route defined
    navigate(stepRoutes[index]);
  };

  return (
    <div ref={bar} className={clsx(
      'relative overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
      numbered ? 'mb-3 rounded-2xl border border-slate-200 bg-white' : 'mb-6 pb-1'
    )}>
      <div className={clsx('min-w-max', numbered ? 'px-4 py-2' : 'px-2 py-2 sm:px-3')}>
        {!numbered && (
          <div className="mb-2 flex items-center justify-end gap-3 px-1">
            <p className="font-inter text-[11px] font-semibold text-brand-blue">
              {Math.round(progress)}%
            </p>
          </div>
        )}

        {/* Connector segments sit between each circle as flex siblings, so they
            always span exactly circle-center to circle-center — no guessing
            pixel offsets for where the outer circles land. */}
        <div className="flex items-start">
          {steps.map((step, index) => {
            const isActive     = index === currentStep;
            const isCompleted  = index < currentStep;
            const isClickable  = isCompleted && !!stepRoutes?.[index];
            const isLineFilled = index < currentStep;

            return (
              <React.Fragment key={step}>
                <div
                  className={clsx(
                    'flex shrink-0 flex-col items-center text-center px-1',
                    isClickable && 'group'
                  )}
                  onClick={() => handleStepClick(index)}
                  aria-current={isActive ? 'step' : undefined}
                  style={{ cursor: isClickable ? 'pointer' : 'default' }}
                >
                  <motion.div
                    animate={{
                      backgroundColor: isActive ? '#2563EB' : isCompleted ? '#2563EB' : '#FFFFFF',
                      borderColor: isActive || isCompleted ? '#2563EB' : '#CBD5E1',
                      color: '#FFFFFF',
                      scale: isActive ? 1.03 : 1,
                    }}
                    whileHover={isClickable ? { scale: 1.12, boxShadow: '0 0 0 4px rgba(37,99,235,0.18)' } : {}}
                    transition={{ duration: 0.2 }}
                    className={clsx('relative z-10 flex shrink-0 items-center justify-center rounded-full border bg-white font-semibold font-sora', numbered ? 'h-7 w-7 text-xs' : 'h-8 w-8 text-sm sm:h-9 sm:w-9')}
                  >
                    {isCompleted ? (
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <span className={clsx(!isActive && !isCompleted && 'text-slate-400')}>{index + 1}</span>
                    )}
                  </motion.div>

                  <span
                    className={clsx(
                      numbered ? 'mt-1.5' : 'mt-2', 'font-medium font-inter leading-tight',
                      numbered ? 'whitespace-nowrap text-xs' : 'max-w-[88px] text-xs sm:max-w-[104px] sm:text-[13px]',
                      isActive    ? 'text-brand-blue' :
                      isCompleted ? 'text-slate-700 group-hover:text-brand-blue transition-colors' :
                                    'text-slate-400'
                    )}
                  >
                    {numbered ? `${index + 1}. ${step}` : step}
                  </span>
                </div>

                {index < steps.length - 1 && (
                  <motion.div
                    className={clsx('mt-4 min-w-[24px] flex-1 rounded-full', numbered ? '!mt-3.5 h-0.5' : 'h-[3px] sm:mt-[18px]')}
                    animate={{ backgroundColor: isLineFilled ? '#2563EB' : '#E2E8F0' }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                  />
                )}
              </React.Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default StepWizard;
