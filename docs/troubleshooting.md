# Troubleshooting

## Common Errors

### `Error: Could not derive signed image URL template`

**Likely causes**:
- Wrong URL format (must be ActiBook One detail page with `param` query)
- Page not fully loaded before timeout (try `recon --headed` to debug)
- Viewer structure changed (iframe missing, `contentinfo.json` not found)

**Fix**:
- Run `npx actibookone-extractor recon "<url>" --headed` to see what the viewer loads
- Verify the URL is a valid ActiBook One detail page (host `saas.actibookone.com`, path `/content/detail`, query `param`)
- Re-run the command; a new browser session obtains a fresh signature

### Signed URL expired (403/404 on image requests during download)

**Cause**: The signed query (`Policy`, `Signature`, `Key-Pair-Id`) has a limited lifetime.

**Fix**: Re-run the extraction. A new browser session obtains a fresh signature automatically. Resume will skip already-downloaded pages and retry only the failed ones.

### `Error: Browser not found` / `Executable doesn't exist`

**Cause**: Playwright's bundled Chromium is not installed.

**Fix**:
```bash
npx playwright install chromium
```
Or set a custom Chromium path:
```bash
CHROME_PATH=/path/to/chrome npx actibookone-extractor "<url>"
# or
npx actibookone-extractor "<url>" --chrome-path /path/to/chrome
```

### Some pages missing from PDF

**Cause**: Network failures, expired signature, or transient server errors.

**Diagnosis**:
```bash
cat output/<contentId>/logs/failures.json
cat output/<contentId>/logs/progress.json
```

**Fix**: Re-run the same command in the same output directory. Valid JPEGs are skipped; failed pages are retried.

### `Error: Unexpected total: X`

**Cause**: `contentinfo.json` returned an unexpected page count (not a positive integer between 1 and 1000).

**Fix**: Run `npx actibookone-extractor recon "<url>"` to see the raw `contentinfo.json` and viewer state.

### `Content-Type` not `image/jpeg`

**Cause**: The server returned an error page (HTML) or a redirect instead of the JPEG.

**Fix**: Re-run the command; retries within one session reuse the same signature.

---

## Debugging Tips

### Run recon only
```bash
npx actibookone-extractor recon "<url>" --headed
```
Opens a visible browser, prints network/DOM summary, saves `viewer.png` and `page.html` in `<out>/logs/` (or current directory if no `--out`).

### Check logs
```bash
# Download events
cat output/<contentId>/logs/downloads.jsonl | jq .

# Progress
cat output/<contentId>/logs/progress.json | jq .

# Failures
cat output/<contentId>/logs/failures.json | jq .
```

### Verify an existing PDF
```bash
npx actibookone-extractor verify output/<contentId>
```

### Resume after interruption
Just re-run the same command with the same `--out` directory. Valid files are skipped automatically. A corrupt `source_XXX.jpg` is never left behind; stray `.part` files are overwritten on resume.

---

## Log Files Reference

| File | Purpose |
|------|---------|
| `logs/downloads.jsonl` | One JSON line per download event (timestamp, source, status, bytes, attempt) |
| `logs/failures.json` | `{ source, error, attempts }` for pages that failed all retries |
| `logs/progress.json` | `{ total, present, missing, lastSource, updatedAt }` |
| `logs/download-summary.json` | Final summary of the download run |
| `logs/network-images.json` | All captured `image/*` responses from the viewer |
| `logs/recon.json` | Viewer diagnostics (DOM, iframe, CSS backgrounds, text nodes) |
