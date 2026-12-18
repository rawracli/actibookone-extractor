import test from 'node:test';
import assert from 'node:assert/strict';

import { sourceFileName } from '../src/naming.js';
import { parsePages, resolvePages } from '../src/pages.js';

test('sourceFileName uses stable zero-padded JPEG names', () => {
  assert.equal(sourceFileName(1), 'source_001.jpg');
  assert.equal(sourceFileName(10), 'source_010.jpg');
  assert.equal(sourceFileName(100), 'source_100.jpg');
  assert.throws(() => sourceFileName(0), /positive integer/);
  assert.throws(() => sourceFileName(1.5), /positive integer/);
});

test('parsePages expands, deduplicates, and sorts ranges', () => {
  assert.deepEqual(parsePages('1-3,5,5,8-9'), [1, 2, 3, 5, 8, 9]);
  assert.deepEqual(parsePages(' 4, 2, 6-7 '), [2, 4, 6, 7]);
});

test('parsePages rejects malformed ranges', () => {
  for (const value of ['', '0', '3-1', 'a', '-']) {
    assert.throws(() => parsePages(value), /Invalid page (selection|number|range)/);
  }
});

test('resolvePages defaults to all pages and validates bounds', () => {
  assert.deepEqual(resolvePages(undefined, 3), [1, 2, 3]);
  assert.deepEqual(resolvePages('1,3', 3), [1, 3]);
  assert.throws(() => resolvePages('4', 3), /outside the available range/);
});

test('accepts odd total page count', () => {
  assert.deepEqual(resolvePages(undefined, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(resolvePages('1,3,5', 5), [1, 3, 5]);
  assert.throws(() => resolvePages('6', 5), /outside the available range/);
});
