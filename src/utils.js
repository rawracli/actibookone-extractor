import { basename, join, resolve } from 'node:path';
import { mkdir, writeFile, access, constants, unlink } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';

export function defaultOutputDir(contentId) {
  return resolve(process.cwd(), 'output', contentId);
}

export function defaultPdfName(bookDir) {
  // <book-dir>/<name-of-book-dir>.pdf
  return basename(resolve(bookDir)) + '.pdf';
}

export function rawDir(outputDir) {
  return join(outputDir, 'raw');
}

export function logsDir(outputDir) {
  return join(outputDir, 'logs');
}

export function sourcePath(rawDir, page, ext = 'jpg') {
  return join(rawDir, `source_${String(page).padStart(3, '0')}.${ext}`);
}

export async function ensureDirs(outputDir) {
  await mkdir(rawDir(outputDir), { recursive: true });
  await mkdir(logsDir(outputDir), { recursive: true });
}

export async function writeJsonAtomic(file, value) {
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(value, null, 2) + '\n');
  await access(file, constants.F_OK).then(() => true).catch(() => false);
  await unlink(file).catch(() => {});
  await rename(tmp, file);
}

export function maskSignedUrl(url) {
  try {
    const u = new URL(url);
    const search = u.search;
    if (!search) return url;
    const masked = search.substring(0, 40) + '...' + search.slice(-10);
    return u.origin + u.pathname + masked;
  } catch {
    return url;
  }
}

export function validateActibookUrl(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.host !== 'saas.actibookone.com') return null;
  if (!u.pathname.startsWith('/content/detail')) return null;
  const params = new URLSearchParams(u.search);
  if (!params.get('param')) return null;
  return u;
}

export function extractContentId(url) {
  const u = validateActibookUrl(url);
  if (!u) return null;
  const params = new URLSearchParams(u.search);
  const raw = params.get('param');
  if (!raw) return null;
  try {
    const obj = JSON.parse(Buffer.from(raw, 'base64').toString());
    return String(obj.contentNum ?? obj.content_num ?? 'unknown');
  } catch {
    return null;
  }
}

export async function isValidJpeg(path) {
  try {
    const stat = await import('node:fs/promises').then(fs => fs.stat(path));
    if (stat.size < 1000) return false;
    const fd = await import('node:fs/promises').then(fs => fs.open(path, 'r'));
    const start = Buffer.alloc(2);
    const end = Buffer.alloc(2);
    await fd.read(start, 0, 2, 0);
    await fd.read(end, 0, 2, stat.size - 2);
    await fd.close();
    return start[0] === 0xff && start[1] === 0xd8 && end[0] === 0xff && end[1] === 0xd9;
  } catch {
    return false;
  }
}

export async function isValidPng(path) {
  try {
    const stat = await import('node:fs/promises').then(fs => fs.stat(path));
    if (stat.size < 100) return false;
    const fd = await import('node:fs/promises').then(fs => fs.open(path, 'r'));
    const header = Buffer.alloc(8);
    await fd.read(header, 0, 8, 0);
    await fd.close();
    return header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47 &&
           header[4] === 0x0d && header[5] === 0x0a && header[6] === 0x1a && header[7] === 0x0a;
  } catch {
    return false;
  }
}

export async function isValidImage(path) {
  // Check magic bytes to determine actual format, regardless of extension
  try {
    const fd = await import('node:fs/promises').then(fs => fs.open(path, 'r'));
    const header = Buffer.alloc(8);
    await fd.read(header, 0, 8, 0);
    await fd.close();
    // PNG magic: 89 50 4E 47 0D 0A 1A 0A
    if (header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) {
      return isValidPng(path);
    }
    // JPEG magic: FF D8
    if (header[0] === 0xff && header[1] === 0xd8) {
      return isValidJpeg(path);
    }
    return false;
  } catch {
    return false;
  }
}

export async function downloadJpeg(session, url, dest, headers) {
  const response = await session.request.get(url, {
    timeout: 60000,
    failOnStatusCode: false,
    headers: {
      Accept: 'image/*,*/*;q=0.8',
      Referer: 'https://saas.actibookone.com/',
      ...headers,
    },
  });
  const body = await response.body();
  const contentType = response.headers()['content-type'] || '';
  if (response.status() !== 200) {
    throw new Error(`HTTP ${response.status()}`);
  }
  if (!contentType.toLowerCase().startsWith('image/')) {
    throw new Error(`Unexpected Content-Type: ${contentType}`);
  }
  const tmp = `${dest}.part`;
  const { default: fs } = await import('node:fs/promises');
  await fs.writeFile(tmp, body);
  if (!(await isValidImage(tmp))) {
    throw new Error(`Invalid or truncated image (${body.length} bytes)`);
  }
  await import('node:fs/promises').then(fs => fs.rename(tmp, dest));
  return body.length;
}

export async function appendJsonl(file, record) {
  const { default: fs } = await import('node:fs/promises');
  await fs.appendFile(file, JSON.stringify({ timestamp: new Date().toISOString(), ...record }) + '\n');
}

export function randomDelay(minMs = 1000, maxMs = 2000) {
  return sleep(minMs + Math.floor(Math.random() * (maxMs - minMs + 1)));
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

export function formatDuration(ms) {
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}m ${rem}s`;
}

export async function makeProgressLogger(total) {
  let done = 0;
  const start = Date.now();
  return {
    log(page, bytes) {
      done++;
      const elapsed = Date.now() - start;
      const rate = done / (elapsed / 1000);
      const remaining = total - done;
      const eta = rate > 0 ? remaining / rate : 0;
      const pad = String(total).length;
      console.log(
        `[${String(done).padStart(pad, ' ')}/${total}] page ${page} — ${formatBytes(bytes)} | ${formatDuration(elapsed)} elapsed | ETA ${formatDuration(eta * 1000)}`
      );
    },
    increment() {
      done++;
    },
  };
}

async function rename(oldPath, newPath) {
  const { default: fs } = await import('node:fs/promises');
  await fs.rename(oldPath, newPath);
}
