import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveBrowserPath, launchBrowser } from '../src/browser.js';

test('resolveBrowserPath: returns --chrome-path when provided', async () => {
  const path = await resolveBrowserPath({
    chromePath: '/custom/path/chromium',
    exists: async () => true,
  });
  assert.equal(path, '/custom/path/chromium');
});

test('resolveBrowserPath: returns CHROME_PATH when no --chrome-path', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: { CHROME_PATH: '/env/path/chromium' },
    exists: async () => true,
  });
  assert.equal(path, '/env/path/chromium');
});

test('resolveBrowserPath: resolves system browser on Linux via which()', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: {},
    platform: 'linux',
    exists: async () => false,
    which: async (cmd) => cmd === 'google-chrome-stable' ? '/usr/bin/google-chrome-stable' : undefined,
  });
  assert.equal(path, '/usr/bin/google-chrome-stable');
});

test('resolveBrowserPath: falls back to /usr/bin path on Linux', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: {},
    platform: 'linux',
    exists: async (p) => p === '/usr/bin/chromium',
    which: async () => undefined,
  });
  assert.equal(path, '/usr/bin/chromium');
});

test('resolveBrowserPath: returns first system browser found on Windows', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: {
      ProgramFiles: 'C:\\Program Files',
      'ProgramFiles(x86)': 'C:\\Program Files (x86)',
      LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local',
    },
    platform: 'win32',
    exists: async (p) => p === 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  });
  assert.equal(path, 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
});

test('resolveBrowserPath: returns first system browser found on macOS', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: {},
    platform: 'darwin',
    exists: async (p) => p === '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  });
  assert.equal(path, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
});

test('resolveBrowserPath: returns null when no browser found', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: {},
    platform: 'linux',
    exists: async () => false,
    which: async () => undefined,
  });
  assert.equal(path, null);
});

test('resolveBrowserPath: uses default which() to search PATH on Linux', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: { PATH: '/opt/custom/bin:/usr/local/bin' },
    platform: 'linux',
    exists: async (p) => p === '/opt/custom/bin/chromium',
    // no custom which - use the default PATH scanner
  });
  assert.equal(path, '/opt/custom/bin/chromium');
});

test('resolveBrowserPath: falls back to /usr/bin when PATH is empty', async () => {
  const path = await resolveBrowserPath({
    chromePath: undefined,
    env: { PATH: '' },
    platform: 'linux',
    exists: async (p) => p === '/usr/bin/chromium',
    // no custom which
  });
  assert.equal(path, '/usr/bin/chromium');
});

test('launchBrowser: throws helpful error when no browser found', async () => {
  try {
    await launchBrowser({
      chromePath: undefined,
      headed: false,
      verbose: false,
    });
    assert.fail('should have thrown');
  } catch (err) {
    assert.ok(err.message.includes('No Chromium/Chrome browser found'));
    assert.ok(err.message.includes('--chrome-path'));
    assert.ok(err.message.includes('CHROME_PATH'));
    assert.ok(err.message.includes('npx playwright install chromium'));
  }
});
