import React, { useState } from 'react';
import { Plus, Trash2, Star, RefreshCw, Link2, ChevronDown, ChevronRight } from 'lucide-react';
import { DHIWAY_SPACE_TYPE_OPTIONS, applyDefaultsFrom, findLinkedConfig, getDhiwaySpaceTypeLabel, isEmptyDhiwayRow, normalizeDhiwaySpaceType, setDefaultRow } from '@/utils/dhiway';
import { CustomSelect } from '@/components/ui/CustomSelect';

// List of { space_id, schema_id, space_type, default } rows. The backend stores them under
// `dhiways_details`. `space_type` is optional for legacy human rows, but explicit typed rows should be
// used for human / product / warranty isolation.
//
// `onSetDefault`, if provided, is called as `onSetDefault(row)` and is expected to hit
// POST /auth/dhiway/set-default and resolve/reject. It may resolve with the saved list the backend
// answered with (`dhiway_details`); the default flags are then taken from it. The default only moves here
// once the request resolved; a failed request leaves everything as it was. There is ONE default for the
// whole organization.
//
// `linkedConfigs` (the organization's active templates) switches on the grouped look: a row with the same
// IDs as a template is a compact, read-only summary (its IDs are entered and edited in the template);
// every other row is a manual configuration, kept in a collapsed "Advanced" section with its labelled
// Space ID / Schema ID fields. Without `linkedConfigs` every row is a plain editable row.
const LABEL = 'mb-1 block text-[11px] font-medium text-gray-500 font-inter';
const FIELD = 'h-9 w-full rounded-lg border border-gray-200 bg-white px-3 font-mono text-[13px] text-brand-dark placeholder:font-inter placeholder:text-[13px] placeholder:text-gray-400 disabled:bg-gray-50 disabled:text-gray-500 focus:outline-none focus:border-brand-blue focus:ring-2 focus:ring-brand-blue/10 transition-all';

