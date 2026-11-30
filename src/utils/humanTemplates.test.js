import test from 'node:test';
import assert from 'node:assert/strict';
import { ORG_DEFAULT_CHOICE, resolveTemplateChoice, templateChoiceOf, templateOptions } from './humanTemplates.js';

const config = (label, extra = {}) => ({ id: `id-${label}`, label, is_active: true, is_default: false, ...extra });

test('without any configured template only the standard one is offered', () => {
  const options = templateOptions([]);
  assert.deepEqual(options.map((o) => [o.name, o.label]), [['Standard template', '']]);
});

test('with a default, the default comes first and the standard template is not offered', () => {
  const options = templateOptions([config('Staff card'), config('Driver card', { is_default: true })]);
  assert.deepEqual(options.map((o) => o.label), ['Driver card', 'Staff card']);
});

test('without a default, the standard template stays selectable beside the configured ones', () => {
  assert.deepEqual(templateOptions([config('Staff card'), config('Old', { is_active: false })]).map((o) => o.label), ['', 'Staff card']);
});

test('the default is preselected; a saved choice is found again by its name', () => {
  const options = templateOptions([config('Staff card'), config('Driver card', { is_default: true })]);
  assert.equal(resolveTemplateChoice(options, null).option.label, 'Driver card');
  assert.equal(resolveTemplateChoice(options, null).status, 'default');
  const saved = templateChoiceOf(options[1], 'u1');
  assert.deepEqual(saved, { ownerId: 'u1', id: 'id-Staff card', label: 'Staff card', name: 'Staff card' });
  assert.equal(resolveTemplateChoice(options, saved).option.label, 'Staff card');
});

test('a new version keeps the choice; a rename is followed by ID', () => {
  const saved = { id: 'id-Staff card', label: 'Staff card' };
  assert.equal(resolveTemplateChoice(templateOptions([config('Staff card', { id: 'v2' })]), saved).option.id, 'v2');
  assert.equal(resolveTemplateChoice(templateOptions([config('Employee card', { id: 'id-Staff card' })]), saved).option.label, 'Employee card');
});

test('a removed template is reported, never swapped for another', () => {
  const options = templateOptions([config('Driver card', { is_default: true })]);
  assert.deepEqual(resolveTemplateChoice(options, { id: 'gone', label: 'Staff card' }), { status: 'missing', option: null });
  // the standard template chosen earlier is no longer what an empty name means once a default exists
  assert.equal(resolveTemplateChoice(options, { id: 'standard', label: '' }).status, 'missing');
});

test('choosing the organization default while the list was unavailable resolves to the default', () => {
  const options = templateOptions([config('Driver card', { is_default: true })]);
  assert.equal(resolveTemplateChoice(options, ORG_DEFAULT_CHOICE).option.label, 'Driver card');
});
