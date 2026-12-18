# ActiBook One Extractor

> **A CLI tool to download original page images from ActiBook One viewers and build verified, image-based PDFs.**

[![CI](https://github.com/USERNAME/actibookone-extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/USERNAME/actibookone-extractor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-green.svg)](https://nodejs.org)

---

## Features

- **Extracts original JPEG pages** directly from the ActiBook One viewer's network responses - no screenshots, no re-encoding.
- **Resume-safe downloads**: atomic writes, 3 retries per page, 1–2 s random delay, skips already-valid files.
- **PDF without re-encoding**: `pdf-lib` embeds the original JPEGs; page size matches the source pixel dimensions at 288 DPI (2060 × 2912 px → 515 × 728 pt).
- **Byte-level verification**: every embedded DCTDecode stream is compared byte-for-byte with its source JPEG.

---

## Requirements

- **Node.js ≥ 20**
- **Playwright Chromium** (bundled; installed via `npx playwright install chromium`)

No Python, ImageMagick, Poppler, or other system tools required.

---

## Quick Start

```bash
# Clone and install
git clone https://github.com/USERNAME/actibookone-extractor.git
cd actibookone-extractor
npm install

# Install Playwright Chromium (one-time)
npx playwright install chromium

# One-shot extraction → PDF
npx actibookone-extractor "<ActiBook One detail URL>"

# Alternative using npm script:
npm run extract -- "<ActiBook One detail URL>"
```

Output goes to `./output/<contentId>/`:
- `raw/source_001.jpg` … `raw/source_NNN.jpg` - original JPEGs
- `<contentId>.pdf` - verified PDF
- `logs/` - JSONL download log, failures, progress, recon info

---

## Usage

### Subcommands

| Command | Description |
|---------|-------------|
| `actibookone-extractor <url>` | Full pipeline: recon → download → PDF → verify |
| `actibookone-extractor download <url>` | Download JPEGs only |
| `actibookone-extractor build <book-dir>` | Build PDF from existing JPEGs |
| `actibookone-extractor verify <book-dir>` | Verify page count, dimensions, byte identity |
| `actibookone-extractor recon <url>` | Diagnostics: network, DOM, page count |

### Common Options

| Option | Default | Description |
|--------|---------|-------------|
| `-o, --out <dir>` | `./output/<contentId>` | Output directory |
| `-c, --chrome-path <path>` | Playwright bundled Chromium | Custom Chromium executable |
| `--headed` | `false` | Run browser in headed mode (debug) |
| `--delay-min <ms>` | `1000` | Minimum delay between pages |
| `--delay-max <ms>` | `2000` | Maximum delay between pages |
| `--retries <n>` | `3` | Retries per page |
| `--pages <ranges>` | all | Page ranges, e.g. `1-10,15` |
| `--dpi <n>` | `288` | DPI for PDF page size |
| `--quiet` | `false` | Suppress progress output |

### Examples

```bash
# Full extraction (resumable)
npx actibookone-extractor "https://saas.actibookone.com/content/detail?param=..."

# Download only, page range, custom output
npx actibookone-extractor download "<url>" --pages 1-50 --out ./my-book

# Build PDF from existing JPEGs
npx actibookone-extractor build ./output/<contentId>

# Verify an existing book
npx actibookone-extractor verify ./output/<contentId>

# Diagnostics only
npx actibookone-extractor recon "<url>" --headed
```

### Resume

Re-running the same command in the same output directory is safe:

- Valid JPEGs (`source_XXX.jpg` with correct SOI/EOI markers) are skipped.
- Failures are recorded in `logs/failures.json` and retried automatically.
- A corrupt `source_XXX.jpg` is never left behind; stray `.part` files are overwritten on resume.

---

## Output Layout

```
output/<contentId>/
├── raw/
│   ├── source_001.jpg
│   ├── source_002.jpg
│   └── ...
├── <contentId>.pdf
└── logs/
    ├── downloads.jsonl     # JSONL: one line per download event
    ├── failures.json       # { source, error, attempts }
    ├── progress.json       # { total, present, missing, lastSource }
    ├── download-summary.json
    ├── network-images.json # captured image/* responses
    └── recon.json          # viewer diagnostics
```

Page numbering: `source_001.jpg` … `source_NNN.jpg` follow the **source index**, not the printed page number. The PDF contains one source page per PDF page, in source order.

---

## How It Works

1. **Recon**: Opens the ActiBook One detail URL in Playwright Chromium, records all `image/*` network responses, and reads `contentinfo.json` for the total page count.
2. **Signed URL**: Captures a live image response, preserves its signed query exactly, and derives the template `prefix + page_number.jpg + signature`.
3. **Download**: Iterates pages, downloads each JPEG with retries and atomic `.part` → `rename`. Validates SOI (`0xFFD8`) and EOI (`0xFFD9`) markers.
4. **PDF Build**: Uses `pdf-lib` to embed every JPEG directly via `embedJpg` (no re-encoding). Page size = source pixels / 288 DPI × 72 = 515 × 728 pt for 2060 × 2912 px sources. Each page's size is derived from its actual JPEG dimensions.
5. **Verify**: Loads the PDF, walks each page's `/XObject` dictionary, extracts every `/DCTDecode` stream, and compares byte-for-byte with the corresponding source JPEG.

**Why not screenshots?** The viewer renders pages as CSS `background-image` on `[id^="book_page_"]` elements; canvases are overlays (annotations/search). Network JPEGs are the untouched originals.

Details: [docs/how-it-works.md](docs/how-it-works.md)

---

## Troubleshooting

| Issue | Resolution |
|-------|------------|
| `Error: Could not derive signed image URL template` | Likely causes: wrong URL, page not fully loaded (try `recon --headed`), viewer structure changed. Re-run; a new browser session obtains a fresh signature. |
| `Error: Browser not found` | Run `npx playwright install chromium` or set `CHROME_PATH` / `--chrome-path`. |
| `playwright install` hangs or fails on unsupported distros | Playwright falls back to an Ubuntu Chromium build and extraction can hang. Download a Chromium for your distro manually, extract it, then pass `--chrome-path /path/to/chrome` or set `CHROME_PATH=/path/to/chrome`. |
| Some pages missing in PDF | Check `logs/failures.json`. Re-run the same command to retry failed pages. |

Full guide: [docs/troubleshooting.md](docs/troubleshooting.md)

---

## Limitations

- **Image-based PDF only** - no OCR, no selectable text layer.
- **ActiBook One only** - other viewers or future structure changes may break extraction.
- **Signed URLs are temporary** - they expire; re-run to refresh.
- **End-to-end extraction tested on Linux only**; CI runs unit tests on Linux/macOS/Windows (Node 20 and 22). Windows/macOS end-to-end not manually verified.

---

## Legal / Responsible Use

This tool is for **personal offline access to content you are entitled to view and keep**.
- Respect the service's Terms of Service and the content owner's copyright.
- The author is not responsible for misuse.
- The tool does not include or distribute any book content.
- Not affiliated with ActiBook or any content owner.

---

## Contributing

1. Fork the repo.
2. Create a feature branch.
3. Run `npm run lint && npm test` before committing.
4. Open a PR with a clear description.

---

## License

MIT - see [LICENSE](LICENSE)
