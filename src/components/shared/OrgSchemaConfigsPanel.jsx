import { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, RotateCcw, RefreshCw, Lock, Pencil, EyeOff, ChevronDown, ChevronUp, Braces, Layers, Package, ShieldCheck, User, Upload, X, Star } from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { CustomSelect } from '@/components/ui/CustomSelect';
import { adminAPI, getApiError } from '@/services/api';
import { SchemaConfigImagePicker, SchemaConfigThumb } from '@/components/shared/SchemaConfigImage';
import { SchemaDerivedInfo, SchemaWarningsList } from '@/components/shared/SchemaConfigInsights';
import { dhiwaySchemaForPayload, outputMapSource, parseDhiwaySchemaText } from '@/utils/partialSdc';
import { findRowForConfig } from '@/utils/dhiway';
import {
  SCHEMA_SPACE_TYPE_OPTIONS, SCHEMA_SEMANTIC_FIELDS,
  emptySchemaConfigForm, configToForm, configSampleText, omitUnchangedAdvanced, findRegisteredConfig, unregisteredDhiwaySpaces,
  latestInChain, isLatestVersion, visibleSchemaConfigs, STALE_VERSION_MESSAGE, RESTORE_CONFIRM_MESSAGE, restoreErrorMessage,
  rowsToMap, schemaConfigJsonToForm,
  duplicateLabelError,
  classifyJsonBox, exampleRecordJson, buildSchemaConfigPayload, setInputMapping,
  autoMatchedFields, formatServerPath, sampleToSend, mappingRowKeys, mappingSources,
} from '@/utils/schemaConfig';

// Dynamic organization-specific schema registry (org_schema_configs) — see
// "Dynamic Schema change.md". A separate, additive system from the legacy
// Dhiway Spaces editor (dhiways_details/setDhiwayDefault) shown elsewhere on
// this same page — the two coexist and are never merged.
//
// `isSuperAdminViewer` controls the one permission rule this UI needs to
// enforce itself (the backend enforces it too, this is just so a disabled
// action isn't a surprise 403): an organization viewer cannot edit/version/
// set-default/deactivate a config whose created_by_role is "super_admin".
// `onConfigsChange(configs)` fires after every (re)load, so the host page can bring the configs'
// Dhiway space/schema into its own Dhiway Spaces list.
// `layout="columns"` is the organization profile's look: its own header (icon, title, deactivated toggle)
// and one card per schema type side by side. The default is the stacked accordion used by SuperAdmin.
const TYPE_ICONS = { human: User, product: Package, warranty: ShieldCheck, '': User };