// `hideLinked`: the linked rows are not listed here at all (their template cards show them); only the
// manual configurations are.
export const DhiwaysDetailsEditor = ({ value = [], onChange, disabled, onSetDefault, linkedConfigs, hideLinked = false }) => {
  const [settingIndex, setSettingIndex] = useState(null);
  const [manualOpen, setManualOpen] = useState(false);
  const grouped = Array.isArray(linkedConfigs);

  const updateRow = (index, key, val) => {
    onChange(value.map((row, i) => (i === index ? { ...row, [key]: val } : row)));
  };

  const addRow = () =>
    onChange([
      ...value,
      {
        space_id: '',
        schema_id: '',
        space_type: 'human',
        default: !value.some((row) => row.default),
      },
    ]);

  const removeRow = (index) => onChange(value.filter((_, i) => i !== index));

  const handleSetDefault = async (index, row) => {
    if (!onSetDefault || row.default || settingIndex !== null) return;
    setSettingIndex(index);
    try {
      const saved = await onSetDefault(row);
      onChange(Array.isArray(saved) ? applyDefaultsFrom(value, saved) : setDefaultRow(value, row));
    } catch {
      // The caller has already said what went wrong; the default stays where it was.
    } finally {
      setSettingIndex(null);
    }
  };

  const defaultControl = (row, index) => !onSetDefault ? null : (row.default ? (
    <span
      title="Default configuration"
      className="shrink-0 flex items-center gap-1 px-2 h-9 rounded-lg bg-amber-50 text-amber-600 text-xs font-semibold font-inter"
    >
      <Star size={12} className="fill-current" /> Default
    </span>
  ) : (
    <button
      type="button"
      onClick={() => handleSetDefault(index, row)}
      disabled={disabled || settingIndex !== null || !row.space_id || !row.schema_id}
      title="Set as default"
      className="shrink-0 flex items-center gap-1 px-2 h-9 rounded-lg border border-gray-200 text-gray-400 text-xs font-semibold font-inter hover:text-amber-600 hover:border-amber-200 hover:bg-amber-50 disabled:opacity-50 transition-colors"
    >
      {settingIndex === index ? <RefreshCw size={12} className="animate-spin" /> : <Star size={12} />}
    </button>
  ));

  // A plain editable row: Space ID, Schema ID and the flow it is used for, each labelled.
  const manualRow = (row, i) => (
    <div key={i} className="flex flex-wrap items-end gap-x-2 gap-y-1">
      <label className="min-w-0 flex-1 basis-44">
        <span className={LABEL}>Space ID</span>
        <input
          value={row.space_id || ''}
          onChange={(e) => updateRow(i, 'space_id', e.target.value)}
          disabled={disabled}
          placeholder="Paste the Dhiway Space ID"
          spellCheck={false}
          className={FIELD}
        />
      </label>
      <label className="min-w-0 flex-1 basis-44">
        <span className={LABEL}>Schema ID</span>
        <input
          value={row.schema_id || ''}
          onChange={(e) => updateRow(i, 'schema_id', e.target.value)}
          disabled={disabled}
          placeholder="Paste the Dhiway Schema ID"
          spellCheck={false}
          className={FIELD}
        />
      </label>
      <div className="w-40 shrink-0">
        <span className={LABEL}>Used for</span>
        <CustomSelect
          value={normalizeDhiwaySpaceType(row.space_type)}
          onChange={(spaceType) => updateRow(i, 'space_type', spaceType)}
          options={DHIWAY_SPACE_TYPE_OPTIONS}
          disabled={disabled}
          ariaLabel={`Space type for Dhiway configuration ${i + 1}`}
          title="Which flow (human / product / warranty) this space is used for"
          className="[&>button]:h-9 [&>button]:font-normal [&>button]:text-sm"
        />
      </div>

      {defaultControl(row, i)}

      <button
        type="button"
        onClick={() => removeRow(i)}
        disabled={disabled}
        title="Remove"
        className="shrink-0 p-2 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 disabled:opacity-50 transition-colors"
      >
        <Trash2 size={14} />
      </button>
    </div>
  );

  const addButton = (
    <button
      type="button"
      onClick={addRow}
      disabled={disabled}
      className="flex items-center gap-1.5 text-xs font-semibold font-inter text-brand-blue hover:underline disabled:opacity-50"
    >
      <Plus size={13} /> {grouped ? 'Add manual configuration' : 'Add Dhiway Space'}
    </button>
  );

  if (!grouped) {
    return (
      <div className="space-y-2">
        {value.map((row, i) => manualRow(row, i))}
        {addButton}
      </div>
    );
  }

  const indexed = value.map((row, i) => ({ row, i, config: findLinkedConfig(row, linkedConfigs) }));
  const linked = indexed.filter((entry) => entry.config);
  const manual = indexed.filter((entry) => !entry.config);

  return (
    <div className="space-y-2">
      {!hideLinked && linked.map(({ row, i, config }) => (
        <div key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2">
          <Link2 size={14} className="shrink-0 text-brand-blue" aria-hidden="true" />
          <div className="min-w-0 flex-1 basis-48">
            <p className="truncate text-sm font-semibold text-brand-dark font-inter">{config.label}</p>
            <p className="text-[11px] text-gray-500 font-inter">Linked to Space and Schema Configuration · IDs are under Show details there</p>
          </div>
          <div className="shrink-0">
            <span className="mr-1.5 text-[11px] text-gray-500 font-inter">Used for</span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700 font-inter">{getDhiwaySpaceTypeLabel(row.space_type)}</span>
          </div>
          {defaultControl(row, i)}
        </div>
      ))}

      <div className="rounded-lg border border-gray-200">
        <button
          type="button"
          onClick={() => setManualOpen((open) => !open)}
          aria-expanded={manualOpen}
          className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-semibold text-brand-dark font-inter"
        >
          {manualOpen ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronRight size={14} className="text-gray-400" />}
          Advanced: Manual Dhiway Configuration
          <span className="rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">{manual.filter(({ row }) => !isEmptyDhiwayRow(row)).length}</span>
        </button>
        {manualOpen && (
          <div className="space-y-3 border-t border-gray-100 px-3 py-3">
            <p className="text-[11px] text-gray-500 font-inter">
              Only for a Dhiway space that is not registered in Space and Schema Configuration above. Its Space ID and Schema ID are entered once, when you register or edit it there.
            </p>
            {manual.length === 0 && (
              <p className="rounded-lg bg-gray-50 px-3 py-2.5 text-xs text-gray-500 font-inter">
                No manual configurations. What you register in Space and Schema Configuration above is added automatically.
              </p>
            )}
            {manual.map(({ row, i }) => manualRow(row, i))}
            {addButton}
          </div>
        )}
      </div>
    </div>
  );
};

export default DhiwaysDetailsEditor;
