# ActiBookOne Extractor

> A command-line tool that downloads the original page images from an ActiBookOne viewer and combines them into a verified PDF.

[![CI](https://github.com/rawracli/actibookone-extractor/actions/workflows/ci.yml/badge.svg)](https://github.com/rawracli/actibookone-extractor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node >= 20](https://img.shields.io/badge/Node-%3E%3D20-green.svg)](https://nodejs.org)

---

## What does it do?

ActiBookOne shows books in a web viewer. This tool opens that viewer in a browser, downloads the original JPEG or PNG files of every page, and puts them into one PDF. It does **not** take screenshots. JPEG pages are placed into the PDF exactly as they are. PNG pages are re-packed by `pdf-lib`: the pixels stay the same, but the file bytes change. See [Features](#features) for how each format is verified.

## Features

- **Original quality.** Pages are downloaded straight from the viewer's network responses.
- **No quality loss.** [`pdf-lib`](https://pdf-lib.js.org/) embeds each JPEG page as-is. PNG pages keep their pixels (PNG is lossless) but are re-packed by `pdf-lib`. The page size follows the image size (at 288 DPI, a 2060 × 2912 px image becomes 515 × 728 pt).
- **Verified result.** After building, the tool checks the PDF against the source files. It checks that the PDF has one page for every source image. JPEG pages are compared byte for byte. For PNG pages it only checks that the image size can be read from the source file, and it does not compare pixels.
- **Safe to resume.** If a download stops, run the same command again. Finished pages are skipped, and failed pages are retried (3 attempts per page by default).

## Requirements

- **Node.js 20 or newer**
- **A Chromium-based browser.** Either Playwright's Chromium (installed with the command below), or Chrome, Chromium or Edge that is already installed on your computer. The tool looks for a browser automatically (see [Which browser is used?](#which-browser-is-used))

## Quick start

```bash
# 1. Get the code and install dependencies
git clone https://github.com/rawracli/actibookone-extractor.git
cd actibookone-extractor
npm install

# 2. Install the browser (one time only; optional if Chrome, Chromium or Edge is already installed)
npx playwright install chromium

# 3. Download all pages and build the PDF
npm run extract -- "<ActiBookOne detail URL>"
```

Notes:

- The URL looks like `https://saas.actibookone.com/content/detail?param=...`. Always put it in quotes, because it contains characters such as `?` and `&` that the shell would otherwise interpret.
- Running `node bin/actibookone-extractor.js "<URL>"` does the same thing as `npm run extract -- "<URL>"`.
- If step 2 hangs at 100%, you can skip it. See [Troubleshooting](#troubleshooting).

When it finishes, you will find everything in `./output/<contentId>/`:

| Path | What it is |
| ---- | ---------- |
| `<contentId>.pdf` | The finished, verified PDF |
| `raw/source_001.jpg` … `raw/source_NNN.jpg` | The original page images (`.png` if the book uses PNG) |
| `logs/` | Download logs, failures and progress (see [Output layout](#output-layout)) |

## Commands

Add the command name after `npm run extract --`, for example `npm run extract -- download "<URL>"`.

| Command | What it does |
| ------- | ------------ |
| `<url>` | Runs everything: check the viewer → download → build PDF → verify |
| `download <url>` | Only downloads the JPEG or PNG pages |
| `build <book-dir>` | Builds a PDF from JPEGs or PNGs you already downloaded |
| `verify <book-dir>` | Checks page count; JPEG pages verified byte for byte, PNG pages by dimensions |
| `recon <url>` | Diagnostics: shows what the viewer loads and how many pages it has |

## Options

Not every option works with every command. The "Used by" column shows where each one applies.

| Option | Default | Used by | Description |
| ------ | ------- | ------- | ----------- |
| `-o, --out <dir>` | `./output/<contentId>` | full run, `download` | Folder for the output |
| `-o, --out <file>` | `<book-dir>/<folder-name>.pdf` | `build` | Path of the PDF to create |
| `-c, --chrome-path <path>` | Detected automatically | full run, `download`, `recon` | Use a specific Chromium, Chrome or Edge. You can also set the `CHROME_PATH` environment variable |
| `--headed` | off | full run, `download`, `recon` | Show the browser window (useful for debugging) |
| `--delay-min <ms>` | `1000` | full run, `download` | Shortest wait between pages |
| `--delay-max <ms>` | `2000` | full run, `download` | Longest wait between pages |
| `--retries <n>` | `3` | full run, `download` | Attempts per page before giving up |
| `--pages <ranges>` | all pages | full run, `download` | Only download some pages, e.g. `1-10,15` |
| `--dpi <n>` | `288` | full run, `build` | DPI used to calculate the PDF page size |
| `--quiet` | off | full run | Hide progress messages |
| `--verbose` | off | `download` | Show detailed progress messages |

## Examples

```bash
# Full run (safe to repeat)
npm run extract -- "https://saas.actibookone.com/content/detail?param=..."

# Download only pages 1–50 into a custom folder
npm run extract -- download "<url>" --pages 1-50 --out ./my-book

# Build a PDF from JPEGs you already have
npm run extract -- build ./output/<contentId>

# Check an existing PDF against its source images
npm run extract -- verify ./output/<contentId>

# See what the viewer loads, with a visible browser
npm run extract -- recon "<url>" --headed
```

### Resuming

Running the same command again in the same output folder is always safe:

- Pages that are already downloaded and valid are skipped.
- Pages that failed last time are listed in `logs/failures.json` and are retried.
- A broken page file (`source_XXX.jpg` or `source_XXX.png`) is never left behind. Leftover `.part` files are simply overwritten.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| `0` | Success |
| `1` | An error occurred, or the PDF failed verification |
| `2` | Some pages could not be downloaded (the PDF is not built) |

## Output layout

```
output/<contentId>/
├── raw/
│   ├── source_001.jpg         # .png if the book uses PNG
│   ├── source_002.jpg
│   └── ...
├── <contentId>.pdf
└── logs/
    ├── downloads.jsonl        # one line per download attempt
    ├── failures.json          # pages that failed, with the error and number of attempts
    ├── progress.json          # total, present, missing, last page
    ├── download-summary.json  # summary of the last download run
    ├── network-images.json    # image responses seen in the viewer
    └── recon.json             # viewer diagnostics
```

`source_001` is page 1 of the book, `source_002` is page 2, and so on. The PDF contains the pages in the same order.

## How it works (short version)

1. **Check the viewer.** Open the URL in Chromium and read the total page count from `contentinfo.json`.
2. **Get the signed URL.** Catch one real image request from the viewer and reuse its signature to build the URL of every other page.
3. **Download.** Save each page as a JPEG or PNG, with retries and a short random pause between pages.
4. **Build the PDF.** Embed JPEGs without re-encoding; PNGs are re-packed by pdf-lib.
5. **Verify.** Compare JPEG images in the PDF with source files byte for byte; check PNG dimensions only.

**Why not screenshots?** The viewer draws each page as a CSS `background-image`. The canvases on top of it only show annotations and search highlights. The image files from the network are the untouched originals.

More detail: [docs/how-it-works.md](docs/how-it-works.md)

## Which browser is used?

The tool uses the first browser it finds, in this order:

1. The path from `--chrome-path`
2. The path in the `CHROME_PATH` environment variable
3. Playwright's own Chromium, if it is installed
4. A browser already installed on your computer: Chromium, Chrome or Edge on Linux, Windows and macOS

A normal run prints `[browser] using: <path>` so you can see which one was chosen (use `--quiet` to hide it).

## Troubleshooting

| Problem | What to try |
| ------- | ----------- |
| `Could not derive signed source URL template` (or `... image URL template`) | Check that the URL is correct. Run `npm run extract -- recon "<url>" --headed` to see what the viewer loads, then try again |
| `No Chromium/Chrome browser found` | Install Chrome, Chromium or Edge, or run `npx playwright install chromium`. If your browser is in an unusual place, point to it with `--chrome-path` or `CHROME_PATH` |
| `npx playwright install chromium` stops at 100% | Usually a Playwright bug on Node.js 24.16+. You do not need that install: the tool finds Chromium, Chrome or Edge on your computer by itself. On Arch Linux: `sudo pacman -S chromium`. On Windows, Edge is already installed. If your browser is not found, add `--chrome-path` |
| Some pages are missing | Look at `logs/failures.json`, then run the same command again |
| `npx actibookone-extractor <url>` shows syntax errors | Use `npm run extract -- "<url>"` instead, or run `npm link` first so `actibookone-extractor <url>` works |

Full guide: [docs/troubleshooting.md](docs/troubleshooting.md)

## Limitations

- **The PDF has no text layer.** It only contains page images, and there is no OCR.
- **PNG pages are verified less strictly than JPEG pages.** The verifier does not compare PNG pixels, and it does not read the real page sizes from the PDF.
- **Only ActiBookOne is supported.** Other viewers do not work, and a change in the ActiBookOne viewer may break the tool.
- **Signed URLs expire.** If downloads start failing with 403 or 404 errors, just run the command again to get a fresh signature.

## Legal and responsible use

This tool is meant for **personal, offline access to content you are allowed to view and keep**.

- Follow the terms of service of the platform and the copyright of the content owner.
- The tool does not contain or distribute any book content.
- The author is not responsible for misuse.
- This project is not affiliated with ActiBook or any content owner.

## Contributing

1. Fork the repository.
2. Create a branch for your change.
3. Run `npm run lint && npm test` before you commit.
4. Open a pull request and describe what you changed and why.

## License

MIT. See [LICENSE](LICENSE).
