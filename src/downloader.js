import { chromium } from 'playwright';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sourcePath, rawDir, logsDir, ensureDirs, writeJsonAtomic, appendJsonl, maskSignedUrl, downloadJpeg, randomDelay, isValidImage } from './utils.js';
import { resolvePages } from './pages.js';

export async function recon(url, options = {}) {
  const { chromePath, headed = false, outputDir } = options;
  const launchOptions = {
    headless: !headed,
    args: ['--disable-dev-shm-usage'],
  };
  if (chromePath) launchOptions.executablePath = chromePath;

  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    deviceScaleFactor: 1,
    locale: 'ja-JP',
    acceptDownloads: false,
  });
  const page = await context.newPage();

  const images = [];
  const otherResponses = [];
  const failures = [];
  const consoleMessages = [];
  let sequence = 0;

  page.on('response', (response) => {
    const headers = response.headers();
    const record = {
      sequence: ++sequence,
      timestamp: new Date().toISOString(),
      status: response.status(),
      statusText: response.statusText(),
      url: response.url(),
      resourceType: response.request().resourceType(),
      method: response.request().method(),
      contentType: headers['content-type'] || null,
      contentLength: headers['content-length'] || null,
      cacheControl: headers['cache-control'] || null,
      frameUrl: response.frame()?.url() || null,
    };
    if ((record.contentType || '').toLowerCase().startsWith('image/')) {
      images.push(record);
    } else if (/json|javascript|html|octet-stream|text\/plain/.test(record.contentType || '')) {
      otherResponses.push(record);
    }
  });
  page.on('requestfailed', (request) => {
    failures.push({
      timestamp: new Date().toISOString(),
      url: request.url(),
      resourceType: request.resourceType(),
      error: request.failure(),
    });
  });
  page.on('console', (message) => {
    consoleMessages.push({ type: message.type(), text: message.text() });
  });
  page.on('pageerror', (error) => {
    consoleMessages.push({ type: 'pageerror', text: String(error) });
  });

  const navigation = { targetUrl: url };
  try {
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
    navigation.status = response?.status() || null;
    navigation.finalUrl = page.url();
    await page.waitForTimeout(20000);
  } catch (error) {
    navigation.error = String(error);
  }

  const summary = {
    navigation,
    title: await page.title().catch(() => null),
    finalUrl: page.url(),
    viewport: page.viewportSize(),
    frameCount: page.frames().length,
    frames: [],
  };

  for (const frame of page.frames()) {
    const frameSummary = await frame.evaluate(() => {
      const rectFor = (element) => {
        const r = element.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const styleFor = (element) => {
        const s = getComputedStyle(element);
        return {
          display: s.display,
          visibility: s.visibility,
          opacity: s.opacity,
          position: s.position,
          zIndex: s.zIndex,
          overflow: s.overflow,
          pointerEvents: s.pointerEvents,
        };
      };
      const all = [...document.querySelectorAll('*')];
      const backgrounds = all
        .filter((element) => getComputedStyle(element).backgroundImage !== 'none')
        .slice(0, 200)
        .map((element) => ({
          tag: element.tagName,
          id: element.id || null,
          className: typeof element.className === 'string' ? element.className : null,
          backgroundImage: getComputedStyle(element).backgroundImage,
          rect: rectFor(element),
          style: styleFor(element),
        }));
      const candidateText = all
        .filter((element) => {
          if (element.children.length > 0) return false;
          const text = (element.textContent || '').trim();
          return text.length > 0 && /[\u3040-\u30ff\u3400-\u9fff]/.test(text);
        })
        .slice(0, 300)
        .map((element) => ({
          tag: element.tagName,
          id: element.id || null,
          className: typeof element.className === 'string' ? element.className : null,
          text: (element.textContent || '').trim().slice(0, 1000),
        }));
      return {
        url: location.href,
        title: document.title,
        bodyText: (document.body?.innerText || '').slice(0, 30000),
        htmlLength: document.documentElement.outerHTML.length,
        images: [...document.images].map((image) => ({
          src: image.src,
          currentSrc: image.currentSrc,
          alt: image.alt || null,
          id: image.id || null,
          className: typeof image.className === 'string' ? image.className : null,
          naturalWidth: image.naturalWidth,
          naturalHeight: image.naturalHeight,
          complete: image.complete,
          rect: rectFor(image),
          style: styleFor(image),
        })),
        canvases: [...document.querySelectorAll('canvas')].map((canvas) => ({
          id: canvas.id || null,
          className: typeof canvas.className === 'string' ? canvas.className : null,
          width: canvas.width,
          height: canvas.height,
          rect: rectFor(canvas),
          style: styleFor(canvas),
          attributes: Object.fromEntries([...canvas.attributes].map((a) => [a.name, a.value])),
        })),
        backgrounds,
        svgCount: document.querySelectorAll('svg').length,
        textNodes: [...document.querySelectorAll('text')].slice(0, 200).map((element) => ({
          text: element.textContent,
          attributes: Object.fromEntries([...element.attributes].map((a) => [a.name, a.value])),
        })),
        candidateText,
        iframes: [...document.querySelectorAll('iframe')].map((iframe) => ({
          src: iframe.src,
          id: iframe.id || null,
          className: iframe.className || null,
          rect: rectFor(iframe),
        })),
        scripts: [...document.scripts].map((script) => script.src).filter(Boolean),
        links: [...document.querySelectorAll('a')].slice(0, 200).map((a) => ({
          text: (a.innerText || a.textContent || '').trim().slice(0, 300),
          href: a.href,
          id: a.id || null,
          className: a.className || null,
        })),
        buttons: [...document.querySelectorAll('button, input[type="button"], input[type="submit"], [role="button"]')]
          .slice(0, 200)
          .map((element) => ({
            tag: element.tagName,
            text: (element.innerText || element.value || element.textContent || '').trim().slice(0, 300),
            id: element.id || null,
            className: typeof element.className === 'string' ? element.className : null,
            title: element.getAttribute('title'),
            ariaLabel: element.getAttribute('aria-label'),
            rect: rectFor(element),
          })),
      };
    }).catch((error) => ({ url: frame.url(), evaluationError: String(error) }));
    summary.frames.push(frameSummary);
  }

  // Save artifacts to outputDir/logs/ if provided, otherwise current directory
  const baseDir = outputDir ? join(outputDir, 'logs') : '.';
  await mkdir(baseDir, { recursive: true });
  await page.screenshot({ path: join(baseDir, 'viewer.png'), fullPage: true }).catch(() => {});
  const content = await page.content();
  // Mask signed query strings in page.html
  const maskedContent = maskSignedUrlInHtml(content);
  await writeFile(join(baseDir, 'page.html'), maskedContent);

  const result = {
    navigation,
    title: summary.title,
    frameCount: summary.frameCount,
    imageResponseCount: images.length,
    imageResponses: images.map(maskSignedUrlInRecord),
    failures,
    frames: summary.frames.map((frame) => ({
      url: frame.url,
      title: frame.title,
      bodyText: frame.bodyText?.slice(0, 3000),
      images: frame.images,
      canvases: frame.canvases,
      backgrounds: frame.backgrounds?.slice(0, 30),
      svgCount: frame.svgCount,
      textNodeCount: frame.textNodes?.length,
      candidateTextCount: frame.candidateText?.length,
      iframes: frame.iframes,
      buttons: frame.buttons,
      evaluationError: frame.evaluationError,
    })),
  };

  // Write masked logs to outputDir/logs/
  if (outputDir) {
    const logsDir = join(outputDir, 'logs');
    await writeFile(join(logsDir, 'recon.json'), JSON.stringify(result, null, 2));
    await writeFile(join(logsDir, 'network-images.json'), JSON.stringify(images.map(maskSignedUrlInRecord), null, 2));
    await writeFile(join(logsDir, 'request-failures.json'), JSON.stringify(failures, null, 2));
    await writeFile(join(logsDir, 'console.json'), JSON.stringify(consoleMessages, null, 2));
  }

  await browser.close();
  return result;
}

