# How It Works

## Overview

The ActiBook One viewer loads pages through an iframe (`/pdfViewer/actibook.html`). Each book page is rendered as a CSS `background-image` on elements with IDs like `book_page_1`, `book_page_2`, etc. Canvases in the viewer are used for annotations, search highlights, and text selection - **not** for the page images themselves.

The extractor obtains the **original JPEG files** that the viewer downloads, preserving full quality and avoiding any re-sampling or screenshot artifacts.

## Step by Step

### 1. Recon & Page Count

```
Playwright Chromium → detail URL → wait for DOM → capture all image/* responses
```

The viewer also fetches a `contentinfo.json` that contains `"total"` (number of pages). This is the authoritative page count; no manual configuration is needed.

### 2. Signed URL Template

The viewer loads images from URLs like:

```
https://files.actibookone.com/contents/<TENANT_ID>/<CONTENT_ID>-<TIMESTAMP>/images/1/10.jpg?POLICY=...&SIGNATURE=...&KEY-PAIR-ID=...
```

The extractor waits for the first image response, extracts the **origin + path prefix + signed query**, and builds a template:

```
prefix = "https://files.actibookone.com/contents/<TENANT_ID>/<CONTENT_ID>-<TIMESTAMP>/images/1/"
signature = "?POLICY=...&SIGNATURE=...&KEY-PAIR-ID=..."
template(page) = prefix + page + ".jpg" + signature
```

The signed query is **opaque** - it is reused exactly as the viewer uses it. No reconstruction or normalization is attempted.

### 3. Sequential Download

For each source page `1 … total`:

1. **Skip check**: if `raw/source_XXX.jpg` exists and passes JPEG validation (SOI `0xFFD8`, EOI `0xFFD9`), skip.
2. **Request**: `GET ${prefix}${page}.jpg${signature}` with `Referer: https://saas.actibookone.com/`.
3. **Validate**: response must be `200 OK`, `Content-Type: image/jpeg`, and the body must pass JPEG signature/trailer check.
4. **Atomic write**: write to `raw/source_XXX.jpg.part`, then `rename` → `source_XXX.jpg`.
5. **Log**: append JSONL line to `logs/downloads.jsonl`.
6. **Delay**: random 1000–2000 ms before next page.

Up to 3 retries per page. Failures recorded in `logs/failures.json` and retried automatically on re-run.

### 4. PDF Assembly

`pdf-lib` creates a PDF with one page per source image:

- Page size = source pixels / 288 DPI × 72 pt/inch = 515 × 728 pt (for 2060 × 2912 px sources). Each page's size is derived from its actual JPEG dimensions.
- Each JPEG is embedded **as-is** via `PDFDocument.embedJpg()` - no re-encoding, no quality loss.
- No `/Filter` other than `/DCTDecode` is added.

### 5. Byte-Level Verification

The verifier loads the generated PDF, walks each page's `/Resources → /XObject` dictionary, finds every `/Subtype /Image` with `/Filter /DCTDecode`, extracts the raw stream, and compares it **byte-for-byte** with the corresponding source JPEG (`source_001.jpg` … `source_NNN.jpg` in order).

All N embedded images must match their sources exactly, with correct page count and page size derived from each source JPEG's dimensions.

---

## Why This Approach?

| Alternative | Problem |
|-------------|---------|
| Screenshots (`page.screenshot()`) | Includes UI, limited to viewport resolution, re-encoded |
| `canvas.toDataURL()` | Canvases are overlays (annotations/search), not page images |
| Printing to PDF | Re-renders the page; cannot guarantee byte-identical images |
| `img2pdf` (external) | Requires Python + PIL; not cross-platform |

Original network JPEGs are the only source that guarantees:

- No resolution loss
- No UI contamination
- Verifiable byte identity
