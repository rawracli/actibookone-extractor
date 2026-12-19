import { chromium } from 'playwright';

const LINUX_BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome-stable',
  'google-chrome',
  'microsoft-edge-stable',
];

const WINDOWS_PATHS = [
  '%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe',
  '%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe',
  '%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe',
  '%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe',
  '%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe',
];

const MACOS_PATHS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

/**
 * Resolve a browser executable path following the documented priority order.
 *
 * @param {object} options
 * @param {string|undefined} options.chromePath - --chrome-path CLI option value
 * @param {object} [options.env=process.env] - environment object for CHROME_PATH
 * @param {string} [options.platform=process.platform] - Node platform string
 * @param {Function} [options.exists=fs.exists] - injectable fs.exists(path) -> Promise<boolean>
 * @param {Function} [options.which=PATH-scanner] - injectable which(cmd) -> Promise<string|undefined>, searches the PATH of env
 * @returns {Promise<string|null>} resolved path, or null when nothing is found
 */
export async function resolveBrowserPath({
  chromePath,
  env = process.env,
  platform = process.platform,
  exists = async (path) => {
    const { access } = await import('node:fs/promises');
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  },
  which = async (cmd) => {
    const { delimiter, join } = await import('node:path');
    for (const dir of (env.PATH || '').split(delimiter).filter(Boolean)) {
      const candidate = join(dir, cmd);
      if (await exists(candidate)) return candidate;
    }
    return undefined;
  },
} = {}) {
  // 1. --chrome-path option
  if (chromePath) return chromePath;

  // 2. CHROME_PATH environment variable
  if (env && env.CHROME_PATH) return env.CHROME_PATH;

  // 3. Playwright's bundled Chromium (only if the file really exists)
  try {
    const bundled = chromium.executablePath();
    if (await exists(bundled)) return bundled;
  } catch {}

  // 4. System browser
  if (platform === 'linux') {
    for (const name of LINUX_BROWSERS) {
      try {
        const found = await which(name);
        if (found) return found;
      } catch {}
    }
    for (const path of LINUX_BROWSERS.map((n) => `/usr/bin/${n}`)) {
      if (await exists(path)) return path;
    }
  } else if (platform === 'win32') {
    for (const pattern of WINDOWS_PATHS) {
      const expanded = pattern.replace(/%([^%]+)%/g, (_m, key) => env[key] || '');
      if (await exists(expanded)) return expanded;
    }
  } else if (platform === 'darwin') {
    for (const path of MACOS_PATHS) {
      if (await exists(path)) return path;
    }
  }

  return null;
}

/**
 * Launch a Chromium browser for Playwright.
 *
 * Search order: --chrome-path → CHROME_PATH → Playwright bundled → system browser.
 *
 * @param {object} options
 * @param {string|undefined} options.chromePath - --chrome-path CLI option value
 * @param {boolean} [options.headed=false] - run headed (visible) browser
 * @param {boolean} [options.verbose=false] - print the resolved path
 * @returns {Promise<import('playwright').Browser>}
 */
export async function launchBrowser({ chromePath, headed = false, verbose = false } = {}) {
  const resolved = await resolveBrowserPath({ chromePath });

  if (!resolved) {
    const hint = process.platform === 'win32'
      ? 'Microsoft Edge is already installed on Windows; point --chrome-path at msedge.exe.'
      : 'On Arch Linux: sudo pacman -S chromium, then pass --chrome-path /usr/bin/chromium.';
    throw new Error(
      'No Chromium/Chrome browser found. ' +
      'Pass --chrome-path /path/to/chrome, or set CHROME_PATH=/path/to/chrome, ' +
      'or run npx playwright install chromium. ' +
      hint
    );
  }

  if (verbose) {
    console.log(`[browser] using: ${resolved}`);
  }

  return await chromium.launch({
    executablePath: resolved,
    headless: !headed,
    args: ['--disable-dev-shm-usage'],
  });
}