function maskSignedUrlInRecord(record) {
  if (!record || !record.url) return record;
  return { ...record, url: maskSignedUrl(record.url) };
}

function maskSignedUrlInHtml(html) {
  if (!html) return html;
  // Mask signed query strings in URLs within the HTML
  const regex = /https:\/\/[^"'\s]*\?(Policy|Signature|Key-Pair-Id)=[^"'\s]*/g;
  return html.replace(regex, (match) => {
    const url = new URL(match);
    const search = url.search;
    if (!search) return match;
    const masked = search.substring(0, 40) + '...' + search.slice(-10);
    return url.origin + url.pathname + masked;
  });
}

export async function deriveSignedTemplate(url, options = {}) {
  const { chromePath, headed = false } = options;
  const launchOptions = {
    headless: !headed,
    args: ['--disable-dev-shm-usage'],
  };
  if (chromePath) launchOptions.executablePath = chromePath;

  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    locale: 'ja-JP',
    acceptDownloads: false,
  });
  const page = await context.newPage();

  const templatePromise = page.waitForResponse(
    (response) => /\/images\/1\/\d+\.jpg$/.test(new URL(response.url()).pathname) && response.status() === 200,
    { timeout: 90000 }
  );

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });

  const templateResponse = await templatePromise;
  const templateUrl = new URL(templateResponse.url());
  const match = templateUrl.pathname.match(/^(.*\/images\/1\/)\d+\.jpg$/);
  if (!match || !templateUrl.search) {
    await browser.close();
    throw new Error('Could not derive signed image URL template');
  }

  const prefix = templateUrl.origin + match[1];
  const signature = templateUrl.search;

  await browser.close();
  return { prefix, signature, templateUrl: templateResponse.url() };
}

