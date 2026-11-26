import { Calendar, Camera, CheckCircle, ChevronDown, ChevronLeft, ChevronRight, Eye, FileImage, FileText, Plus } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { ImagePickButton } from '@/components/shared/ImagePickButton';
import { OcrNationalitySelect } from '@/components/shared/OcrAssignmentGroups';
import { OCR_GENDERS } from '@/utils/ocrAssignments';
import { dobFromInput, dobToDisplay } from '@/utils/ocrReviewGrid';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const inputClass = (invalid) => `h-10 w-full rounded-lg border bg-white px-3 font-inter text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15 disabled:bg-slate-50 disabled:text-slate-400 ${invalid ? 'border-red-400' : 'border-slate-300'}`;

const STATUS = {
  confirmed: { label: 'Confirmed', className: 'bg-emerald-100 text-emerald-800' },
  needs: { label: 'Needs details', className: 'bg-amber-100 text-amber-800' },
  ready: { label: 'Ready to confirm', className: 'bg-blue-100 text-blue-800' },
};

const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

// DD/MM/YYYY text, plus a calendar button that opens the browser's date picker. Either way the draft keeps YYYY-MM-DD.
const DateField = ({ value, onChange, disabled, ariaLabel, invalid, describedBy }) => (
  <div className="relative">
    <input
      type="text" inputMode="numeric" autoComplete="off" placeholder="DD/MM/YYYY" aria-label={ariaLabel} aria-invalid={invalid || undefined} aria-describedby={describedBy}
      value={dobToDisplay(value)} disabled={disabled} onChange={(event) => onChange(dobFromInput(event.target.value))}
      className={`${inputClass(invalid)} pr-10`}
    />
    <label className={`absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-slate-100'}`} title="Pick a date">
      <Calendar size={16} />
      <input
        type="date" tabIndex={-1} aria-label={`${ariaLabel} calendar`} disabled={disabled} max={today()} value={ISO_DATE.test(String(value || '')) ? value : ''}
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => { try { event.currentTarget.showPicker?.(); } catch { /* the native indicator still opens it */ } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:h-full [&::-webkit-calendar-picker-indicator]:w-full [&::-webkit-calendar-picker-indicator]:cursor-pointer"
      />
    </label>
  </div>
);

const Field = ({ user, field, value, error, busy, onField }) => {
  const label = `${field.label} for ${user.id}`;
  const invalid = !!error;
  const errorId = `ocr-error-${user.id}-${field.key}`;
  const wide = field.key.startsWith('address_line');
  let control;
  if (field.key === 'gender') {
    control = (
      <div className={invalid ? 'rounded-lg ring-2 ring-red-300' : ''}>
        <CustomSelect value={value || ''} disabled={busy} ariaLabel={label} searchable placeholder={value || 'Choose gender'}
          options={[{ value: '', label: 'Not set' }, ...OCR_GENDERS.map((item) => ({ value: item, label: item }))]} onChange={(next) => onField(user.id, field.key, next)} />
      </div>
    );
  } else if (field.key === 'nationality') {
    control = (
      <div className={invalid ? 'rounded-lg ring-2 ring-red-300' : ''}>
        <OcrNationalitySelect value={value || ''} disabled={busy} ariaLabel={label} onChange={(next) => onField(user.id, field.key, next)} />
      </div>
    );
  } else if (field.key === 'dob') {
    control = <DateField value={value} disabled={busy} ariaLabel={label} invalid={invalid} describedBy={invalid ? errorId : undefined} onChange={(next) => onField(user.id, field.key, next)} />;
  } else if (wide) {
    control = (
      <textarea rows={2} aria-label={label} aria-invalid={invalid || undefined} value={value || ''} disabled={busy} onChange={(event) => onField(user.id, field.key, event.target.value)}
        className={`w-full resize-y rounded-lg border bg-white px-3 py-2 font-inter text-sm leading-relaxed text-slate-900 outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15 disabled:bg-slate-50 disabled:text-slate-400 ${invalid ? 'border-red-400' : 'border-slate-300'}`} />
    );
  } else {
    control = (
      <input
        type={field.key === 'email' ? 'email' : field.key === 'phone_number' ? 'tel' : 'text'} inputMode={field.key === 'phone_number' ? 'tel' : undefined} autoComplete="off"
        required={Boolean(field.required)} aria-required={Boolean(field.required)} aria-label={label} aria-invalid={invalid || undefined} aria-describedby={invalid ? errorId : undefined}
        value={value || ''} disabled={busy} onChange={(event) => onField(user.id, field.key, event.target.value)} className={inputClass(invalid)}
      />
    );
  }
  return (
    <div className={`min-w-0 ${field.key === 'address_line1' ? 'sm:col-span-2' : wide ? 'sm:col-span-2 xl:col-span-3' : ''}`}>
      <p className="mb-1.5 font-inter text-xs font-semibold text-slate-800">{field.label}{field.required && <span className="text-red-500"> *</span>}</p>
      {control}
      {invalid && <p id={errorId} role="alert" className="mt-1 font-inter text-xs text-red-600">{error}</p>}
    </div>
  );
};

// Left list + one record at a time. Edits go straight into the shared draft through the callbacks.
export const OcrRecordReview = ({
  users, forms, sourceEntries, attachments, confirmedIds, activeId, onSelect,
  fieldsFor, docLabel, statusFor, errorsFor, extrasFor, batchNote,
  onField, onConfirm, onPhoto, onAttach, onAttachmentLabel, onRemoveAttachment, busy, confirmingId,
}) => {
  const index = Math.max(0, users.findIndex((user) => user.id === activeId));
  const user = users[index];
  if (!user) return null;
  const values = forms[user.id] || {};
  const source = sourceEntries[user.id];
  const attachment = attachments[user.id];
  const confirmed = confirmedIds.has(user.id);
  const errors = errorsFor(user);
  const extras = Object.entries(extrasFor(user));
  const name = values.full_name || user.full_name || 'Unnamed record';
  const photoUrl = source?.photoPreviewUrl;

  return (
    <div className="grid grid-cols-1 lg:h-[calc(96dvh-12rem)] lg:max-h-[46rem] lg:min-h-[28rem] lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside aria-label="Records" className="flex max-h-52 min-h-0 flex-col border-b border-slate-200 bg-slate-50/60 lg:max-h-none lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h3 className="font-inter text-xs font-bold uppercase tracking-wider text-slate-900">Records</h3>
          <span className="font-inter text-xs text-slate-500">{confirmedIds.size} of {users.length} confirmed</span>
        </div>
        <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 pb-3">
          {users.map((item, position) => {
            const status = STATUS[statusFor(item)];
            const selected = item.id === user.id;
            return (
              <li key={item.id}>
                <button
                  type="button" aria-current={selected ? 'true' : undefined} data-record-id={item.id} onClick={() => onSelect(item.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border border-l-4 px-3 py-2.5 text-left transition-colors ${selected ? 'border-blue-200 border-l-brand-blue bg-blue-50' : 'border-slate-200 border-l-transparent bg-white hover:bg-slate-50'}`}
                >
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500"><FileText size={16} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-inter text-sm font-semibold leading-snug text-slate-900">{forms[item.id]?.full_name || item.full_name || `Record ${position + 1}`}</span>
                    <span className={`mt-1.5 inline-block rounded-md px-2 py-0.5 font-inter text-[11px] font-semibold ${status.className}`}>{status.label}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section aria-label="Record details" className="min-h-0 overflow-y-auto px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words font-sora text-lg font-bold uppercase text-slate-950">{name}</h3>
            {docLabel(user) && <p className="font-inter text-xs text-slate-500">{docLabel(user)}</p>}
          </div>
          <div className="flex items-center gap-2">
            <span className="font-inter text-sm text-slate-600">Record {index + 1} of {users.length}</span>
            <button type="button" aria-label="Previous record" disabled={index === 0} onClick={() => onSelect(users[index - 1].id)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-white"><ChevronLeft size={16} /></button>
            <button type="button" aria-label="Next record" disabled={index === users.length - 1} onClick={() => onSelect(users[index + 1].id)}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-300 text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-300 disabled:hover:bg-white"><ChevronRight size={16} /></button>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-3 md:flex-row md:items-center md:gap-0 md:divide-x md:divide-slate-200">
          <div className="flex min-w-0 flex-1 items-center gap-3 md:pr-4">
            {source ? (
              <a href={source.previewUrl} target="_blank" rel="noopener noreferrer" title="Open the document full size" className="shrink-0">
                <img src={source.previewUrl} alt={`Source document for ${name}`} className="h-12 w-16 rounded-md border border-slate-200 object-cover" />
              </a>
            ) : <span className="flex h-12 w-16 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400"><FileImage size={18} /></span>}
            <div className="min-w-0">
              <p className="truncate font-inter text-sm font-medium text-slate-900" title={source?.file?.name}>{source?.file?.name || 'Document'}</p>
              {source && <a href={source.previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-inter text-sm text-brand-blue hover:underline"><Eye size={13} /> View</a>}
            </div>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-3 md:px-4">
            {photoUrl ? (
              <a href={photoUrl} target="_blank" rel="noopener noreferrer" title="Open the photo full size" className="shrink-0">
                <img src={photoUrl} alt={`Attached photo for ${name}`} className="h-12 w-12 rounded-md border border-slate-200 object-cover" />
              </a>
            ) : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400" title="No photo attached"><Camera size={18} /></span>}
            <div className="min-w-0">
              <p className="font-inter text-sm font-medium text-slate-900">{photoUrl ? 'Photo attached' : 'Photo not attached'}</p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                <ImagePickButton link label={`${photoUrl ? 'Replace' : 'Add'} photo for ${name}`} disabled={busy} onPick={(file) => onPhoto(user.id, file)}>{photoUrl ? 'Replace photo' : 'Add photo'}</ImagePickButton>
                {photoUrl && <button type="button" disabled={busy} onClick={() => onPhoto(user.id, null)} className="font-inter text-sm text-red-600 hover:underline disabled:opacity-50">Remove</button>}
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 items-center md:pl-4">
            {attachment ? (
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <a href={attachment.previewUrl} target="_blank" rel="noopener noreferrer" title="Open the additional document" className="shrink-0">
                  {attachment.file.type.startsWith('image/')
                    ? <img src={attachment.previewUrl} alt={`Additional document for ${name}`} className="h-12 w-12 rounded-md border border-slate-200 object-cover" />
                    : <span className="flex h-12 w-12 items-center justify-center rounded-md bg-slate-100 text-slate-500"><FileImage size={18} /></span>}
                </a>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-inter text-xs text-slate-500" title={attachment.file.name}>{attachment.file.name}</p>
                  <input aria-label={`Document label for ${name}`} value={attachment.label} disabled={busy} onChange={(event) => onAttachmentLabel(user.id, event.target.value)} placeholder="Document label"
                    className="mt-0.5 h-8 w-full rounded-md border border-slate-300 px-2 font-inter text-xs text-slate-900 outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15" />
                  <button type="button" disabled={busy} onClick={() => onRemoveAttachment(user.id)} className="mt-0.5 font-inter text-xs text-red-600 hover:underline disabled:opacity-50">Remove document</button>
                </div>
              </div>
            ) : (
              <div className="flex w-full flex-col gap-1 md:items-end">
                <ImagePickButton accept="image/*,application/pdf" icon={Plus} label={`Attach additional document for ${name}`} disabled={busy} onPick={(file) => onAttach(user.id, file)}
                  className="h-10 !rounded-lg !border-brand-blue !bg-white px-4 !text-sm">Attach document</ImagePickButton>
              </div>
            )}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
          {fieldsFor(user).map((field) => (
            <Field key={field.key} user={user} field={field} value={values[field.key]} error={errors[field.key]} busy={busy} onField={onField} />
          ))}
        </div>

        {extras.length > 0 && (
          <details className="group mt-5 rounded-xl border border-slate-200 bg-white">
            <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 font-inter text-sm font-semibold text-slate-900 [&::-webkit-details-marker]:hidden">
              <ChevronDown size={16} className="-rotate-90 text-slate-500 transition-transform group-open:rotate-0" />
              Additional extracted information
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{extras.length} field{extras.length === 1 ? '' : 's'}</span>
            </summary>
            <div className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-3">
              <span className="w-full font-inter text-[11px] text-slate-500">Saved with the record as extra information.</span>
              {extras.map(([key, value]) => (
                <span key={key} className="max-w-full break-words rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-600">{key}: {String(value)}</span>
              ))}
            </div>
          </details>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="font-inter text-sm text-slate-600">{batchNote}</p>
          {confirmed ? (
            <span className="flex items-center gap-1.5 rounded-lg bg-emerald-50 px-4 py-2 font-inter text-sm font-semibold text-emerald-700"><CheckCircle size={16} /> Record confirmed</span>
          ) : (
            <Button variant="outline" loading={confirmingId === user.id} disabled={busy} onClick={() => onConfirm(user)}>Confirm record</Button>
          )}
        </div>
      </section>
    </div>
  );
};

// Read-only list of every record, shown on the final preview before costing.
export const OcrFinalPreview = ({ users, forms, sourceEntries, attachments, fieldsFor, docLabel }) => (
  <div className="space-y-4">
    {users.map((user) => {
      const values = forms[user.id] || {};
      const source = sourceEntries[user.id];
      const attachment = attachments[user.id];
      const name = values.full_name || user.full_name || 'Unnamed record';
      return (
        <article key={user.id} className="overflow-hidden rounded-xl border border-emerald-200 bg-white">
          <div className="flex items-center justify-between gap-3 border-b border-emerald-100 bg-emerald-50/50 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-sora text-sm font-semibold text-slate-950">{name}</p>
              {docLabel(user) && <p className="truncate font-inter text-xs text-slate-500">{docLabel(user)}</p>}
            </div>
            <span className="flex shrink-0 items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-700"><CheckCircle size={12} /> Confirmed</span>
          </div>
          <div className="grid gap-5 p-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
            <div className="flex flex-wrap items-start gap-3">
              {source && <a href={source.previewUrl} target="_blank" rel="noopener noreferrer" title="Open the document full size"><img src={source.previewUrl} alt={`Source document for ${name}`} className="h-20 w-28 rounded-md border border-slate-200 object-cover" /></a>}
              {source?.photoPreviewUrl
                ? <a href={source.photoPreviewUrl} target="_blank" rel="noopener noreferrer" title="Open the photo full size"><img src={source.photoPreviewUrl} alt={`Attached photo for ${name}`} className="h-20 w-20 rounded-md border border-slate-200 object-cover" /></a>
                : <span className="flex h-20 w-20 items-center justify-center rounded-md border border-dashed border-slate-200 text-slate-300" title="No photo attached"><Camera size={18} /></span>}
              <p className="w-full font-inter text-xs text-slate-500">
                {attachment ? <span className="flex items-center gap-1 text-emerald-700"><CheckCircle size={12} /> Additional document ready · {attachment.label}</span> : 'No additional document'}
              </p>
            </div>
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {fieldsFor(user).map((field) => (
                <div key={field.key} className={`min-w-0 ${field.key.startsWith('address_line') ? 'sm:col-span-2 xl:col-span-3' : ''}`}>
                  <p className="mb-1 font-inter text-[11px] font-medium text-slate-500">{field.label}{field.required && <span className="text-red-500"> *</span>}</p>
                  <p className="min-h-8 whitespace-pre-wrap break-words rounded-lg bg-slate-50 px-2.5 py-1.5 font-inter text-xs text-slate-900">{String(values[field.key] ?? '').trim() || '—'}</p>
                </div>
              ))}
            </div>
          </div>
        </article>
      );
    })}
  </div>
);

export default OcrRecordReview;