// `onSetDefault(row)` (optional): the host's set-default request for a Dhiway Spaces row; it resolves only once the
// server has confirmed it. With it, each template card shows whether its configuration is THE default of the
// organization (one for all types) and offers "Set as default"; without it the card is read-only as before.
export const OrgSchemaConfigsPanel = ({ orgId, isSuperAdminViewer = false, onConfigsChange, layout = 'accordion', dhiwaySpaces = [], onSetDefault }) => {
  const columns = layout === 'columns';
  const [configs, setConfigs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [collapsed, setCollapsed] = useState({});
  const [expandedFields, setExpandedFields] = useState({}); // config id -> showing its server field list

  const [formOpen, setFormOpen] = useState(false);
  const [editingConfig, setEditingConfig] = useState(null); // null = create new; else "new version of this"
  const [form, setForm] = useState(emptySchemaConfigForm());
  const [submitting, setSubmitting] = useState(false);
  const [formErrors, setFormErrors] = useState([]);
  // Notes from the last save (warning_details / warnings): shown inline, never as pop-ups.
  const [saveNotice, setSaveNotice] = useState(null);

  const [labelServerError, setLabelServerError] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [jsonErrors, setJsonErrors] = useState([]);
  // The example as it was when loaded: an edit only sends the example again when it was changed.
  const [sampleOriginal, setSampleOriginal] = useState('');
  const [sampleStored, setSampleStored] = useState(null); // the saved configuration's sample_record_stored (null = not editing)
  // Edit: the saved configuration is fetched fresh every time; nothing is filled in until it has arrived.
  const [editLoad, setEditLoad] = useState({ loading: false, error: '' });

  const resetJson = (text = '') => { setJsonText(text); setJsonErrors([]); setLabelServerError(''); };

  const [actingId, setActingId] = useState(null); // config id currently being deactivated
  const [defaultingId, setDefaultingId] = useState(null); // config id whose default is being set
  const makeDefault = async (config, row) => {
    if (defaultingId) return;
    setDefaultingId(config.id);
    try { await onSetDefault(row); } catch { /* the host has shown the error; nothing changed */ } finally { setDefaultingId(null); }
  };

  // Inactive history is always loaded (active_only=false) so version chains can be read; what is shown is
  // filtered below. Only active rows are reported to the host page.
  const load = () => {
    if (!orgId) return Promise.resolve();
    setLoading(true);
    return adminAPI.getSchemaConfigs(orgId, { activeOnly: false })
      .then(({ data }) => {
        const list = Array.isArray(data?.configs) ? data.configs : [];
        setConfigs(list);
        onConfigsChange?.(list.filter((c) => c.is_active !== false), list);
      })
      .catch((err) => toast.error(getApiError(err, columns ? 'Failed to load templates' : 'Failed to load the space and schema configuration')))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [orgId]); // eslint-disable-line react-hooks/exhaustive-deps

  const grouped = useMemo(() => {
    const groups = { human: [], product: [], warranty: [] };
    visibleSchemaConfigs(configs, showInactive).forEach((c) => { if (groups[c.space_type]) groups[c.space_type].push(c); });
    return groups;
  }, [configs, showInactive]);

  // Message after a conflict or a restore: inline, dismissible.
  const [listNotice, setListNotice] = useState(null); // { tone: 'info' | 'error' | 'success', text }

  const canManage = (config) => isSuperAdminViewer || config?.created_by_role !== 'super_admin';

  // `prefill` carries the Space ID / Schema ID of an existing Dhiway space being registered (never created).
  const openCreate = (spaceType, prefill = null) => {
    setEditingConfig(null);
    setForm({ ...emptySchemaConfigForm(prefill?.space_type || spaceType), ...(prefill ? { space_id: prefill.space_id, schema_id: prefill.schema_id } : {}) });
    setFormErrors([]);
    resetJson();
    setSampleOriginal(''); setSampleStored(null); setEditLoad({ loading: false, error: '' });
    setFormOpen(true);
  };

  // Edit: GET the saved configuration (everything stored for it, the sample_record exactly as saved) and only then
  // fill the form, so nothing is overwritten with empty defaults while the request is running. A superseded
  // version points to the newest one (newer_version_id): that one is loaded instead.
  const loadForEdit = async (picked) => {
    setEditLoad({ loading: true, error: '' });
    try {
      let { data } = await adminAPI.getSchemaConfig(orgId, picked.id);
      let config = data?.config || data;
      if (config?.newer_version_id && config.newer_version_id !== config.id) {
        ({ data } = await adminAPI.getSchemaConfig(orgId, config.newer_version_id));
        config = data?.config || data;
        setListNotice({ tone: 'info', text: `Editing the latest version (v${config.version}) of “${config.label}”.` });
      }
      if (!config || !config.id) throw new Error('The saved configuration was not returned.');
      if (config.is_active === false) {
        setEditLoad({ loading: false, error: 'This configuration is deactivated. Restore it first, then edit the new version.' });
        return;
      }
      const sampleText = configSampleText(config);
      setEditingConfig(config);
      setForm(configToForm(config));
      resetJson(sampleText);
      setSampleOriginal(sampleText);
      setSampleStored(config.sample_record_stored === false || (!sampleText && config.sample_record == null) ? false : true);
      setEditLoad({ loading: false, error: '' });
    } catch (err) {
      const status = err?.response?.status;
      setEditLoad({
        loading: false,
        error: status === 404 ? 'This configuration no longer exists. Close this window and refresh the list.' : getApiError(err, err?.message || 'The saved configuration could not be loaded.'),
      });
    }
  };

  const openVersion = (picked) => {
    setEditingConfig(picked);
    setForm(emptySchemaConfigForm(picked.space_type));
    setFormErrors([]);
    resetJson('');
    setSampleOriginal(''); setSampleStored(null);
    setFormOpen(true);
    loadForEdit(picked);
  };

  const unregistered = useMemo(() => unregisteredDhiwaySpaces(dhiwaySpaces, configs), [dhiwaySpaces, configs]);

  // Restore never reactivates the old row: the server creates a new version (previous + 1).
  const handleRestore = async (config) => {
    if (actingId) return;
    if (!window.confirm(RESTORE_CONFIRM_MESSAGE)) return;
    setActingId(config.id);
    setListNotice(null);
    try {
      const { data } = await adminAPI.restoreSchemaConfig(orgId, config.id);
      const restored = data?.config || data;
      await load();
      setListNotice({ tone: 'success', text: `“${restored?.label || config.label}” restored as a new active version${restored?.version ? ` (v${restored.version})` : ''}. The earlier versions are kept as history.` });
    } catch (err) {
      const status = err?.response?.status;
      setListNotice({ tone: 'error', text: restoreErrorMessage(status, getApiError(err, '')) });
      if (status === 404 || status === 409) load();
    } finally {
      setActingId(null);
    }
  };

  const handleDeactivate = async (config) => {
    if (actingId) return;
    if (!window.confirm(`Deactivate "${config.label}"? It will no longer be selectable for new batches — existing batches that already used it are unaffected.`)) return;
    setActingId(config.id);
    try {
      await adminAPI.deactivateSchemaConfig(orgId, config.id);
      toast.success(`"${config.label}" deactivated`);
      load();
    } catch (err) {
      toast.error(getApiError(err, 'Failed to deactivate'));
    } finally {
      setActingId(null);
    }
  };

  const updateForm = (patch) => setForm((f) => ({ ...f, ...patch }));

  // The box takes a sample record (any shape — only read here to list its fields) or, as before,
  // a configuration JSON. Re-read on every keystroke so the field list and mapping options stay live.
  const box = classifyJsonBox(jsonText);
  const discovery = box.kind === 'sample' ? box.discovery : null;
  const sampleChanged = jsonText.trim() !== sampleOriginal.trim();
  const editBlocked = editLoad.loading || !!editLoad.error;

  const applyConfigJson = () => {
    const result = schemaConfigJsonToForm(jsonText, form, { lockSpaceType: !!editingConfig });
    if (result.errors) {
      setJsonErrors(result.errors);
      return;
    }
    setForm(result.form);
    setFormErrors([]);
    resetJson(result.sampleText);
    toast.success(result.sampleText ? 'Configuration applied — its sample record is in the box' : 'Configuration JSON applied');
  };

  const insertExample = () => {
    if (jsonText.trim() && !window.confirm('Replace what is in the JSON box with an example record?')) return;
    resetJson(exampleRecordJson(form.space_type));
  };

  const setMapping = (semantic, source) =>
    setForm((f) => ({ ...f, input_map: setInputMapping(f.input_map, semantic, source) }));

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const labelClash = duplicateLabelError(form.label, form.space_type, configs, editingConfig?.id);
  const labelError = labelServerError || labelClash;
  const currentInputs = rowsToMap(form.input_map);
  const mappingRows = mappingRowKeys(form.space_type, form.input_map);
  const knownFields = SCHEMA_SEMANTIC_FIELDS[form.space_type] || [];
  const autoMatched = autoMatchedFields(form.space_type, discovery);
  const willSendSample = sampleToSend(box);
  const keptLocalFields = form.local_fields.filter((f) => f.name?.trim()).length;
  const keptOutputs = Object.keys(rowsToMap(form.output_map)).length;
  const sourceKeys = mappingSources(discovery, form.local_fields);

  const mappingOptions = (semantic) => {
    const current = currentInputs[semantic];
    // The server maps a top-level sample key with exactly this name automatically.
    const empty = autoMatched.includes(semantic) ? `Matched automatically ("${semantic}")` : 'Not mapped';
    const options = [{ value: '', label: empty }, ...sourceKeys.map((k) => ({ value: k, label: k }))];
    if (current && !sourceKeys.includes(current)) {
      options.push({ value: current, label: discovery ? `${current} (current — not in this sample)` : `${current} (current)` });
    }
    if (!knownFields.includes(semantic) && current) {
      // A key the server or a pasted config set that isn't in the usual list — shown so it can be cleared.
      options[0] = { value: '', label: 'Remove this mapping' };
    }
    return options;
  };

  const schemaBox = parseDhiwaySchemaText(form.dhiway_schema_text);
  const schemaView = schemaBox.kind === 'ok'
    ? (() => {
      const root = schemaBox.schema.properties ? schemaBox.schema : ['schema', 'schemaJson', 'schema_json', 'cordSchema', 'data'].map((k) => schemaBox.schema[k]).find((v) => v && v.properties) || {};
      return { properties: Object.keys(root.properties || {}), required: Array.isArray(root.required) ? root.required : [] };
    })()
    : null;

  const loadSampleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { setJsonErrors(['That file is too large (1 MB limit).']); return; }
    try {
      resetJson(await file.text());
    } catch {
      setJsonErrors(['That file could not be read.']);
    }
  };

  const loadSchemaFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 1024 * 1024) { setFormErrors(['That file is too large to be a Dhiway template (1 MB limit).']); return; }
    try {
      const text = await file.text();
      const parsed = parseDhiwaySchemaText(text);
      if (parsed.kind === 'invalid') { setFormErrors([`${file.name}: ${parsed.error}`]); return; }
      setFormErrors([]);
      updateForm({ dhiway_schema_text: text });
    } catch {
      setFormErrors(['That file could not be read.']);
    }
  };

  const setOutputRow = (index, patch) => setForm((f) => ({ ...f, output_map: f.output_map.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const addOutputRow = () => setForm((f) => ({ ...f, output_map: [...f.output_map, { key: '', value: '' }] }));
  const removeOutputRow = (index) => setForm((f) => ({ ...f, output_map: f.output_map.filter((_, i) => i !== index) }));
  const setFieldProp = (index, patch) => setForm((f) => ({ ...f, local_fields: f.local_fields.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const setAliases = (index, aliasesText) => setForm((f) => ({ ...f, local_fields: f.local_fields.map((row, i) => (i === index ? { ...row, aliasesText } : row)) }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (editBlocked) return;

    // Only genuinely invalid input stops the save. A valid sample record goes to the server as
    // sample_record, which derives the fields from it; nothing in it is required.
    if (box.kind === 'invalid') {
      setJsonErrors([`${box.error} — fix it, or clear the box`]);
      return;
    }
    if (!editingConfig && box.kind === 'empty') {
      setJsonErrors(['Paste an example JSON object — it is the one input needed to register a template.']);
      return;
    }
    let current = form;
    // The example is source data: it goes to the server as sample_record, which finds the fields. It is sent only
    // when it is new or was changed; the Dhiway schema is never derived from it.
    let sampleText = willSendSample && sampleChanged ? jsonText : '';
    if (box.kind === 'config') {
      const result = schemaConfigJsonToForm(jsonText, form, { lockSpaceType: !!editingConfig });
      if (result.errors) {
        setJsonErrors(result.errors);
        return;
      }
      current = result.form;
      setForm(current);
      // A pasted request body's own sample_record is still sent, not dropped.
      sampleText = sampleToSend(classifyJsonBox(result.sampleText)) ? result.sampleText : '';
      resetJson(result.sampleText);
    }

    // The Dhiway schema box: not valid JSON / not a schema is a blocking error here, before anything is sent.
    const dhiwayCheck = dhiwaySchemaForPayload(current.dhiway_schema_text, current.dhiway_schema_original);
    if (dhiwayCheck.error) {
      setFormErrors([`Dhiway template JSON: ${dhiwayCheck.error}`]);
      return;
    }

    // Required by the API contract itself (SchemaConfigUpsertRequest.required).
    if (!current.schema_id.trim() || !current.space_id.trim() || !current.label.trim()) {
      setFormErrors(['Schema ID, Space ID, and Label are all required']);
      return;
    }
    // Registering the same Dhiway space + schema twice is refused (the server answers 400 as well).
    if (!editingConfig) {
      const existing = findRegisteredConfig(configs, { space_type: current.space_type, space_id: current.space_id, schema_id: current.schema_id });
      if (existing) {
        setFormErrors([`This Dhiway template is already registered as “${existing.label}”. Edit that configuration to create a new version instead.`]);
        return;
      }
    }
    // The server's documented duplicate-label rule; shown under the Label field already.
    if (duplicateLabelError(current.label, current.space_type, configs, editingConfig?.id)) {
      setFormErrors([]);
      return;
    }

    const sendSample = !!sampleText;
    let payload = buildSchemaConfigPayload(current, { withSampleRecord: sendSample });
    // Advanced settings the user did not touch are left out, so the backend keeps the saved ones.
    if (editingConfig) payload = omitUnchangedAdvanced(payload, buildSchemaConfigPayload(configToForm(editingConfig)));
    else ['input_map', 'output_map'].forEach((key) => { if (!Object.keys(payload[key] || {}).length) delete payload[key]; });
    const options = sendSample ? { sampleRecordText: sampleText } : {};

    setSubmitting(true);
    setFormErrors([]);
    try {
      const { data } = editingConfig
        ? await adminAPI.createSchemaConfigVersion(orgId, editingConfig.id, payload, options)
        : await adminAPI.createSchemaConfig(orgId, payload, options);
      // The server's own field list is what counts — report that, not the local preview.
      const serverFields = data?.config?.local_fields?.length ?? 0;
      // Notes (warning_details, or the older plain `warnings`) stay on the page, inline.
      const detailsFromServer = data?.warning_details || data?.config?.warning_details;
      setSaveNotice({ label: payload.label, details: detailsFromServer, plain: data?.warnings, fields: Array.isArray(data?.config?.local_fields) ? data.config.local_fields : [] });
      toast.success(
        `${editingConfig ? `New version saved for "${payload.label}"` : `"${payload.label}" registered`}`
        + (sendSample ? ` — server discovered ${plural(serverFields, 'field')}` : ''),
      );
      if (data?.config?.id) setExpandedFields((s) => ({ ...s, [data.config.id]: sendSample }));
      setFormOpen(false);
      load();
    } catch (err) {
      const status = err?.response?.status;
      if (status === 422) {
        // FastAPI request validation: [{loc, msg}] — show each problem with where it is.
        const detail = Array.isArray(err?.response?.data?.detail) ? err.response.data.detail : [];
        setFormErrors(detail.length
          ? detail.map((d) => `${(d.loc || []).filter((p) => p !== 'body').join('.') || 'request'}: ${d.msg}`)
          : [getApiError(err, 'The server rejected this configuration')]);
        return;
      }
      if (status === 400) {
        const body = err?.response?.data;
        const errors = (Array.isArray(body?.detail?.errors) && body.detail.errors.length ? body.detail.errors : null)
          || (Array.isArray(body?.errors) && body.errors.length ? body.errors : null)
          || [getApiError(err, 'Invalid template')];
        // Duplicate-label rejections belong on the Label field, verbatim; everything else stays in the list.
        const labelErrors = errors.filter((m) => /schema named/i.test(m));
        setLabelServerError(labelErrors[0] || '');
        const rest = errors.filter((m) => !labelErrors.includes(m));
        // A duplicate registration is a 400 from the server too: say what to do about it.
        const duplicate = !editingConfig && rest.some((m) => /already|duplicate|registered/i.test(m));
        setFormErrors(duplicate
          ? [...rest, 'To change an existing registration, edit it (a new version) instead of registering it again.']
          : rest);
        if (duplicate) load(); // show what is registered now
      } else if (status === 409) {
        const serverMessage = getApiError(err, '');
        if (editingConfig) {
          // The row is no longer the newest of its chain (or a concurrent save won): refresh and say so.
          setFormOpen(false);
          setListNotice({ tone: 'error', text: STALE_VERSION_MESSAGE + (serverMessage ? ` (${serverMessage})` : '') });
        } else {
          // Registration refused (for example another active configuration already uses this Dhiway schema).
          setFormErrors([serverMessage || 'Another active configuration already uses this Dhiway template.']);
        }
        load();
      } else {
        toast.error(getApiError(err, 'Failed to save template'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={columns ? '' : 'space-y-3'}>
      {columns && (
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-brand-blue"><Layers size={21} strokeWidth={1.6} /></span>
            <div>
              <h3 className="font-sora text-base font-semibold text-brand-dark">Templates</h3>
              <p className="mt-0.5 text-[13px] text-gray-500 font-inter">Optional custom templates for your batches. Use the default layout or register your own.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowInactive((s) => !s)}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium font-inter text-gray-600 hover:bg-gray-50"
          >
            <EyeOff size={14} /> {showInactive ? 'Hide deactivated' : 'Show deactivated'}
          </button>
        </div>
      )}
      {!columns && <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-brand-dark font-inter">Space and Schema Configuration</p>
          <p className="mt-0.5 text-xs text-gray-400 font-inter">
            Use the organization's own Dhiway space and schema, and its field names, instead of the default layout. Optional — leave empty to keep using the default layout.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowInactive((s) => !s)}
          className="flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold font-inter text-gray-500 hover:bg-gray-50"
        >
          <EyeOff size={12} /> {showInactive ? 'Hide deactivated' : 'Show deactivated'}
        </button>
      </div>}

      {saveNotice && (
        <div className="mb-3 space-y-2">
          <SchemaWarningsList
            details={saveNotice.details}
            plain={saveNotice.plain}
            title={`Saved “${saveNotice.label}”. Notes about this configuration (nothing was blocked):`}
            onDismiss={() => setSaveNotice(null)}
          />
          {saveNotice.fields?.length > 0 && (
            <details className="rounded-xl border border-gray-100 bg-white">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-brand-dark font-inter">
                <span>Fields found in the example <span className="font-normal text-gray-500">— {saveNotice.fields.length} saved for “{saveNotice.label}”</span></span>
                <button type="button" onClick={(e) => { e.preventDefault(); setSaveNotice(null); }} aria-label="Dismiss" className="text-gray-400 hover:text-gray-700"><X size={13} /></button>
              </summary>
              <ul className="max-h-48 divide-y divide-gray-50 overflow-y-auto border-t border-gray-100">
                {saveNotice.fields.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 px-3 py-1 text-[11px] font-inter">
                    <span className="min-w-0 flex-1 truncate font-mono text-brand-dark" title={f.name}>{f.name}</span>
                    <span className="shrink-0 text-gray-500">{f.type || 'string'}</span>
                    {Array.isArray(f.path) && formatServerPath(f.path) !== f.name && <span className="shrink-0 font-mono text-gray-400">{formatServerPath(f.path)}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {listNotice && (
        <div role={listNotice.tone === 'error' ? 'alert' : 'status'} className={`mb-3 flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs font-inter ${listNotice.tone === 'error' ? 'border-red-100 bg-red-50 text-red-700' : listNotice.tone === 'success' ? 'border-green-100 bg-green-50 text-green-700' : 'border-blue-100 bg-blue-50 text-brand-dark'}`}>
          <span>{listNotice.text}</span>
          <button type="button" onClick={() => setListNotice(null)} aria-label="Dismiss" className="shrink-0 opacity-60 hover:opacity-100"><X size={13} /></button>
        </div>
      )}

      {unregistered.length > 0 && (
        <div className="mb-3 rounded-xl border border-amber-100 bg-amber-50/60 p-3">
          <p className="text-xs font-semibold text-amber-800 font-inter">Dhiway Spaces not registered here yet</p>
          <p className="mt-0.5 text-[11px] text-amber-700 font-inter">{columns ? 'These spaces are on the profile but have no template.' : 'These spaces are on the profile but are not registered here.'} Registering one reuses its existing Space ID and Schema ID — nothing is created on Dhiway.</p>
          <ul className="mt-2 space-y-1.5">
            {unregistered.map((row) => (
              <li key={`${row.space_type}-${row.space_id}-${row.schema_id}`} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-2.5 py-1.5 text-[11px] font-inter">
                <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-gray-600">{row.space_type}</span>
                <span className="min-w-0 flex-1 break-all font-mono text-gray-600"><span className="font-inter font-semibold text-gray-500">Space ID</span> {row.space_id}<span className="mx-1.5 text-gray-300">|</span><span className="font-inter font-semibold text-gray-500">Schema ID</span> {row.schema_id}</span>
                <button type="button" onClick={() => openCreate(row.space_type, row)} className="shrink-0 font-semibold text-brand-blue hover:underline">Register</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-8"><RefreshCw size={18} className="animate-spin text-brand-blue" /></div>
      ) : (
        <div className={columns ? 'grid grid-cols-1 gap-3 lg:grid-cols-3' : 'space-y-3'}>
        {SCHEMA_SPACE_TYPE_OPTIONS.map(({ value: spaceType, label: spaceLabel }) => {
          const list = grouped[spaceType] || [];
          const isCollapsed = !!collapsed[spaceType];
          return (
            <div key={spaceType} className={`rounded-xl border overflow-hidden ${columns ? 'border-gray-100 bg-white' : 'border-gray-200'}`}>
              {columns && (() => {
                const TypeIcon = TYPE_ICONS[spaceType] || User;
                const shown = spaceLabel.replace('Legacy / ', '');
                return (
                  <div className="flex items-center gap-3.5 px-4 pb-1 pt-4">
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e8f0fe] text-brand-blue"><TypeIcon size={21} strokeWidth={1.6} /></span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-2 text-[15px] font-semibold text-brand-dark font-inter">{shown}<span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600">{list.length}</span></p>
                      <p className="text-xs text-gray-500 font-inter">{list.length === 0 ? 'Default layout · No custom template' : `${list.length} custom template${list.length === 1 ? '' : 's'}`}</p>
                    </div>
                  </div>
                );
              })()}
              {!columns && <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [spaceType]: !c[spaceType] }))}
                className="flex w-full items-center justify-between gap-2 bg-gray-50/70 px-3.5 py-2.5"
              >
                <span className="flex items-center gap-2 text-xs font-semibold font-inter text-brand-dark">
                  {spaceLabel}
                  <span className="rounded-full bg-gray-200 px-2 py-0.5 text-[10px] font-semibold text-gray-600">{list.length}</span>
                </span>
                {isCollapsed ? <ChevronDown size={14} className="text-gray-400" /> : <ChevronUp size={14} className="text-gray-400" />}
              </button>}
              {(columns || !isCollapsed) && (
                <div className="divide-y divide-gray-100 bg-white">
                  {list.length === 0 ? (
                    columns ? null : <p className="px-3.5 py-3 text-xs text-gray-400 font-inter">No {spaceLabel.toLowerCase()} space and schema configured — using the default layout.</p>
                  ) : (
                    list.map((config) => {
                      const locked = !canManage(config);
                      const defaultRow = onSetDefault && config.is_active !== false ? findRowForConfig(config, dhiwaySpaces) : null;
                      const isDefault = onSetDefault ? !!defaultRow?.default : !!config.is_default;
                      return (
                        <div key={config.id} className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
                          <SchemaConfigThumb orgId={orgId} config={config} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-brand-dark font-inter">{config.label}</span>
                              <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">v{config.version}</span>
                              {isDefault && <span title={onSetDefault ? 'The default configuration of this organization' : 'Read-only: the default is chosen in Dhiway Spaces'}><Badge status="info">Default</Badge></span>}
                              {config.sample_record_stored === true && <span className="shrink-0 rounded-full bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">Sample saved</span>}
                              {config.sample_record_stored === false && <span title="The original sample JSON was not stored — paste it again when editing" className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">Sample missing</span>}
                              {config.is_active !== false && <span className="shrink-0 rounded-full bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">Active</span>}
                              {config.is_active === false && <Badge status="default">Deactivated</Badge>}
                              {config.is_active === false && isLatestVersion(configs, config) && <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-600">Latest version</span>}
                              {locked && (
                                <span title="Managed by SuperAdmin — the organization cannot edit this" className="flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600">
                                  <Lock size={10} /> SuperAdmin-managed
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-gray-500 font-inter">
                              {plural((config.local_fields || []).length, 'field')} · {Object.keys(config.input_map || {}).length} input · {plural(Object.keys(config.output_map || {}).length, 'output mapping')}
                              {(
                                <>
                                  {' · '}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedFields((s) => ({ ...s, [config.id]: !s[config.id] }))}
                                    className="font-semibold text-brand-blue hover:underline"
                                  >
                                    {expandedFields[config.id] ? 'Hide details' : 'Show details'}
                                  </button>
                                </>
                              )}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {defaultRow && !defaultRow.default && (
                              <button
                                type="button" disabled={defaultingId !== null}
                                onClick={() => makeDefault(config, defaultRow)}
                                title="Make this the default configuration of the organization"
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-semibold text-gray-600 font-inter hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700 disabled:opacity-50"
                              >
                                {defaultingId === config.id ? <RefreshCw size={13} className="animate-spin" /> : <Star size={13} />} Set as default
                              </button>
                            )}
                            {config.is_active !== false ? (
                              <button
                                type="button" disabled={locked}
                                onClick={() => openVersion(config)}
                                title="Edit (creates a new version)"
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 text-gray-400 hover:border-brand-blue hover:bg-blue-50 hover:text-brand-blue disabled:opacity-40"
                              >
                                <Pencil size={13} />
                              </button>
                            ) : (
                              <button
                                type="button" disabled={locked || actingId === config.id}
                                onClick={() => handleRestore(config)}
                                title={locked ? 'Managed by SuperAdmin — the organization cannot restore this' : 'Restore (creates a new active version)'}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 text-xs font-semibold text-brand-blue font-inter hover:border-brand-blue hover:bg-blue-50 disabled:opacity-40"
                              >
                                {actingId === config.id ? <RefreshCw size={13} className="animate-spin" /> : <RotateCcw size={13} />} Restore
                              </button>
                            )}
                            {config.is_active && (
                              <button
                                type="button" disabled={locked || actingId === config.id}
                                onClick={() => handleDeactivate(config)}
                                title="Deactivate"
                                className="flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 text-gray-400 hover:border-red-200 hover:bg-red-50 hover:text-red-500 disabled:opacity-40"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                          {config.is_active !== false && (
                            <div className="w-full rounded-lg border border-gray-100 bg-gray-50/40 p-2.5">
                              <p className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-gray-500">Template image</p>
                              <SchemaConfigImagePicker orgId={orgId} config={config} onUploaded={(updated) => { const next = updated?.config || updated; if (next?.id) setConfigs((list) => list.map((c) => (c.id === next.id ? { ...c, ...next } : c))); }} />
                            </div>
                          )}
                          {expandedFields[config.id] && (
                            <div className="w-full space-y-2">
                              <dl className="grid gap-2 rounded-lg border border-gray-100 bg-gray-50/50 p-2.5 sm:grid-cols-2">
                                <div className="min-w-0">
                                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Schema ID</dt>
                                  <dd className="mt-0.5 break-all font-mono text-xs text-brand-dark">{config.schema_id || '—'}</dd>
                                </div>
                                <div className="min-w-0">
                                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Space ID</dt>
                                  <dd className="mt-0.5 break-all font-mono text-xs text-brand-dark">{config.space_id || '—'}</dd>
                                </div>
                              </dl>
                              <SchemaDerivedInfo config={config} />
                            </div>
                          )}
                          {expandedFields[config.id] && (
                            // Exactly what the server stored — names, paths, types and mappings as returned.
                            <div className="grid w-full gap-2 md:grid-cols-3">
                              <div className="rounded-lg border border-gray-100 bg-gray-50/50">
                                <p className="border-b border-gray-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Fields</p>
                                {(config.local_fields || []).length === 0
                                  ? <p className="px-2.5 py-1.5 text-[11px] text-gray-400">None</p>
                                  : config.local_fields.map((f, i) => (
                                    <p key={`${f.name}-${i}`} className="flex flex-wrap gap-x-2 px-2.5 py-1 text-[11px] font-inter">
                                      <span className="font-semibold text-brand-dark">{f.name}</span>
                                      {formatServerPath(f.path) && formatServerPath(f.path) !== f.name && (
                                        <span className="font-mono text-gray-500">{formatServerPath(f.path)}</span>
                                      )}
                                      <span className="text-gray-400">{f.type || 'string'}{f.nullable ? ' · nullable' : ''}{f.required ? ' · required' : ''}</span>
                                      {Array.isArray(f.aliases) && f.aliases.length > 0 && <span className="text-gray-400">aliases: {f.aliases.join(', ')}</span>}
                                    </p>
                                  ))}
                              </div>
                              <div className="rounded-lg border border-gray-100 bg-gray-50/50">
                                <p className="border-b border-gray-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Input mapping (your field → TruMarkZ)</p>
                                {Object.keys(config.input_map || {}).length === 0
                                  ? <p className="px-2.5 py-1.5 text-[11px] text-gray-400">None</p>
                                  : Object.entries(config.input_map).map(([semantic, source]) => (
                                    <p key={semantic} className="px-2.5 py-1 text-[11px] font-inter">
                                      <span className="font-mono text-brand-dark">{source}</span>
                                      <span className="text-gray-400"> → </span>
                                      <span className="font-semibold text-brand-dark">{semantic}</span>
                                    </p>
                                  ))}
                              </div>
                              <div className="rounded-lg border border-gray-100 bg-gray-50/50">
                                <p className="border-b border-gray-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-gray-400">Output mapping (TruMarkZ → Dhiway column)</p>
                                {Object.keys(config.output_map || {}).length === 0
                                  ? <p className="px-2.5 py-1.5 text-[11px] text-gray-400">None — the default {config.space_type} layout is used</p>
                                  : Object.entries(config.output_map).map(([semantic, column]) => (
                                    <p key={semantic} className="px-2.5 py-1 text-[11px] font-inter">
                                      <span className="font-semibold text-brand-dark">{semantic}</span>
                                      <span className="text-gray-400"> → </span>
                                      <span className="font-mono text-brand-dark">{column}</span>
                                    </p>
                                  ))}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                  <div className="px-3.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => openCreate(spaceType)}
                      className="flex items-center gap-1.5 text-xs font-semibold font-inter text-brand-blue hover:underline"
                    >
                      <Plus size={13} /> {columns ? `Register ${spaceLabel.replace('Legacy / ', '').toLowerCase()} template` : `Register a ${spaceLabel.toLowerCase()} configuration`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}

      <Modal
        isOpen={formOpen}
        onClose={() => !submitting && setFormOpen(false)}
        title={editingConfig ? `Edit "${editingConfig.label}" (new version)` : (columns ? 'Register Template' : 'Register Space and Schema Configuration')}
        description={editingConfig
          ? 'Saving creates a new version; the previous active version is replaced. The Space ID and Schema ID stay as registered on Dhiway.'
          : 'The Schema ID and Space ID must already exist on Dhiway — this only registers them here. It never creates a Dhiway Space or changes existing Dhiway IDs.'}
        size="2xl"
        onSubmit={handleSubmit}
        formId="schema-config-form"
      >
        <div className="space-y-4">
          {editLoad.loading && (
            <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-gray-500 font-inter">
              <RefreshCw size={16} className="animate-spin motion-reduce:animate-none text-brand-blue" /> Loading the saved configuration…
            </div>
          )}
          {!editLoad.loading && editLoad.error && (
            <div role="alert" className="space-y-3 rounded-xl border border-red-100 bg-red-50 p-4">
              <p className="text-sm text-red-700 font-inter">{editLoad.error}</p>
              <button type="button" onClick={() => editingConfig && loadForEdit(editingConfig)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline font-inter">
                <RefreshCw size={12} /> Try again
              </button>
            </div>
          )}
          <div className={editBlocked ? 'hidden' : 'space-y-4'}>
          {formErrors.length > 0 && (
            <div className="rounded-xl border border-red-100 bg-red-50 p-3">
              {formErrors.map((e, i) => <p key={i} className="text-xs text-red-600 font-inter">{e}</p>)}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-brand-dark font-inter mb-1.5">Entity Type</label>
              <CustomSelect
                value={form.space_type}
                onChange={(v) => updateForm({
                  // Fields and mappings belong to one entity type; never carry them across a switch.
                  space_type: v, local_fields: [], input_map: [], output_map: [],
                })}
                options={SCHEMA_SPACE_TYPE_OPTIONS}
                disabled={!!editingConfig}
                ariaLabel="Entity type"
              />
            </div>
          </div>

          <Input
            label="Label"
            placeholder={columns ? 'e.g. Acme Corp Default Human Template' : 'e.g. Acme Corp Default Human Configuration'}
            value={form.label}
            error={labelError}
            onChange={(e) => { setLabelServerError(''); updateForm({ label: e.target.value }); }}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input label="Dhiway Schema ID" value={form.schema_id} onChange={(e) => updateForm({ schema_id: e.target.value })} />
            <Input label="Dhiway Space ID" value={form.space_id} onChange={(e) => updateForm({ space_id: e.target.value })} />
          </div>

          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <label htmlFor="schema-config-json" className="flex items-center gap-1.5 text-xs font-medium text-brand-dark font-inter">
                  <Braces size={13} className="text-brand-blue" /> Example JSON / Sample Template
                </label>
                <p className="mt-0.5 text-[11px] text-gray-400 font-inter">
                  Paste one example record — the only JSON you need. It is source data, not a Dhiway template: every field is found with its exact
                  name and type (nested objects and arrays too), but nothing is registered on Dhiway. Fields TruMarkZ fills itself, such as identity,
                  created_time and images, are never asked for.
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-blue font-inter hover:bg-blue-50">
                  <Upload size={12} /> Upload .json
                  <input type="file" accept=".json,application/json" onChange={loadSampleFile} className="sr-only" />
                </label>
                <button
                  type="button"
                  onClick={insertExample}
                  className="rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-blue font-inter hover:bg-blue-50"
                >
                  Insert example
                </button>
              </div>
            </div>
            <textarea
              id="schema-config-json"
              value={jsonText}
              onChange={(e) => { setJsonText(e.target.value); if (jsonErrors.length) setJsonErrors([]); }}
              placeholder='{"name": "…", "third+party+qr1": "…", "contact": {"city": "…"}, "skills": ["…"]}'
              rows={10}
              spellCheck={false}
              className="mt-2 w-full resize-y rounded-xl border border-gray-200 bg-gray-50/60 p-3 font-mono text-[11px] leading-relaxed text-brand-dark outline-none placeholder:font-inter placeholder:text-gray-400 focus:border-brand-blue focus:bg-white"
            />
            {editingConfig && sampleStored === false && (
              <p role="status" className="mt-1.5 rounded-lg border border-amber-100 bg-amber-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800 font-inter">
                The original sample JSON wasn’t stored — paste it again to update the fields. The current fields and mappings are still shown under Advanced settings.
              </p>
            )}

            {(jsonErrors.length > 0 || box.kind === 'invalid') && (
              <div className="mt-2 rounded-lg border border-red-100 bg-red-50 px-2.5 py-2">
                {(jsonErrors.length ? jsonErrors : [box.error]).map((e, i) => (
                  <p key={i} className="text-[11px] text-red-600 font-inter">{e}</p>
                ))}
              </div>
            )}

            {box.kind === 'config' && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/60 px-2.5 py-2">
                <p className="text-[11px] text-brand-dark font-inter">
                  This looks like a configuration JSON (local_fields / input_map / output_map), not a sample record.
                </p>
                <button type="button" onClick={applyConfigJson} className="rounded-lg bg-brand-blue px-3 py-1.5 text-[11px] font-semibold text-white font-inter hover:bg-blue-700">
                  Apply configuration
                </button>
              </div>
            )}

            {discovery && (
              <div className="mt-2 rounded-lg border border-gray-100 bg-white">
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 px-2.5 py-1.5">
                  <p className="text-[11px] font-semibold text-brand-dark font-inter">
                    {discovery.fields.length
                      ? <>{plural(discovery.fields.length, 'field')} found<span className="font-normal text-gray-400"> — names and types are read from your example</span></>
                      : <>This record is empty<span className="font-normal text-gray-400"> — it has no fields, so it won’t be sent</span></>}
                  </p>
                  {jsonText && (
                    <button type="button" onClick={() => resetJson('')} className="text-[11px] font-semibold text-gray-500 font-inter hover:text-brand-dark">
                      Clear
                    </button>
                  )}
                </div>
                {discovery.duplicates.length > 0 && (
                  <p className="border-b border-amber-100 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-700 font-inter">
                    Repeated key{discovery.duplicates.length === 1 ? '' : 's'} in the sample: {discovery.duplicates.join(', ')} — each is listed once.
                  </p>
                )}
                <ul className="max-h-44 divide-y divide-gray-50 overflow-y-auto">
                  {discovery.fields.map((f) => (
                    <li key={f.path} className="flex items-center gap-2 px-2.5 py-1 text-[11px] font-inter" style={{ paddingLeft: 10 + (f.depth - 1) * 12 }}>
                      <span className="min-w-0 flex-1 truncate font-mono text-brand-dark" title={f.path}>{f.path}</span>
                      <span className="shrink-0 text-gray-400">{f.types.length > 1 ? 'mixed' : f.types[0]}</span>
                      {f.mappable
                        ? <span className="shrink-0 rounded bg-green-50 px-1.5 py-0.5 text-[10px] font-semibold text-green-700">mappable</span>
                        : <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-semibold text-gray-500">{f.note}</span>}
                    </li>
                  ))}
                </ul>
                <p className="border-t border-gray-100 px-2.5 py-1.5 text-[11px] text-gray-400 font-inter">
                  Every path here, nested ones included, becomes a field on the server. Only a top-level field holding a plain
                  value can be picked for an input mapping, because a mapping stores one source field name.
                </p>
              </div>
            )}
          </div>

          {isSuperAdminViewer && (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <label htmlFor="dhiway-schema-json" className="flex items-center gap-1.5 text-xs font-medium text-brand-dark font-inter">
                  <Braces size={13} className="text-brand-blue" /> Actual Dhiway template JSON <span className="font-normal text-gray-500">(optional, authoritative)</span>
                </label>
                <p className="mt-0.5 text-[11px] text-gray-500 font-inter">
                  Optional. The real JSON of the Dhiway schema behind this Schema ID. When stored it is authoritative: only the fields it declares
                  are sent to Dhiway, and its required fields are checked before anything is sent. TruMarkZ cannot fetch it from Dhiway, so it is
                  only ever what is pasted here. The example above is compared with it when you save.
                  {editingConfig ? ' The stored template is kept unless you paste a new one or remove it explicitly; a blank box never removes it.' : ''}
                </p>
              </div>
              <label className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-blue font-inter hover:bg-blue-50">
                <Upload size={12} /> Upload .json
                <input type="file" accept=".json,application/json" onChange={loadSchemaFile} className="sr-only" />
              </label>
            </div>
            {editingConfig && form.dhiway_schema_original.trim() && (
              form.clear_dhiway_schema ? (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-100 bg-red-50 px-2.5 py-2">
                  <p className="text-[11px] text-red-700 font-inter">The stored Dhiway template will be removed when you save this version.</p>
                  <button type="button" onClick={() => updateForm({ clear_dhiway_schema: false })} className="text-[11px] font-semibold text-brand-blue hover:underline font-inter">Undo</button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => { if (window.confirm('Remove the stored Dhiway template from this configuration when you save? The built-in layout is used without it.')) updateForm({ clear_dhiway_schema: true, dhiway_schema_text: '' }); }}
                  className="mt-2 text-[11px] font-semibold text-red-600 hover:underline font-inter"
                >
                  Remove stored Dhiway template
                </button>
              )
            )}
            <textarea
              id="dhiway-schema-json"
              disabled={form.clear_dhiway_schema}
              value={form.dhiway_schema_text}
              onChange={(e) => { updateForm({ dhiway_schema_text: e.target.value }); if (formErrors.length) setFormErrors([]); }}
              placeholder='{"properties": {"name": {"type": "string"}}, "required": ["name"]}'
              rows={6}
              spellCheck={false}
              className="mt-2 w-full resize-y rounded-xl border border-gray-200 bg-gray-50/60 p-3 font-mono text-[11px] leading-relaxed text-brand-dark outline-none placeholder:font-inter placeholder:text-gray-400 focus:border-brand-blue focus:bg-white"
            />
            {schemaBox.kind === 'invalid' && <p role="alert" className="mt-1.5 text-[11px] text-red-600 font-inter">{schemaBox.error}</p>}
            {schemaView && (
              <p className="mt-1.5 text-[11px] text-gray-600 font-inter">
                <span className="font-semibold text-green-700">Valid template.</span>{' '}
                {schemaView.properties.length} field{schemaView.properties.length === 1 ? '' : 's'} on the certificate
                {schemaView.required.length ? ` (${schemaView.required.length} required)` : ''}: <span className="font-mono">{schemaView.properties.slice(0, 12).join(', ')}{schemaView.properties.length > 12 ? '…' : ''}</span>
              </p>
            )}
          </div>
          )}

          <details className="group rounded-xl border border-gray-200 bg-white" open={false}>
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-brand-dark font-inter">
              <span>Advanced settings <span className="font-normal text-gray-500">— aliases, required flags, descriptions, input mapping and output mapping</span></span>
              <ChevronDown size={14} className="shrink-0 text-gray-400 transition-transform group-open:rotate-180" />
            </summary>
            <div className="space-y-5 border-t border-gray-100 px-3.5 py-3.5">
          <div>
            <p className="text-xs font-medium text-brand-dark font-inter">Input mapping</p>
            <p className="mt-0.5 mb-2 text-[11px] text-gray-400 font-inter">
              Which of your fields feeds each {form.space_type} field at upload time.
              {discovery
                ? ' Choose from the fields found in your sample.'
                : sourceKeys.length
                  ? ' Choose from the fields saved on this configuration, or paste a sample record.'
                  : ' Paste a sample record above to choose from its fields.'}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {mappingRows.map((semantic) => (
                <div key={semantic} className="flex items-center gap-2">
                  <span className="w-[120px] shrink-0 truncate text-[11px] font-medium text-brand-dark font-inter" title={semantic}>
                    {semantic}
                  </span>
                  <CustomSelect
                    value={currentInputs[semantic] || ''}
                    onChange={(v) => setMapping(semantic, v)}
                    options={mappingOptions(semantic)}
                    searchable={mappingOptions(semantic).length > 8}
                    searchPlaceholder="Search your fields…"
                    ariaLabel={`Source field for ${semantic}`}
                    className="min-w-0 flex-1 [&>button]:h-9 [&>button]:text-xs"
                  />
                </div>
              ))}
            </div>

            <p className="mt-2 text-[11px] text-gray-500 font-inter">
              Fields:{' '}
              {willSendSample
                ? `discovered by the server from this sample when you save${keptLocalFields ? ` (replacing the current ${keptLocalFields})` : ''}`
                : keptLocalFields
                  ? `${keptLocalFields} kept from this configuration${discovery ? ' (the pasted record is empty, so it is not sent)' : ''}`
                  : 'none yet — paste a sample record'}
              {' · '}Output mapping: {keptOutputs ? `${plural(keptOutputs, 'field')} kept` : 'none — records use the default Dhiway field names'}.
              {' '}Dhiway output names are never guessed; set them by pasting a configuration JSON.
            </p>
          </div>


              {form.local_fields.some((f) => f.name?.trim()) && !(sampleChanged && willSendSample) && (
                <div>
                  <p className="text-xs font-medium text-brand-dark font-inter">Fields</p>
                  <p className="mt-0.5 mb-2 text-[11px] text-gray-500 font-inter">Aliases are other column names an upload may use for a field (separated by commas). A required field must have a value in every uploaded record.</p>
                  <ul className="space-y-1.5">
                    {form.local_fields.map((field, index) => (field.name?.trim() ? (
                      <li key={`${field.name}-${index}`} className="flex flex-wrap items-center gap-2">
                        <span className="w-[140px] shrink-0 truncate font-mono text-[11px] text-brand-dark" title={field.name}>{field.name}</span>
                        <input
                          aria-label={`Aliases for ${field.name}`}
                          value={field.aliasesText}
                          onChange={(e) => setAliases(index, e.target.value)}
                          placeholder="Aliases, e.g. Emp Name, Employee"
                          className="h-8 min-w-[140px] flex-1 rounded-lg border border-gray-200 px-2.5 text-xs font-inter outline-none focus:border-brand-blue"
                        />
                        <input
                          aria-label={`Description for ${field.name}`}
                          value={field.description || ''}
                          onChange={(e) => setFieldProp(index, { description: e.target.value })}
                          placeholder="Description"
                          className="h-8 min-w-[120px] flex-1 rounded-lg border border-gray-200 px-2.5 text-xs font-inter outline-none focus:border-brand-blue"
                        />
                        <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-gray-600 font-inter">
                          <input type="checkbox" checked={!!field.required} onChange={(e) => setFieldProp(index, { required: e.target.checked })} className="accent-blue-600" aria-label={`${field.name} is required`} /> Required
                        </label>
                      </li>
                    ) : null))}
                  </ul>
                </div>
              )}

              <div>
                <p className="text-xs font-medium text-brand-dark font-inter">Output mapping (manual)</p>
                <p className="mt-0.5 mb-2 text-[11px] text-gray-500 font-inter">
                  Which Dhiway property receives each TruMarkZ field. Entries here override the automatic ones the server derives from the Dhiway template.
                </p>
                <datalist id="dhiway-output-columns">
                  {(schemaView?.properties || []).map((name) => <option key={name} value={name} />)}
                </datalist>
                <ul className="space-y-1.5">
                  {form.output_map.map((row, index) => {
                    const auto = editingConfig && row.key && outputMapSource(editingConfig, row.key) === 'automatic';
                    return (
                      <li key={index} className="flex items-center gap-2">
                        <input aria-label="TruMarkZ field" list="schema-semantic-fields" value={row.key} onChange={(e) => setOutputRow(index, { key: e.target.value })} placeholder="TruMarkZ field" className="h-8 w-[150px] shrink-0 rounded-lg border border-gray-200 px-2.5 text-xs font-inter outline-none focus:border-brand-blue" />
                        <span className="text-gray-400">→</span>
                        <input aria-label="Dhiway property" list="dhiway-output-columns" value={row.value} onChange={(e) => setOutputRow(index, { value: e.target.value })} placeholder="Dhiway property" className="h-8 min-w-0 flex-1 rounded-lg border border-gray-200 px-2.5 font-mono text-xs outline-none focus:border-brand-blue" />
                        {auto && <span className="shrink-0 rounded-full bg-green-50 px-2 py-0.5 text-[10px] font-semibold text-green-700">Automatic</span>}
                        <button type="button" onClick={() => removeOutputRow(index)} aria-label="Remove this output mapping" className="shrink-0 text-gray-400 hover:text-red-500"><X size={14} /></button>
                      </li>
                    );
                  })}
                </ul>
                <datalist id="schema-semantic-fields">{knownFields.map((name) => <option key={name} value={name} />)}</datalist>
                <button type="button" onClick={addOutputRow} className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-brand-blue hover:underline font-inter"><Plus size={13} /> Add an output mapping</button>
              </div>
            </div>
          </details>

          <p className="text-[11px] text-gray-500 font-inter">
            {columns ? `The default ${form.space_type} template is chosen in Dhiway Spaces, not here.` : 'The default configuration is set with “Set as default” on its card, not here.'}
            {editingConfig?.is_default ? ' This configuration is currently the default.' : ''}
          </p>
          </div>
        </div>

        <Modal.Footer className="flex justify-end gap-2">
          <button type="button" onClick={() => setFormOpen(false)} disabled={submitting} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-600 font-inter hover:bg-gray-50 disabled:opacity-50">Cancel</button>
          <button type="submit" form="schema-config-form" disabled={submitting || editBlocked} className="rounded-xl bg-brand-blue px-4 py-2.5 text-sm font-medium text-white font-inter hover:bg-blue-700 disabled:opacity-60">
            {submitting ? 'Saving…' : editingConfig ? 'Save New Version' : 'Register'}
          </button>
        </Modal.Footer>
      </Modal>
    </div>
  );
};

export default OrgSchemaConfigsPanel;
