const VALID_SPACE_TYPES = ['human', 'product', 'warranty'];

export const DHIWAY_SPACE_TYPE_OPTIONS = [
  { value: '', label: 'Legacy / Human' },
  { value: 'human', label: 'Human' },
  { value: 'product', label: 'Product' },
  { value: 'warranty', label: 'Warranty' },
];

export const normalizeDhiwaySpaceType = (value) => {
  const normalized = String(value || '').trim().toLowerCase();
  return VALID_SPACE_TYPES.includes(normalized) ? normalized : '';
};

export const getDhiwaySpaceTypeLabel = (value) =>
  DHIWAY_SPACE_TYPE_OPTIONS.find((option) => option.value === normalizeDhiwaySpaceType(value))?.label ||
  DHIWAY_SPACE_TYPE_OPTIONS[0].label;

export const normalizeDhiwayDetail = (row = {}) => {
  const space_id = String(row.space_id || '').trim();
  const schema_id = String(row.schema_id || '').trim();
  const space_type = normalizeDhiwaySpaceType(row.space_type);

  // Everything else on the row (for example schema_variant) travels along unchanged, after the fixed keys.
  const { space_id: _s, schema_id: _c, default: _d, space_type: _t, ...extras } = row;
  const normalized = {
    space_id,
    schema_id,
    default: !!row.default,
  };
  if (space_type) normalized.space_type = space_type;
  Object.assign(normalized, extras);

  if (space_type) normalized.space_type = space_type;
  return normalized;
};

export const normalizeDhiwayDetails = (rows = []) =>
  (Array.isArray(rows) ? rows : []).map(normalizeDhiwayDetail);

export const resolveDhiwayDetailForType = (rows = [], requestedType = 'human') => {
  const list = Array.isArray(rows) ? rows.filter(Boolean) : [];
  if (list.length === 0) return null;

  const normalizedType = normalizeDhiwaySpaceType(requestedType);
  const typedRows = normalizedType
    ? list.filter((row) => normalizeDhiwaySpaceType(row.space_type) === normalizedType)
    : [];

  if (typedRows.some((row) => row.default)) {
    return typedRows.find((row) => row.default) || typedRows[0] || null;
  }

  if (typedRows.length > 0) {
    return typedRows[0];
  }

  if (normalizedType === 'human') {
    const legacyRows = list.filter((row) => !normalizeDhiwaySpaceType(row.space_type));
    if (legacyRows.some((row) => row.default)) {
      return legacyRows.find((row) => row.default) || legacyRows[0] || null;
    }
    if (legacyRows.length > 0) {
      return legacyRows[0];
    }
  }

  if (list.some((row) => row.default)) {
    return list.find((row) => row.default) || list[0] || null;
  }

  return list[0] || null;
};

export const resolveDhiwaySpaceId = (rows = [], requestedType = 'human') =>
  resolveDhiwayDetailForType(rows, requestedType)?.space_id || '';

// An organization has ONE default Dhiway configuration across all types (the backend sets every other
// entry to default: false). Same IDs and type identify a row.
const sameIds = (a, b) => String(a.space_id || '').trim() === String(b.space_id || '').trim()
  && String(a.schema_id || '').trim() === String(b.schema_id || '').trim()
  && normalizeDhiwaySpaceType(a.space_type) === normalizeDhiwaySpaceType(b.space_type);

// Makes `target` the only default. Every other field of every row is kept.
export const setDefaultRow = (rows = [], target = {}) => rows.map((r) => ({ ...r, default: sameIds(r, target) }));

// Takes the default flags from the saved list the backend answered with, and nothing else: rows the
// backend does not know (unsaved manual entries) are not the default while it has one.
export const applyDefaultsFrom = (rows = [], authoritative = []) => {
  const saved = Array.isArray(authoritative) ? authoritative : [];
  if (!saved.some((r) => r.default)) return rows;
  return rows.map((r) => ({ ...r, default: saved.some((a) => a.default && sameIds(a, r)) }));
};

// A manual row with nothing typed in it.
export const isEmptyDhiwayRow = (row = {}) => !String(row.space_id || '').trim() && !String(row.schema_id || '').trim();

// The Dhiway Spaces row that carries a template's Space ID and Schema ID (the reverse of findLinkedConfig).
export const findRowForConfig = (config = {}, rows = []) => (Array.isArray(rows) ? rows : []).find((r) => r && findLinkedConfig(r, [config])) || null;

