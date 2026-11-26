import { Camera, Eye, X } from 'lucide-react';
import { ImagePickButton } from '@/components/shared/ImagePickButton';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { OcrNationalitySelect } from '@/components/shared/OcrAssignmentGroups';
import { OCR_GENDERS } from '@/utils/ocrAssignments';
import { dobToDisplay, getCell } from '@/utils/ocrReviewGrid';

const WIDTH = { date: 'min-w-[8.5rem]', gender: 'min-w-[8rem]', nationality: 'min-w-[10rem]', phone: 'min-w-[9.5rem]', schema: 'min-w-[10rem]', text: 'min-w-[9.5rem]' };
const NARROW = new Set(['pincode', 'state', 'country']);

// The first four columns (#, Document, Photo, Full Name) stay in view while the sheet scrolls sideways,
// so a cell far to the right always shows which holder it belongs to.
const FROZEN = [{ width: 40, left: 0 }, { width: 80, left: 40 }, { width: 128, left: 120 }, { width: 176, left: 248 }];
const frozenStyle = (index) => ({ left: FROZEN[index].left, width: FROZEN[index].width, minWidth: FROZEN[index].width, maxWidth: FROZEN[index].width });
const frozenEdge = (index) => (index === FROZEN.length - 1 ? ' border-r border-r-slate-200' : '');
const NAME_INDEX = FROZEN.length - 1;

const inputClass = (invalid) => `w-full rounded-md border bg-white px-2 py-1.5 font-inter text-xs text-slate-900 outline-none transition-colors focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/15 ${invalid ? 'border-red-400 bg-red-50/60' : 'border-slate-200'}`;

const Cell = ({ user, rowIndex, column, form, message, readOnly, onChange }) => {
  const value = getCell(form, column);
  const label = `${column.label} for row ${rowIndex + 1}`;
  const invalid = !!message;
  if (readOnly) {
    const shown = column.kind === 'date' ? dobToDisplay(value) : value;
    return <span className={`block max-w-[16rem] truncate font-inter text-xs ${shown ? 'text-slate-900' : 'text-slate-300'}`} title={shown || undefined}>{shown || '—'}</span>;
  }
  if (column.kind === 'gender') {
    return (
      <div className={invalid ? 'rounded-lg ring-2 ring-red-300' : ''} title={message || undefined}>
        <CustomSelect value={value} onChange={(next) => onChange(user.id, column, next)} ariaLabel={label} placeholder="Choose"
          options={OCR_GENDERS.map((gender) => ({ value: gender, label: gender }))} />
      </div>
    );
  }
  if (column.kind === 'nationality') {
    return (
      <div className={invalid ? 'rounded-lg ring-2 ring-red-300' : ''} title={message || undefined}>
        <OcrNationalitySelect value={value} onChange={(next) => onChange(user.id, column, next)} ariaLabel={label} emptyLabel="Not set" />
      </div>
    );
  }
  return (
    <input
      type="text"
      value={column.kind === 'date' ? dobToDisplay(value) : value}
      onChange={(event) => onChange(user.id, column, event.target.value)}
      inputMode={column.kind === 'phone' ? 'tel' : undefined}
      autoComplete="off"
      placeholder={column.kind === 'date' ? 'DD/MM/YYYY' : column.kind === 'schema' && ['object', 'array'].includes(String(column.type).toLowerCase()) ? 'JSON' : undefined}
      aria-label={label}
      aria-invalid={invalid || undefined}
      title={message || undefined}
      className={inputClass(invalid)}
    />
  );
};

