import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDefaultsFrom, batchSdcSpaceId, findLinkedConfig, findRowForConfig, isEmptyDhiwayRow, normalizeDhiwayDetails, resolveDhiwaySpaceId, mergeSchemaConfigSpaces, setDefaultRow } from './dhiway.js';

const cfg = (extra) => ({ is_active: true, is_default: false, space_type: 'human', space_id: 'sp-1', schema_id: 'sc-1', ...extra });

test('a schema configuration\'s space and schema are added to Dhiway Spaces once', () => {
  const { rows, changed } = mergeSchemaConfigSpaces([], [cfg({ is_default: true }), cfg({ label: 'second, same ids' })]);
  assert.equal(changed, true);
  assert.deepEqual(rows, [{ space_id: 'sp-1', schema_id: 'sc-1', space_type: 'human', default: true }]);
  assert.equal(mergeSchemaConfigSpaces(rows, [cfg({ is_default: true })]).changed, false, 'already there — nothing to do');
});

test('existing rows are kept; a new type does not add a second default; a configuration never changes the default (Dhiway Spaces owns it)', () => {
  const existing = [{ space_id: 'old', schema_id: 'old-s', space_type: 'human', default: true }, { space_id: 'p', schema_id: 'p-s', space_type: 'product', default: true }];
  const { rows } = mergeSchemaConfigSpaces(existing, [cfg({ is_default: true }), cfg({ space_type: 'warranty', space_id: 'w', schema_id: 'w-s' })]);
  assert.deepEqual(rows.map((r) => [r.space_type, r.space_id, r.default]), [
    ['human', 'old', true], ['product', 'p', true], ['human', 'sp-1', false], ['warranty', 'w', false],
  ]);
  const notDefault = mergeSchemaConfigSpaces(existing, [cfg()]).rows;
  assert.equal(notDefault.find((r) => r.space_id === 'old').default, true, 'a non-default config never steals the default');
  assert.equal(notDefault.find((r) => r.space_id === 'sp-1').default, false);
});

test('deactivated or incomplete configs are never added', () => {
  const { rows, changed } = mergeSchemaConfigSpaces([], [cfg({ is_active: false }), cfg({ space_id: '' }), cfg({ space_type: 'vehicle' })]);
  assert.equal(changed, false);
  assert.deepEqual(rows, []);
});

test('a batch uses the space it recorded, then its frozen schema configuration, and only then the legacy list', () => {
  const legacy = resolveDhiwaySpaceId([{ space_id: 'legacy-space', default: true }], 'human');
  assert.equal(batchSdcSpaceId({ space_id: 'issued-space', resolved_template: { space_id: 'schema-space' } }, legacy), 'issued-space');
  assert.equal(batchSdcSpaceId({ resolved_template: { space_id: 'schema-space' } }, legacy), 'schema-space');
  assert.equal(batchSdcSpaceId({}, legacy), 'legacy-space');
  assert.equal(batchSdcSpaceId(null, legacy), 'legacy-space');
});

test('an org set up only through a Schema Configuration still resolves its space', () => {
  const noLegacyRows = resolveDhiwaySpaceId([], 'human');
  assert.equal(noLegacyRows, '');
  assert.equal(batchSdcSpaceId({ resolved_template: { space_id: 'fca1f91b1-88a0-4459-9e22-9bb2289c05da' } }, noLegacyRows), 'fca1f91b1-88a0-4459-9e22-9bb2289c05da');
  assert.equal(batchSdcSpaceId(undefined, noLegacyRows), '');
});

test('a Dhiway Spaces row is linked to the active template with the same IDs and type, never by guess', () => {
  const row = { space_id: 'sp-1', schema_id: 'sc-1', space_type: 'human', default: true };
  const main = cfg({ label: 'Main Human Verify' });
  assert.equal(findLinkedConfig(row, [main]).label, 'Main Human Verify');
  assert.equal(findLinkedConfig({ ...row, space_type: '' }, [main]), null, 'a legacy row without a type is a different row, as in the sync');
  assert.equal(findLinkedConfig(row, [cfg({ space_type: 'product' })]), null, 'another type');
  assert.equal(findLinkedConfig(row, [cfg({ schema_id: 'sc-2' })]), null, 'another schema');
  assert.equal(findLinkedConfig(row, [cfg({ space_id: 'sp-2' })]), null, 'another space');
  assert.equal(findLinkedConfig(row, [cfg({ is_active: false })]), null, 'a deactivated template does not link');
  assert.equal(findLinkedConfig({ space_id: '', schema_id: '', space_type: 'human' }, [cfg({ space_id: '', schema_id: '' })]), null, 'an empty row is not linked');
  assert.equal(findLinkedConfig(row, []), null);
  assert.equal(findLinkedConfig(row, undefined), null);
});

test('there is ONE default for the whole organization', () => {
  const rows = [
    { space_id: 'h1', schema_id: 'a', space_type: 'human', default: true, schema_variant: 'human_5qr' },
    { space_id: 'h2', schema_id: 'b', space_type: 'human', default: false },
    { space_id: 'p1', schema_id: 'c', space_type: 'product', default: false },
  ];
  const next = setDefaultRow(rows, rows[2]);
  assert.deepEqual(next.map((r) => r.default), [false, false, true], 'every other row, of any type, is not the default');
  assert.equal(next[0].schema_variant, 'human_5qr', 'other row metadata is kept');
  assert.deepEqual(rows.map((r) => r.default), [true, false, false], 'the input is not changed');
});