export async function downloadBook(url, outputDir, options = {}) {
  const {
    chromePath,
    headed = false,
    pageRanges,
  } = options;

  const launchOptions = {
    headless: !headed,
    args: ['--disable-dev-shm-usage'],
  };
  if (chromePath) launchOptions.executablePath = chromePath;

  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({
    viewport: { width: 1600, height: 1000 },
    locale: 'ja-JP',
    acceptDownloads: false,
  });
  const page = await context.newPage();

  const imageLog = [];
  page.on('response', (response) => {
    const type = (response.headers()['content-type'] || '').toLowerCase();
    if (type.startsWith('image/')) imageLog.push({ status: response.status(), url: response.url(), contentType: type });
  });

  // Capture responses via page.on('response') to avoid waitForResponse race conditions
  let infoResponse = null;
  let templateResponse = null;
  const infoPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for contentinfo.json')), 90000);
    page.on('response', (response) => {
      try {
        if (new URL(response.url()).pathname.endsWith('/contentinfo.json') && response.status() === 200) {
          clearTimeout(timer);
          infoResponse = response;
          resolve(response);
        }
      } catch {}
    });
  });
  const templatePromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout waiting for source image response')), 90000);
    page.on('response', (response) => {
      try {
        // Match both JPEG and PNG source images from the book's image directory
        if (/\/images\/1\/\d+\.(jpg|png)$/i.test(new URL(response.url()).pathname) && response.status() === 200) {
          clearTimeout(timer);
          templateResponse = response;
          resolve(response);
        }
      } catch {}
    });
  });

  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });

  await infoPromise;
  const infoText = await infoResponse.text();
  const info = JSON.parse(infoText);
  const total = Number(info.total);
  if (!Number.isInteger(total) || total < 1 || total > 1000) {
    await browser.close();
    throw new Error(`Unexpected total: ${info.total}`);
  }

  await templatePromise;
  const templateUrl = new URL(templateResponse.url());
  const match = templateUrl.pathname.match(/^(.*\/images\/1\/)(\d+)\.(jpg|png)$/i);
  if (!match || !templateUrl.search) {
    await browser.close();
    throw new Error('Could not derive signed source URL template');
  }
  const prefix = templateUrl.origin + match[1];
  const ext = match[3].toLowerCase(); // 'jpg' or 'png'
  const signature = templateUrl.search;

  const viewerState = await page.frames().find((f) => f.url().includes('/pdfViewer/actibook.html')).evaluate(() => ({
    bodyText: document.body?.innerText || '',
    images: document.images.length,
    canvases: [...document.querySelectorAll('canvas')].map((c) => ({ id: c.id, width: c.width, height: c.height })),
    bookBackgrounds: [...document.querySelectorAll('[id^="book_page_"]')].map((e) => ({ id: e.id, background: getComputedStyle(e).backgroundImage })),
    textElementCount: document.querySelectorAll('text, [class*="text" i], [id*="text" i]').length,
  }));

  await page.close();

  const out = outputDir;
  await ensureDirs(out);
  const raw = rawDir(out);
  const logs = logsDir(out);

  const manifestFile = join(logs, 'downloads.jsonl');
  const failuresFile = join(logs, 'failures.json');
  const progressFile = join(logs, 'progress.json');
  let failures = {};
  try { failures = JSON.parse(await readFile(failuresFile, 'utf8')); } catch {}

  const pages = pageRanges ? resolvePages(pageRanges, total) : Array.from({ length: total }, (_, i) => i + 1);

  const updateProgress = async (lastSource) => {
    const missing = [];
    for (const n of pages) if (!await isValidImage(sourcePath(raw, n, ext))) missing.push(n);
    writeJsonAtomic(progressFile, { total: pages.length, present: pages.length - missing.length, missing, lastSource, updatedAt: new Date().toISOString() });
    writeJsonAtomic(join(logs, 'failures.json'), failures);
  };

  const appendManifest = (record) => appendJsonl(manifestFile, record);

  const failedPages = [];

  for (const n of pages) {
    const filename = sourcePath(raw, n, ext);
    if (await isValidImage(filename)) {
      const stat = await import('node:fs/promises').then(fs => fs.stat(filename));
      appendManifest({ source: n, status: 'skipped_valid_existing', bytes: stat.size });
      updateProgress(n);
      continue;
    }

    const sourceUrl = `${prefix}${n}.${ext}${signature}`;
    let saved = false;
    let lastError = null;

    for (let attempt = 1; attempt <= 3 && !saved; attempt++) {
      try {
        const bytes = await downloadJpeg(context, sourceUrl, sourcePath(raw, n, ext), {});
        saved = true;
        appendManifest({ source: n, status: 'downloaded', attempt, bytes });
        console.log(`[${pages.indexOf(n) + 1}/${pages.length}] downloaded ${sourcePath(raw, n, ext)} (${bytes} bytes, attempt ${attempt})`);
      } catch (error) {
        lastError = String(error);
        console.error(`[${pages.indexOf(n) + 1}/${pages.length}] attempt ${attempt} failed: ${lastError}`);
        if (attempt < 3) await randomDelay();
      }
    }

    if (!saved) {
      failedPages.push({ source: n, error: lastError, attempts: 3 });
      console.error(`[${pages.indexOf(n) + 1}/${pages.length}] FAILED after 3 attempts: ${lastError}`);
    }
    updateProgress(n);
    await randomDelay();
  }

  const missing = [];
  for (const n of pages) if (!(await isValidImage(sourcePath(raw, n, ext)))) missing.push(n);

  const summary = { total: pages.length, missing, failures: failedPages };
  await writeJsonAtomic(join(logs, 'download-summary.json'), summary);
  await writeJsonAtomic(join(logs, 'network-images.json'), imageLog);
  await writeJsonAtomic(join(logs, 'recon.json'), { entryUrl: url, navigationStatus: null, total, hasText: null, viewerState });

  await browser.close();
  if (missing.length) process.exitCode = 2;
  return summary;
}