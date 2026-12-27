'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chord, defaults, loadKeys, resolve } = require('../src/shortcuts.js');

test('all editing commands have unique default shortcuts and aliases', () => {
  const keys = defaults();
  assert.equal(Object.keys(keys).length, 28);
  assert.equal(resolve(keys, 'V', false), 'chooseClips');
  assert.equal(resolve(keys, 'Ctrl+G', false), 'chooseGroup');
  for (const [id, values] of Object.entries(keys)) {
    assert.ok(values[0]);
    for (const key of values.filter(Boolean)) assert.equal(resolve(keys, key, false), id);
  }
  assert.equal(resolve(keys, 'Ctrl+Shift+Z'), 'redo');
  assert.equal(resolve(keys, 'Backspace'), 'drop');
  assert.equal(resolve(keys, 'Ctrl+Delete'), 'removeMember');
  assert.equal(resolve(keys, 'Alt+ArrowUp'), 'previous');
  assert.equal(resolve(keys, 'Alt+ArrowDown'), 'next');
});
test('the new group shortcut preserves a previous Ctrl+G binding', () => {
  const keys = defaults();
  delete keys.chooseGroup;
  keys.play = ['Ctrl+G', ''];
  const restored = loadKeys(JSON.stringify(keys));
  assert.equal(resolve(restored, 'Ctrl+G', false), 'play');
  assert.deepEqual(restored.chooseGroup, ['', '']);
});

test('adding the clip tool preserves a previously assigned V key', () => {
  const keys = defaults();
  delete keys.chooseClips;
  keys.play = ['V', ''];
  const restored = loadKeys(JSON.stringify(keys));
  assert.equal(resolve(restored, 'V', false), 'play');
  assert.deepEqual(restored.chooseClips, ['', '']);
});

test('keyboard combinations normalize shifted punctuation, modifiers and letter case', () => {
  assert.equal(chord({ key: ' ' }), 'Space');
  assert.equal(chord({ key: 's', ctrlKey: true }), 'Ctrl+S');
  assert.equal(chord({ key: 'S', ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+S');
  assert.equal(chord({ key: '+', code: 'Equal', shiftKey: true }), 'Shift+=');
  assert.equal(chord({ key: 'ArrowRight', shiftKey: true }), 'Shift+ArrowRight');
  assert.equal(chord({ key: 'Control', ctrlKey: true }), '');
  assert.equal(chord({ key: 'i', metaKey: true }), '');
});

test('input fields retain editing keys while undo and redo use editor history', () => {
  const keys = defaults();
  for (const key of ['S', 'L', 'Space', 'Home', 'Delete', 'Backspace', 'Ctrl+Delete', 'Shift+ArrowLeft']) {
    assert.equal(resolve(keys, key, true), undefined);
  }
  keys.undo = ['U', ''];
  keys.redo = ['Ctrl+C', ''];
  assert.equal(resolve(keys, 'Ctrl+C', true), undefined);
  assert.equal(resolve(keys, 'Ctrl+Z', true), 'undo');
  assert.equal(resolve(keys, 'Ctrl+Shift+Z', true), 'redo');
  assert.equal(resolve(keys, 'Ctrl+Y', true), 'redo');
  assert.equal(resolve(keys, 'Ctrl+S', true), 'save');
});

test('saved shortcuts round-trip, preserving intentionally cleared slots', () => {
  const keys = defaults();
  keys.play = ['Q', 'Ctrl+Alt+Shift+F12'];
  keys.split = ['', ''];
  const restored = loadKeys(JSON.stringify(keys));
  assert.deepEqual(restored, keys);
  assert.equal(resolve(restored, 'Q'), 'play');
  assert.equal(resolve(restored, 'S'), undefined);
  assert.equal(resolve(restored, 'Space'), undefined);
});

test('invalid settings and collisions fall back to a working default map', () => {
  for (const raw of [
    null,
    '{',
    '{"play":"K"}',
    '{"play":["Ctrl+S",""]}',
    '{"play":["Ctrl+Ctrl+K",""]}',
    '{"play":["Alt+F4",""]}',
  ]) {
    assert.deepEqual(loadKeys(raw), defaults());
  }
});