test('the first Product or Warranty template does not create a second default; it is the default only when there is none', () => {
  const human = [{ space_id: 'sp-1', schema_id: 'sc-1', space_type: 'human', default: true }];
  const withProduct = mergeSchemaConfigSpaces(human, [cfg(), cfg({ space_type: 'product', space_id: 'p', schema_id: 'ps' }), cfg({ space_type: 'warranty', space_id: 'w', schema_id: 'ws' })]);
  assert.deepEqual(withProduct.rows.map((r) => r.default), [true, false, false]);
  const none = mergeSchemaConfigSpaces([], [cfg({ space_type: 'product', space_id: 'p', schema_id: 'ps' }), cfg({ space_type: 'warranty', space_id: 'w', schema_id: 'ws' })]);
  assert.deepEqual(none.rows.map((r) => r.default), [true, false], 'only the very first row of an empty list');
});

test('the backend\'s saved list decides the default flags; unknown rows are not the default', () => {
  const form = [
    { space_id: 'h1', schema_id: 'a', space_type: 'human', default: true },
    { space_id: 'p1', schema_id: 'c', space_type: 'product', default: false },
    { space_id: 'typed', schema_id: 'x', space_type: 'human', default: true },
  ];
  const saved = [{ space_id: 'h1', schema_id: 'a', space_type: 'human', default: false }, { space_id: 'p1', schema_id: 'c', space_type: 'product', default: true }];
  assert.deepEqual(applyDefaultsFrom(form, saved).map((r) => r.default), [false, true, false]);
  assert.equal(applyDefaultsFrom(form, []), form, 'no saved default: nothing to take over');
  assert.equal(applyDefaultsFrom(form, undefined), form);
});

test('normalizing keeps schema_variant and any other field the backend sent, after the fixed keys', () => {
  const [row] = normalizeDhiwayDetails([{ schema_variant: 'human_5qr', default: true, space_type: 'Human', schema_id: ' s ', space_id: ' p ', note: 'x' }]);
  assert.deepEqual(Object.keys(row), ['space_id', 'schema_id', 'default', 'space_type', 'schema_variant', 'note']);
  assert.equal(row.space_id, 'p');
  assert.equal(row.schema_id, 's');
  assert.equal(row.space_type, 'human');
  assert.equal(row.schema_variant, 'human_5qr');
  assert.deepEqual(Object.keys(normalizeDhiwayDetails([{ space_id: 'a', schema_id: 'b' }])[0]), ['space_id', 'schema_id', 'default'], 'a legacy row stays without a type');
});

test('a manual row with nothing typed in is empty; a partly filled one is not', () => {
  assert.equal(isEmptyDhiwayRow({ space_id: '', schema_id: '  ', space_type: 'human' }), true);
  assert.equal(isEmptyDhiwayRow({ space_id: 'sp', schema_id: '' }), false);
  assert.equal(isEmptyDhiwayRow({ space_id: '', schema_id: 'sc' }), false);
});

test('a template edited into new Space / Schema IDs takes its row along, keeping its default', () => {
  const v1 = cfg({ id: 'v1', is_active: false, space_id: 'sp-1', schema_id: 'sc-1' });
  const v2 = cfg({ id: 'v2', previous_version_id: 'v1', space_id: 'sp-9', schema_id: 'sc-9' });
  const rows = [{ space_id: 'sp-1', schema_id: 'sc-1', space_type: 'human', default: true, schema_variant: 'human_5qr' }, { space_id: 'manual', schema_id: 'm', space_type: 'human', default: false }];
  const { rows: next, changed } = mergeSchemaConfigSpaces(rows, [v2], [v1, v2]);
  assert.equal(changed, true);
  assert.deepEqual(next, [{ space_id: 'sp-9', schema_id: 'sc-9', space_type: 'human', default: true, schema_variant: 'human_5qr' }, rows[1]]);
  // without the history the old row would stay and a second one would be added
  assert.equal(mergeSchemaConfigSpaces(rows, [v2]).rows.length, 3);
  // through several versions
  const v3 = cfg({ id: 'v3', previous_version_id: 'v2', space_id: 'sp-9', schema_id: 'sc-10' });
  assert.deepEqual(mergeSchemaConfigSpaces(rows, [v3], [v1, { ...v2, is_active: false }, v3]).rows[0], { space_id: 'sp-9', schema_id: 'sc-10', space_type: 'human', default: true, schema_variant: 'human_5qr' });
  // a row already carrying the new IDs is never duplicated, and an unchanged version changes nothing
  const both = [...rows, { space_id: 'sp-9', schema_id: 'sc-9', space_type: 'human', default: false }];
  assert.equal(mergeSchemaConfigSpaces(both, [v2], [v1, v2]).rows.length, 3);
  const same = cfg({ id: 'v2b', previous_version_id: 'v1', space_id: 'sp-1', schema_id: 'sc-1' });
  assert.equal(mergeSchemaConfigSpaces(rows, [same], [v1, same]).changed, false);
});

test('a template finds the Dhiway row that carries its IDs, and only that one', () => {
  const rows = [{ space_id: 'sp-1', schema_id: 'sc-1', space_type: 'human', default: true }, { space_id: 'sp-1', schema_id: 'sc-1', space_type: 'product', default: false }];
  assert.equal(findRowForConfig(cfg(), rows), rows[0]);
  assert.equal(findRowForConfig(cfg({ space_type: 'product' }), rows), rows[1]);
  assert.equal(findRowForConfig(cfg({ schema_id: 'other' }), rows), null);
  assert.equal(findRowForConfig(cfg({ is_active: false }), rows), null, 'a deactivated template has no row to make the default');
  assert.equal(findRowForConfig(cfg(), []), null);
  assert.equal(findRowForConfig(cfg(), undefined), null);
});
