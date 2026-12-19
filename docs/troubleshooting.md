# Troubleshooting

Find your error message below. If you do not see it, try the [debugging tips](#debugging-tips) at the end.

> **Tip:** All commands here use `npm run extract --`. If you cloned the project, run them from the project folder.

## Quick overview

| Problem | Go to |
| ------- | ----- |
| `npx playwright install chromium` stops at 100% or "extracting" | [Browser install hangs](#browser-install-hangs-at-100-or-extracting) |
| `No Chromium/Chrome browser found` / `Executable doesn't exist` | [No browser found](#no-browser-found) |
| `Could not derive signed source URL template` | [Signed URL template](#error-could-not-derive-signed-source-url-template) |
| 403 / 404 while downloading images | [Expired signature](#403--404-while-downloading-images) |
| Some pages are missing | [Missing pages](#some-pages-are-missing-from-the-pdf) |
| `Unexpected total: X` | [Unexpected total](#error-unexpected-total-x) |
| `Unexpected Content-Type` | [Wrong content type](#error-unexpected-content-type) |
| `Page(s) ... outside the available range` | [Page range](#error-pages--outside-the-available-range-1-n) |
| `npx actibookone-extractor` shows syntax errors | [npx problem](#npx-actibookone-extractor-shows-syntax-errors) — after `npm link`, `actibookone-extractor <url>` works directly |

---

## Browser install hangs at 100% or "extracting"

**What you see:** `npx playwright install chromium` downloads the browser, reaches 100%, and then never finishes.

**Most likely cause:** a bug in Playwright versions **older than 1.60.0**. When the Node.js version is **24.16 or newer** (or Node 26), the unzip step can freeze after the download is complete. It is not caused by your internet, your antivirus, or your operating system, so it happens the same way on Arch Linux and Windows. See [microsoft/playwright#40724](https://github.com/microsoft/playwright/issues/40724).

**Check your Node.js version:**

```bash
node -v
```

If it prints `v24.16.0` or higher, this is very likely your problem. Use any one of the fixes below.

### Fix 1 (easiest): use your own browser, no install needed

The extractor does not need Playwright's browser. It looks for Chromium, Chrome or Edge on your computer by itself, so you can skip `npx playwright install chromium` completely. The commands below pass `--chrome-path` explicitly, which is only needed if the tool does not find your browser on its own.

**Arch Linux:**

```bash
sudo pacman -S chromium
npm run extract -- "<url>" --chrome-path /usr/bin/chromium
```

**Windows (PowerShell), using Microsoft Edge, which is already installed:**

```powershell
npm run extract -- "<url>" --chrome-path "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

**Windows (PowerShell), using Google Chrome:**

```powershell
npm run extract -- "<url>" --chrome-path "C:\Program Files\Google\Chrome\Application\chrome.exe"
```

To avoid typing the path every time, set it once per terminal session:

```bash
# Linux / macOS
export CHROME_PATH=/usr/bin/chromium
```

```powershell
# Windows PowerShell
$env:CHROME_PATH = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
```

Your own browser usually works fine. If it fails to start or behaves strangely, try Fix 2.

### Fix 2: update Playwright to version 1.60.0 or newer

Make sure you have the latest version of this project (it uses a fixed Playwright version), then reinstall:

```bash
git pull
npm install
npx playwright --version      # should print 1.60.0 or higher
```

Remove the half-finished download first, then install again.

```bash
# Linux
rm -rf ~/.cache/ms-playwright/chromium-* ~/.cache/ms-playwright/chromium_headless_shell-*
npx playwright install chromium
```

```powershell
# Windows PowerShell
Remove-Item -Recurse -Force "$env:LOCALAPPDATA\ms-playwright\chromium-*", "$env:LOCALAPPDATA\ms-playwright\chromium_headless_shell-*"
npx playwright install chromium
```

### Fix 3: install the browser with an older Node.js version

Node.js 20 and 22 are not affected. Switch versions only for the install, for example with [nvm](https://github.com/nvm-sh/nvm):

```bash
nvm install 22
nvm use 22
npx playwright install chromium
```

After the install finishes, you can go back to your normal Node.js version. The browser stays installed.

---

## No browser found

**What you see:** `No Chromium/Chrome browser found`, or Playwright's `Executable doesn't exist`.

**Cause:** no browser could be started. The tool looks for one in this order:

1. the path from `--chrome-path`
2. the path in the `CHROME_PATH` environment variable
3. Playwright's own Chromium, if it is installed
4. a browser installed on your computer:
   - Linux: `chromium`, `chromium-browser`, `google-chrome-stable`, `google-chrome` or `microsoft-edge-stable`
   - Windows: Chrome or Edge in `Program Files` (or Chrome in `%LOCALAPPDATA%`)
   - macOS: Chrome, Chromium or Edge in `/Applications`

If you gave a path with `--chrome-path` or `CHROME_PATH` and that file does not exist, Playwright shows `Executable doesn't exist` instead. Check the path for typos.

**Fix:** install Chrome, Chromium or Edge (on Arch Linux: `sudo pacman -S chromium`; on Windows, Edge is already installed). Or install Playwright's browser (see the section above if this hangs):

```bash
npx playwright install chromium
```

Or skip the install and use your own browser:

```bash
npm run extract -- "<url>" --chrome-path /path/to/chrome
# or
CHROME_PATH=/path/to/chrome npm run extract -- "<url>"
```

On Linux distributions that Playwright does not officially support (for example Arch Linux), the installer downloads a build made for Ubuntu, which can fail or hang. Using your system's Chromium with `--chrome-path` avoids this.

## Error: `Could not derive signed source URL template`

The extractor could not find the first page image while the viewer was loading. You may also see the same message with the word `image` instead of `source`. It means the same thing.

**Likely causes:**

- The URL is wrong. It must be an ActiBookOne detail page: host `saas.actibookone.com`, path `/content/detail`, and a `param` query.
- The page was too slow to load (the tool waits up to 90 seconds).
- The viewer changed (no iframe, or `contentinfo.json` is missing).

**Fix:**

1. Run recon with a visible browser to see what the viewer loads:

   ```bash
   npm run extract -- recon "<url>" --headed
   ```

2. Check that the URL is complete and in quotes.
3. Run the command again. Every new run opens a new browser session and gets a fresh signature.

## 403 / 404 while downloading images

**Cause:** the signed part of the image URL (`Policy`, `Signature`, `Key-Pair-Id`) only works for a limited time.

**Fix:** run the same command again. A new browser session gets a new signature. Pages that are already downloaded are skipped, so only the failed pages are retried.

## Some pages are missing from the PDF

**Cause:** network errors, an expired signature, or a temporary server error.

**Find out which pages failed:**

```bash
cat output/<contentId>/logs/failures.json
cat output/<contentId>/logs/progress.json
```

**Fix:** run the same command again with the same output folder. Valid pages are skipped, and failed pages are retried.

If the command ends with exit code `2`, some pages could not be downloaded and the PDF was not built. Run it again until `missing` is empty.

## Error: `Unexpected total: X`

**Cause:** `contentinfo.json` returned a page count that is not a whole number between 1 and 1000.

**Fix:** run `npm run extract -- recon "<url>"` and look at the output to see what the viewer returned.

## Error: `Unexpected Content-Type`

**Cause:** the server sent something other than an image (JPEG or PNG), for example an HTML error page or a redirect.

**Fix:** run the command again. Retries inside the same run reuse the same signature, so if the signature has expired, a new run is needed.

## Error: `Page(s) ... outside the available range 1-N`

**Cause:** `--pages` includes a page number higher than the number of pages in the book.

**Fix:** use page numbers from `1` to `N`, for example `--pages 1-10,15`.

## `npx actibookone-extractor` shows syntax errors

**Cause:** the package is not published on npm, and running it through `npx` without installing it locally can fail.

**Fix:** use one of these instead:

```bash
npm run extract -- "<url>"
# or
node bin/actibookone-extractor.js "<url>"
```

After `npm link`, the command `actibookone-extractor <url>` works directly.

---

## Debugging tips

### Find out which browser is used

A normal run prints a line like `[browser] using: /usr/bin/chromium`. It is hidden by `--quiet`. With the `download` command, add `--verbose` to see it.

### Run recon only

```bash
npm run extract -- recon "<url>" --headed
```

This opens a visible browser, waits about 20 seconds for the viewer to load, and prints a JSON summary (network, DOM, page count). It also saves two files in the **current folder**: `viewer.png` (a screenshot) and `page.html` (the page source, with signed URLs hidden).

The summary is long, so you may want to save it:

```bash
npm run extract -- recon "<url>" > recon.json
```

### Check the logs

```bash
# Download events (one JSON object per line)
jq . output/<contentId>/logs/downloads.jsonl

# Progress
jq . output/<contentId>/logs/progress.json

# Failed pages
jq . output/<contentId>/logs/failures.json
```

On Windows you can use `Get-Content <file>` instead of `cat` and `jq` is optional.

### Verify an existing PDF

```bash
npm run extract -- verify output/<contentId>
```

The folder must contain the PDF and the `raw/` folder with the source images.

### Resume after an interruption

Run the same command again with the same `--out` folder. Valid files are skipped. A corrupt `source_XXX.jpg` is never left behind, and leftover `.part` files are overwritten.

---

## Log files reference

| File | What it contains |
| ---- | ---------------- |
| `logs/downloads.jsonl` | One JSON line per download attempt (time, page, status, size, attempt number) |
| `logs/failures.json` | Pages that failed all attempts: `{ source, error, attempts }` |
| `logs/progress.json` | `{ total, present, missing, lastSource, updatedAt }` |
| `logs/download-summary.json` | Summary of the last download run |
| `logs/network-images.json` | All `image/*` responses seen in the viewer |
| `logs/recon.json` | Viewer diagnostics (DOM, iframe, CSS backgrounds, text nodes) |
