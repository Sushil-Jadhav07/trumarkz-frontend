import { useState } from 'react';
import clsx from 'clsx';
import { Check, Eye, Info } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { TemplatePreview } from '@/components/shared/TemplatePreview';

export const templateBadge = 'inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 font-inter text-xs font-medium text-brand-blue';
const hasImage = (option) => !!(option?.config?.image_url || option?.config?.image_updated_at);

// The template cards, the "Selected template" panel and the full-size preview, shared by the Human and
// the Product / Warranty Template steps. `options`: the templates; `selected`: the chosen one;
// `onChoose(option)`: called when a card is picked.
export const TemplatePicker = ({ orgId, options, selected, onChoose }) => {
  const [preview, setPreview] = useState(null);
  return (
    <>
      <div className="mt-3 grid items-start gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <section className="rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-sora text-sm font-semibold text-brand-dark">Available templates</h2>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-inter text-xs text-slate-600">{options.length} template{options.length === 1 ? '' : 's'}</span>
          </div>
          <div role="radiogroup" aria-label="Template" className="mt-2.5 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(200px,1fr))]">
            {options.map((option) => {
              const on = selected?.label === option.label;
              return (
                <div key={option.id} className={clsx('relative flex flex-col rounded-xl border p-2.5 transition-colors', on ? 'border-brand-blue bg-blue-50/40 ring-1 ring-brand-blue/30' : 'border-slate-200 bg-white hover:border-blue-300')}>
                  <button type="button" role="radio" aria-checked={on} onClick={() => onChoose(option)} className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue">
                    <span aria-hidden="true" className={clsx('mb-1.5 flex h-4 w-4 items-center justify-center self-end rounded-full border', on ? 'border-brand-blue bg-brand-blue text-white' : 'border-slate-300 bg-white')}>
                      {on && <Check size={10} strokeWidth={3} />}
                    </span>
                    {/* The height follows the window; the whole image is fitted inside it. */}
                    <TemplatePreview bare orgId={orgId} option={option} className="h-[clamp(110px,calc(100dvh-570px),250px)] w-full" />
                    <span className={clsx('mt-2 flex flex-wrap items-center gap-2', hasImage(option) && 'pr-20')}>
                      <span className="font-sora text-[13px] font-semibold text-brand-dark [overflow-wrap:anywhere]">{option.name}</span>
                      {option.isDefault && <span className={templateBadge}>Default</span>}
                    </span>
                    {!option.config && <span className="mt-0.5 font-inter text-xs text-slate-500">The built-in certificate layout</span>}
                  </button>
                  {hasImage(option) && (
                    <button type="button" onClick={() => setPreview(option)} aria-label={`Preview ${option.name}`} className="absolute bottom-3 right-2.5 inline-flex items-center gap-1.5 font-inter text-xs font-semibold text-brand-blue hover:underline"><Eye size={14} /> Preview</button>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-2.5 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 font-inter text-xs text-slate-600"><Info size={14} className="shrink-0 text-brand-blue" /> Your template applies to all records in this batch.</p>
        </section>

        <aside className="rounded-2xl border border-slate-200 bg-white p-3" aria-label="Selected template">
          <h2 className="font-sora text-sm font-semibold text-brand-dark">Selected template</h2>
          {selected ? (
            <>
              <TemplatePreview bare orgId={orgId} option={selected} className="mt-2.5 h-[clamp(140px,calc(100dvh-545px),310px)] w-full" />
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <p className="font-sora text-sm font-semibold text-brand-dark [overflow-wrap:anywhere]">{selected.name}</p>
                <span className={templateBadge}>Selected</span>
              </div>
              <p className="mt-0.5 font-inter text-xs text-slate-500">You can change this before uploading data.</p>
            </>
          ) : <p className="mt-2 font-inter text-sm text-slate-500">No template selected.</p>}
        </aside>
      </div>

      {preview && (
        <Modal isOpen onClose={() => setPreview(null)} title={preview.name} size="xl" bodyClassName="!p-4">
          <TemplatePreview orgId={orgId} option={preview} fitScreen className="min-h-[200px] w-full" />
        </Modal>
      )}
    </>
  );
};

export default TemplatePicker;
