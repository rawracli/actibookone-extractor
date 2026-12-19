import test from 'node:test';
import assert from 'node:assert/strict';
import { writeJsonAtomic } from '../src/utils.js';
import { maskSignedUrl } from '../src/utils.js';
import { isValidJpeg } from '../src/utils.js';
import { defaultPdfName } from '../src/utils.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeFile, readFile, unlink } from 'node:fs/promises';

test('writeJsonAtomic writes atomically and produces valid JSON', async () => {
  const file = join(tmpdir(), `atomic-test-${Date.now()}.json`);
  await writeJsonAtomic(file, { a: 1, b: 'test' });
  const content = await readFile(file, 'utf8');
  assert.deepEqual(JSON.parse(content), { a: 1, b: 'test' });
  await unlink(file).catch(() => {});
});

test('maskSignedUrl truncates the query string', () => {
  const url = 'https://example.com/images/1/10.jpg?POLICY=abc123&SIGNATURE=def456&KEY-PAIR-ID=APKA123';
  const masked = maskSignedUrl(url);
  assert.ok(masked.startsWith('https://example.com/images/1/10.jpg?'));
  assert.ok(masked.includes('...'));
  assert.notEqual(masked, url);
});

test('maskSignedUrl handles URLs without query', () => {
  const url = 'https://example.com/images/1/10.jpg';
  const masked = maskSignedUrl(url);
  assert.equal(masked, url);
});

test('isValidJpeg accepts valid JPEG (SOI + EOI)', async () => {
  const file = join(tmpdir(), `valid-${Date.now()}.jpg`);
  const validJpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.alloc(1000, 0x00),  // At least 1000 bytes total
    Buffer.from([0xff, 0xd9]),
  ]);
  await writeFile(file, validJpeg);
  const ok = await isValidJpeg(file);
  assert.equal(ok, true);
  await unlink(file).catch(() => {});
});

test('isValidJpeg rejects missing SOI', async () => {
  const file = join(tmpdir(), `bad-soi-${Date.now()}.jpg`);
  const bad = Buffer.concat([
    Buffer.from([0x00, 0x00]),
    Buffer.alloc(100, 0x00),
    Buffer.from([0xff, 0xd9]),
  ]);
  await writeFile(file, bad);
  const ok = await isValidJpeg(file);
  assert.equal(ok, false);
  await unlink(file).catch(() => {});
});

test('isValidJpeg rejects missing EOI', async () => {
  const file = join(tmpdir(), `bad-eoi-${Date.now()}.jpg`);
  const bad = Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.alloc(100, 0x00),
    Buffer.from([0x00, 0x00]),
  ]);
  await writeFile(file, bad);
  const ok = await isValidJpeg(file);
  assert.equal(ok, false);
  await unlink(file).catch(() => {});
});

test('defaultPdfName uses the folder name as the PDF name', () => {
  assert.equal(defaultPdfName('/home/user/output/123456'), '123456.pdf');
  assert.equal(defaultPdfName('/tmp/ab-test/book-id'), 'book-id.pdf');
  assert.equal(defaultPdfName('./mybook'), 'mybook.pdf');
});