// One row per holder, one column per field. It edits the same draft the box review edits.
// `cellErrors` is { rowId: { columnKey: message } }; rows are identified by their local id only.
export const OcrReviewGrid = ({ users, forms, columns, sourceEntries = {}, attachments = {}, cellErrors = {}, readOnly = false, onCellChange, onReplacePhoto, disabled = false }) => {
  const hasAttachments = users.some((user) => attachments[user.id]);
  return (
    <div className="max-h-[calc(96dvh-21rem)] overflow-auto rounded-xl border border-slate-200 bg-white" role="region" aria-label={readOnly ? 'Spreadsheet preview' : 'Spreadsheet review'} tabIndex={0}>
      <table className="w-full border-separate border-spacing-0 text-left">
        <thead>
          <tr>
            {['#', 'Document', 'Photo'].map((heading, index) => (
              <th key={heading} scope="col" style={frozenStyle(index)} className="sticky top-0 z-20 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-2 font-inter text-[11px] font-semibold uppercase tracking-wide text-slate-500">{heading}</th>
            ))}
            {columns.map((column) => (
              <th key={column.key} scope="col" style={column.key === 'full_name' ? frozenStyle(NAME_INDEX) : undefined}
                className={`sticky top-0 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-2 font-inter text-[11px] font-semibold uppercase tracking-wide text-slate-500 ${column.key === 'full_name' ? `z-20${frozenEdge(NAME_INDEX)}` : 'z-10'}`}>
                {column.label}{column.required && <span className="text-red-500" title="Required"> *</span>}
              </th>
            ))}
            {hasAttachments && <th scope="col" className="sticky top-0 z-10 whitespace-nowrap border-b border-slate-200 bg-slate-50 px-2 py-2 font-inter text-[11px] font-semibold uppercase tracking-wide text-slate-500">Additional document</th>}
          </tr>
        </thead>
        <tbody>
          {users.map((user, rowIndex) => {
            const source = sourceEntries[user.id];
            const form = forms[user.id] || {};
            const rowErrors = cellErrors[user.id] || {};
            const rowInvalid = Object.keys(rowErrors).length > 0;
            return (
              <tr key={user.id} data-row-id={user.id} data-invalid={rowInvalid || undefined} className={rowInvalid ? 'bg-red-50/30' : ''}>
                <td style={frozenStyle(0)} className="sticky z-[5] border-b border-slate-100 bg-white px-2 py-2 align-middle font-inter text-xs font-medium text-slate-500">{rowIndex + 1}</td>
                <td style={frozenStyle(1)} className="sticky z-[5] border-b border-slate-100 bg-white px-2 py-2 align-middle">
                  {source?.previewUrl ? (
                    <a href={source.previewUrl} target="_blank" rel="noopener noreferrer" title={`Open ${source.file?.name || 'document'} full size`} className="flex items-center gap-1.5">
                      <img src={source.previewUrl} alt={`Source document for row ${rowIndex + 1}`} className="h-9 w-9 rounded border border-slate-200 object-cover" />
                      <Eye size={12} className="text-brand-blue" />
                    </a>
                  ) : <span className="font-inter text-[11px] text-slate-400">—</span>}
                </td>
                <td style={frozenStyle(2)} className="sticky z-[5] border-b border-slate-100 bg-white px-2 py-2 align-middle">
                  <div className="flex items-center gap-1.5">
                    {source?.photoPreviewUrl ? (
                      <a href={source.photoPreviewUrl} target="_blank" rel="noopener noreferrer" title="Open photo full size">
                        <img src={source.photoPreviewUrl} alt={`Photo for row ${rowIndex + 1}`} className="h-9 w-9 rounded-full border border-slate-200 object-cover" />
                      </a>
                    ) : <span className="flex h-9 w-9 items-center justify-center rounded-full border border-dashed border-slate-200 text-slate-300" title="No photo attached"><Camera size={14} /></span>}
                    {!readOnly && onReplacePhoto && (
                      <>
                        <ImagePickButton compact icon={Camera} label={`${source?.photoPreviewUrl ? 'Replace' : 'Add'} photo for row ${rowIndex + 1}`} disabled={disabled}
                          onPick={(file) => onReplacePhoto(user.id, file)} />
                        {source?.photoPreviewUrl && (
                          <button type="button" aria-label={`Remove photo for row ${rowIndex + 1}`} title="Remove photo" disabled={disabled}
                            onClick={() => onReplacePhoto(user.id, null)} className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-500 disabled:cursor-not-allowed">
                            <X size={13} />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </td>
                {columns.map((column) => (
                  <td key={column.key} data-column={column.key} style={column.key === 'full_name' ? frozenStyle(NAME_INDEX) : undefined}
                    className={`border-b border-slate-100 px-2 py-2 align-middle ${column.key === 'full_name' ? `sticky z-[5] bg-white${frozenEdge(NAME_INDEX)}` : NARROW.has(column.key) ? 'min-w-[7rem]' : WIDTH[column.kind] || WIDTH.text}`}>
                    <Cell user={user} rowIndex={rowIndex} column={column} form={form} message={rowErrors[column.key]} readOnly={readOnly} onChange={onCellChange} />
                  </td>
                ))}
                {hasAttachments && (
                  <td className="border-b border-slate-100 px-2 py-2 align-middle font-inter text-xs text-slate-600">
                    {attachments[user.id] ? `${attachments[user.id].label} · ${attachments[user.id].file?.name || ''}` : <span className="text-slate-300">—</span>}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

export default OcrReviewGrid;
