# How It Works

This page explains what happens behind the scenes when you run the extractor, and why it works this way.

## The big picture

The ActiBookOne viewer loads the book inside an iframe (`/pdfViewer/actibook.html`). Each page of the book is shown as a CSS `background-image` on an element with an ID like `book_page_1`, `book_page_2`, and so on.

The `<canvas>` elements in the viewer are **not** the pages. They are only used for annotations, search highlights and text selection.

So the extractor does not copy what is on the screen. Instead, it downloads the same **original image files** (JPEG or PNG) that the viewer downloads. This keeps the full quality and avoids screenshot artifacts.

## Step by step

### 1. Check the viewer and get the page count

```
Playwright Chromium → open detail URL → wait for the page → record all image/* responses
```

While loading, the viewer fetches a file called `contentinfo.json`. It contains a `"total"` value, which is the number of pages. The extractor uses it as the official page count, so you never have to enter it yourself.

### 2. Build the signed URL template

The viewer loads page images from URLs like this:

```
https://files.actibookone.com/contents/<TENANT_ID>/<CONTENT_ID>-<TIMESTAMP>/images/1/10.jpg?POLICY=...&SIGNATURE=...&KEY-PAIR-ID=...
```

The extractor waits for the first image response (a URL that ends in `/images/1/<number>.jpg` or `.png`) and splits its URL into three parts: the path prefix, the file extension and the signed query string. From these it builds a template:

```
prefix    = "https://files.actibookone.com/contents/<TENANT_ID>/<CONTENT_ID>-<TIMESTAMP>/images/1/"
signature = "?POLICY=...&SIGNATURE=...&KEY-PAIR-ID=..."
ext       = "jpg"   # or "png", taken from the first image URL
template(page) = prefix + page + "." + ext + signature
```

The extension is read once. A book therefore uses the same extension for all of its pages.

The signed query string is treated as a black box. It is reused exactly as the viewer sent it, and the extractor never edits or rebuilds it.

### 3. Download the pages one by one

For each page from `1` to `total`, the extractor does this:

1. **Skip check.** If `raw/source_XXX.<ext>` already exists and is a valid image, the page is skipped. A valid JPEG is at least 1000 bytes, starts with `FF D8` and ends with `FF D9`. A valid PNG is at least 100 bytes and starts with the 8-byte PNG signature. The format is detected from the first bytes of the file, not from its name.
2. **Request.** The page is requested as `GET ${prefix}${page}.${ext}${signature}` with the header `Referer: https://saas.actibookone.com/`.
3. **Check the response.** It must be `200 OK` and its Content-Type must start with `image/`. Anything else is an error, and the page is retried.
4. **Save safely.** The response body is first written to `raw/source_XXX.<ext>.part`. The `.part` file is then checked with the validity rules from step 1. Only if it is valid, it is renamed to `source_XXX.<ext>`. If it is not valid, the page counts as failed and is retried. A half-finished download therefore never looks like a finished one.
5. **Log.** One line is added to `logs/downloads.jsonl`.
6. **Wait.** Pause for a random time between 1000 and 2000 ms before the next page.

Each page gets up to 3 attempts. Pages that still fail are saved in `logs/failures.json` and are retried the next time you run the command.

### 4. Build the PDF

`pdf-lib` creates one PDF page for each image:

- **Page size** = image pixels ÷ DPI × 72 points. At the default 288 DPI, a 2060 × 2912 px image becomes 515 × 728 pt. The width and height are read from the file header of each JPEG or PNG.
- **Embedding.** JPEG images are embedded as-is with `PDFDocument.embedJpg()` — no re-encoding, image data keeps the `/DCTDecode` filter. PNG images are embedded with `PDFDocument.embedPng()` — they are re-packed with FlateDecode compression, so embedded bytes differ from the source file.

The PDF is built from the JPEGs or PNGs found in the `raw/` folder, in page order.

### 5. Verify the result

The verifier opens the finished PDF and, for every page, looks into `/Resources → /XObject` for images that use the `/DCTDecode` or `/FlateDecode` filter. It extracts the raw image data:

- For JPEG pages: compares it **byte for byte** with the matching source file (`source_001.jpg`, `source_002.jpg`, …). The embedded bytes are identical to the source (DCTDecode passthrough).
- For PNG pages: checks only that the dimensions are readable from the source file (embedded FlateDecode-compressed bytes differ from the source; pixels are preserved but re-packed).

The check passes only if all of these are true:

- The PDF has the same number of pages as there are source images.
- JPEG embedded images are byte-for-byte identical to their source files.
- PNG dimensions are readable from the source files.

The verifier also reports the expected page size of each page. That size is calculated from the source image at 288 DPI. The verifier does **not** read the real page sizes from the PDF, so page sizes are not part of the pass/fail result.

If verification fails, the command exits with code `1`.

---

## Why this approach?

| Other approach | Why it is not used |
| -------------- | ------------------ |
| Screenshots (`page.screenshot()`) | Includes the viewer's interface, is limited to the screen resolution, and re-encodes the image |
| `canvas.toDataURL()` | The canvases only hold annotations and search highlights, not the page images |
| "Print to PDF" from the browser | Redraws the page, so the images cannot be guaranteed to be identical to the originals |
| `img2pdf` | Needs Python and extra libraries, and is harder to use on every platform |

Downloading the original image files is the only approach that gives you all three of these:

- The full original resolution
- No interface elements in the pages
- A result you can check against the source. For JPEG pages this is a byte-for-byte comparison. For PNG pages the verifier only checks that the image size can be read. The pixels are preserved because PNG is lossless and `pdf-lib` only re-packs them, not because the verifier compares them