// The active template (schema configuration) a Dhiway Spaces row is the same as: same space_id,
// schema_id and space type. Rows without one were entered by hand.
export const findLinkedConfig = (row = {}, configs = []) => (Array.isArray(configs) ? configs : []).find((c) => c
  && c.is_active !== false
  && String(c.space_id || '').trim() === String(row.space_id || '').trim()
  && String(c.schema_id || '').trim() === String(row.schema_id || '').trim()
  && normalizeDhiwaySpaceType(c.space_type) === normalizeDhiwaySpaceType(row.space_type)
  && String(row.space_id || '').trim() && String(row.schema_id || '').trim()) || null;

// Brings every active Schema Configuration's space/schema into the org's Dhiway Spaces list
// (dhiways_details), so both lists agree. Rows already present — same space_id, schema_id and
// space_type — are left alone, so nothing is ever duplicated. A newly added row is default only if
// the organization has no default at all yet (there is ONE global default); an existing default is never
// changed from a configuration. Returns the updated rows and whether anything changed.
// `history` (optional): every loaded configuration, inactive ones included. A template that was edited
// into a new version with different Space / Schema IDs takes its row along: the row that carries the
// old IDs is updated in place (its default flag kept), not left behind next to a new one.
export const mergeSchemaConfigSpaces = (rows = [], configs = [], history = []) => {
  const next = normalizeDhiwayDetails(rows).map((r) => ({ ...r }));
  let changed = false;
  const sameRow = (r, c) =>
    r.space_id === c.space_id && r.schema_id === c.schema_id && normalizeDhiwaySpaceType(r.space_type) === c.space_type;

  const all = Array.isArray(history) ? history : [];
  const clean = (c) => ({ space_id: String(c.space_id || '').trim(), schema_id: String(c.schema_id || '').trim(), space_type: normalizeDhiwaySpaceType(c.space_type) });
  (Array.isArray(configs) ? configs : []).filter((c) => c && c.is_active !== false).forEach((active) => {
    const now = clean(active);
    if (!now.space_id || !now.schema_id || !now.space_type) return;
    const seen = new Set([active.id]);
    let before = all.find((c) => c.id === active.previous_version_id);
    for (let step = 0; before && !seen.has(before.id) && step < 25; step += 1) {
      seen.add(before.id);
      const old = clean(before);
      const row = next.find((r) => sameRow(r, old));
      if (row && !(old.space_id === now.space_id && old.schema_id === now.schema_id && old.space_type === now.space_type) && !next.some((r) => sameRow(r, now))) {
        row.space_id = now.space_id;
        row.schema_id = now.schema_id;
        row.space_type = now.space_type;
        changed = true;
      }
      before = all.find((c) => c.id === before.previous_version_id);
    }
  });

  (Array.isArray(configs) ? configs : [])
    .filter((c) => c && c.is_active !== false && String(c.space_id || '').trim() && String(c.schema_id || '').trim())
    .map((c) => ({
      space_id: String(c.space_id).trim(),
      schema_id: String(c.schema_id).trim(),
      space_type: normalizeDhiwaySpaceType(c.space_type),
      is_default: !!c.is_default,
    }))
    .filter((c) => c.space_type)
    .forEach((c) => {
      let row = next.find((r) => sameRow(r, c));
      if (!row) {
        row = { space_id: c.space_id, schema_id: c.schema_id, space_type: c.space_type, default: !next.some((r) => r.default) };
        next.push(row);
        changed = true;
      }
      // The default is owned by Dhiway Spaces alone: a configuration's is_default is read-only here and
      // never changes which row is the default.
    });

  return { rows: next, changed };
};

// The Dhiway space a batch's certificates actually live in, from the batch's own
// verification_progress.sdc: the space recorded when SDCs were generated, else the space of the
// schema configuration frozen onto the batch at creation (sdc.resolved_template), and only then
// `fallback` — the org's legacy Dhiway Spaces list. An org set up only through Schema
// Configurations has no legacy row, so falling back first would search the wrong space.
export const batchSdcSpaceId = (sdcInfo, fallback = '') =>
  String(sdcInfo?.space_id || sdcInfo?.resolved_template?.space_id || fallback || '').trim();
