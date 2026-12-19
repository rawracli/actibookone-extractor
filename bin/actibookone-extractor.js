#!/usr/bin/env node

import { program } from 'commander';
import { resolve } from 'node:path';
import { recon } from '../src/downloader.js';
import { downloadBook } from '../src/downloader.js';
import { buildPdf, verifyPdf } from '../src/pdf.js';
import { defaultOutputDir, extractContentId, defaultPdfName } from '../src/utils.js';

program
  .name('actibookone-extractor')
  .description('Download original ActiBookOne page images and build a verified PDF')
  .version('1.0.0')
  .arguments('[url]')
  .option('-o, --out <dir>', 'Output directory (default: ./output/<contentId>)')
  .option('-c, --chrome-path <path>', 'Chromium executable path', process.env.CHROME_PATH)
  .option('--headed', 'Run browser in headed mode')
  .option('--delay-min <ms>', 'Minimum delay between pages (ms)', '1000')
  .option('--delay-max <ms>', 'Maximum delay between pages (ms)', '2000')
  .option('--retries <n>', 'Retries per page', '3')
  .option('--pages <ranges>', 'Page ranges to download (e.g., 1-10,15)', '')
  .option('--dpi <n>', 'DPI for PDF page size', '288')
  .option('--quiet', 'Suppress progress output')
  .action(async (url, options) => {
    // Default action: full extract pipeline
    if (!url) {
      program.help();
      return;
    }
    try {
      const contentId = extractContentId(url);
      const outputDir = options.out ? resolve(options.out) : defaultOutputDir(contentId);
      console.log(`Output directory: ${outputDir}`);
      console.log(`Content ID: ${contentId}`);

      const downloadSummary = await downloadBook(url, outputDir, {
        chromePath: options.chromePath,
        headed: options.headed,
        delayMin: Number(options.delayMin),
        delayMax: Number(options.delayMax),
        retries: Number(options.retries),
        pageRanges: options.pages || undefined,
        verbose: !options.quiet,
      });

      if (downloadSummary.missing.length > 0) {
        console.error(`Missing pages: ${downloadSummary.missing.join(', ')}`);
        process.exit(2);
      }

      const sourceDir = resolve(outputDir, 'raw');
      const pdfPath = resolve(outputDir, `${contentId}.pdf`);
      const buildResult = await buildPdf(sourceDir, pdfPath, {
        dpi: Number(options.dpi),
      });
      console.log('PDF built:', JSON.stringify(buildResult, null, 2));

      const verifyResult = await verifyPdf(pdfPath, sourceDir);
      console.log('Verification:', JSON.stringify(verifyResult, null, 2));

      if (!verifyResult.passed) {
        console.error('Verification failed');
        process.exit(1);
      }

      console.log(`Done: ${pdfPath}`);
    } catch (error) {
      console.error('Extraction failed:', error.message);
      process.exit(1);
    }
  });

program
  .command('recon <url>')
  .description('Run diagnostics on an ActiBookOne viewer (network, DOM, page count)')
  .option('-c, --chrome-path <path>', 'Chromium executable path', process.env.CHROME_PATH)
  .option('--headed', 'Run browser in headed mode for debugging')
  .action(async (url, options) => {
    try {
      const result = await recon(url, options);
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      console.error('Recon failed:', error.message);
      process.exit(1);
    }
  });

program
  .command('download <url>')
  .description('Download original JPEG or PNG pages from an ActiBookOne viewer')
  .option('-o, --out <dir>', 'Output directory (default: ./output/<contentId>)')
  .option('-c, --chrome-path <path>', 'Chromium executable path', process.env.CHROME_PATH)
  .option('--headed', 'Run browser in headed mode')
  .option('--delay-min <ms>', 'Minimum delay between pages (ms)', '1000')
  .option('--delay-max <ms>', 'Maximum delay between pages (ms)', '2000')
  .option('--retries <n>', 'Retries per page', '3')
  .option('--pages <ranges>', 'Page ranges to download (e.g., 1-10,15)', '')
  .option('--verbose', 'Verbose logging')
  .action(async (url, options) => {
    try {
      const contentId = extractContentId(url);
      const outputDir = options.out ? resolve(options.out) : defaultOutputDir(contentId);
      const summary = await downloadBook(url, outputDir, {
        chromePath: options.chromePath,
        headed: options.headed,
        delayMin: Number(options.delayMin),
        delayMax: Number(options.delayMax),
        retries: Number(options.retries),
        pageRanges: options.pages || undefined,
        verbose: options.verbose,
      });
      if (summary.missing.length > 0) process.exit(2);
    } catch (error) {
      console.error('Download failed:', error.message);
      process.exit(1);
    }
  });

program
  .command('build <book-dir>')
  .description('Build PDF from existing JPEG or PNG pages in a book directory')
  .option('-o, --out <file>', 'Output PDF path (default: <book-dir>/<folder-name>.pdf)')
  .option('--dpi <n>', 'DPI for page size calculation', '288')
  .action(async (bookDir, options) => {
    try {
      const pdfPath = options.out ? resolve(options.out) : resolve(bookDir, defaultPdfName(bookDir));
      const sourceDir = resolve(bookDir, 'raw');
      const result = await buildPdf(sourceDir, pdfPath, {
        dpi: Number(options.dpi),
      });
      console.log(JSON.stringify(result, null, 2));
    } catch (error) {
      console.error('Build failed:', error.message);
      process.exit(1);
    }
  });

program
  .command('verify <book-dir>')
  .description('Verify page count, dimensions, and byte identity of PDF vs source JPEGs')
  .action(async (bookDir) => {
    try {
      const fs = await import('node:fs/promises');
      const pdfFilesResult = (await fs.readdir(resolve(bookDir))).filter(f => f.endsWith('.pdf'));
      if (pdfFilesResult.length === 0) throw new Error('No PDF found in book directory');
      const pdfPath = resolve(bookDir, pdfFilesResult[0]);
      const sourceDirPath = resolve(bookDir, 'raw');
      const result = await verifyPdf(pdfPath, sourceDirPath);
      console.log(JSON.stringify(result, null, 2));
      if (!result.passed) process.exit(1);
    } catch (error) {
      console.error('Verification failed:', error.message);
      process.exit(1);
    }
  });

program.parse();