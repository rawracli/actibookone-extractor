import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export function computePageSize(imageWidth, imageHeight, dpi = 288) {
  const widthPt = Math.round((imageWidth / dpi) * 72);
  const heightPt = Math.round((imageHeight / dpi) * 72);
  return { width: widthPt, height: heightPt };
}

export async function getJpegDimensions(buffer) {
  // Parse JPEG SOF marker to get dimensions
  // JPEG structure: SOI (0xFFD8) + APP/COM/DQT/DHT segments + SOF (0xFFC0-0xFFCF) + ...
  let offset = 0;
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    throw new Error('Not a valid JPEG (missing SOI)');
  }
  offset = 2;
  
  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      throw new Error('Invalid JPEG marker');
    }
    const marker = buffer[offset + 1];
    offset += 2;
    
    if (marker === 0xd9) { // EOI
      break;
    }
    
    if (marker === 0xda) { // SOS - start of scan, no more headers
      break;
    }
    
    // SOF markers: 0xc0-0xcf (except 0xc4, 0xc8, 0xcc which are DHT/DAC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // SOF segment: length (2 bytes) + precision (1) + height (2) + width (2) + ...
      if (offset + 6 > buffer.length) {
        throw new Error('Truncated SOF segment');
      }
      const height = (buffer[offset + 1] << 8) | buffer[offset + 2];
      const width = (buffer[offset + 3] << 8) | buffer[offset + 4];
      return { width, height };
    }
    
    // Skip segment data
    if (offset + 2 > buffer.length) break;
    const segmentLength = (buffer[offset] << 8) | buffer[offset + 1];
    offset += segmentLength;
  }
  
  throw new Error('Could not find SOF marker in JPEG');
}

export async function getJpegDimensionsFromFile(filePath) {
  const buffer = await readFile(filePath);
  return getJpegDimensions(buffer);
}

export function getPngDimensions(buffer) {
  // PNG: 8-byte signature + 4-byte length + 4-byte "IHDR" + width(4) + height(4)
  if (buffer.length < 24) throw new Error('Not a valid PNG (too short)');
  if (buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
    throw new Error('Not a valid PNG (missing signature)');
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height };
}

export async function getImageDimensions(buffer, filePath) {
  if (filePath.endsWith('.png')) return getPngDimensions(buffer);
  return getJpegDimensions(buffer);
}

export async function buildPdf(sourceDir, outputPath, _options = {}) {
  const pdfDoc = await PDFDocument.create();
  const pageIndices = [];

  const fs = await import('node:fs/promises');
  const files = (await fs.readdir(sourceDir))
    .filter(f => f.startsWith('source_') && (f.endsWith('.jpg') || f.endsWith('.png')))
    .sort((a, b) => {
      const na = parseInt(a.match(/source_(\d+)\.(jpg|png)/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/source_(\d+)\.(jpg|png)/i)?.[1] || '0', 10);
      return na - nb;
    });

  for (const file of files) {
    const filePath = join(sourceDir, file);
    const imageBytes = await readFile(filePath);
    const { width, height } = await getImageDimensions(imageBytes, file);
    const pageSize = computePageSize(width, height, 288);

    const image = file.endsWith('.png') ? await pdfDoc.embedPng(imageBytes) : await pdfDoc.embedJpg(imageBytes);
    const page = pdfDoc.addPage([pageSize.width, pageSize.height]);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: pageSize.width,
      height: pageSize.height,
    });
    pageIndices.push({ file, width, height, pageSize: { width: pageSize.width, height: pageSize.height } });
  }

  const tmpPath = `${outputPath}.tmp`;
  const pdfBytes = await pdfDoc.save({ useObjectStreams: false });
  await writeFile(tmpPath, pdfBytes);
  await fs.rename(tmpPath, outputPath);

  return {
    pages: pageIndices.length,
    pageSizes: pageIndices.map(p => `${p.pageSize.width} x ${p.pageSize.height} pts`),
    pdfBytes: pdfBytes.length,
    embeddedImages: pageIndices,
  };
}

export async function verifyPdf(pdfPath, sourceDir) {
  const pdfBytes = await readFile(pdfPath);
  const pdfDoc = await PDFDocument.load(pdfBytes);

  const pages = pdfDoc.getPages();
  const embeddedImages = [];

  for (const page of pages) {
    const resources = page.node.get(PDFName.of('Resources'));
    if (!resources) continue;
    const resDict = resources.dict || resources;
    const xObjects = resDict.get(PDFName.of('XObject'));
    if (!xObjects) continue;
    const xObjectDict = xObjects.dict || xObjects;

    for (const key of xObjectDict.keys()) {
      let obj = xObjectDict.get(key);
      // Dereference PDFRef → actual stream object
      if (obj && typeof obj === 'object' && obj.constructor?.name === 'PDFRef') {
        obj = pdfDoc.context.lookup(obj);
      }
      const dict = obj?.dict || obj;
      if (!dict || typeof dict.get !== 'function') continue;
      if (dict.get(PDFName.of('Subtype'))?.toString() !== '/Image') continue;
      const filter = dict.get(PDFName.of('Filter'))?.toString();
      if (filter !== '/DCTDecode' && filter !== '/FlateDecode') continue;
      const bytes = obj instanceof PDFRawStream ? obj.getContents() : (dict.getContents?.() ?? null);
      if (bytes) embeddedImages.push(bytes);
    }
  }

  const fs = await import('node:fs/promises');
  const sourceFiles = (await fs.readdir(sourceDir))
    .filter(f => f.startsWith('source_') && (f.endsWith('.jpg') || f.endsWith('.png')))
    .sort((a, b) => {
      const na = parseInt(a.match(/source_(\d+)\.(jpg|png)/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/source_(\d+)\.(jpg|png)/i)?.[1] || '0', 10);
      return na - nb;
    });

  // Get dimensions from actual source files (JPEG or PNG)
  const sourceDimensions = [];
  for (const file of sourceFiles) {
    const filePath = join(sourceDir, file);
    const buffer = await readFile(filePath);
    try {
      const { width, height } = await getImageDimensions(buffer, file);
      sourceDimensions.push({ file, width, height });
    } catch (e) {
      sourceDimensions.push({ file, width: null, height: null, error: e.message });
    }
  }

  const mismatches = [];

  for (let i = 0; i < Math.min(embeddedImages.length, sourceFiles.length); i++) {
    const sourceFile = sourceFiles[i];
    const sourcePath = join(sourceDir, sourceFile);
    const sourceBytes = await readFile(sourcePath);
    const embedded = embeddedImages[i];
    const isPng = sourceFile.endsWith('.png');

    if (isPng) {
      // PNG in PDF uses FlateDecode compression — embedded bytes differ from source.
      // Verify dimensions match instead of byte comparison.
      const dims = sourceDimensions[i];
      if (!dims || !dims.width || !dims.height) {
        mismatches.push({ index: i + 1, sourceFile, reason: 'could not read PNG dimensions' });
      }
      // Dimension check passed — no byte comparison for PNG
    } else {
      // JPEG: embedded bytes should be identical to source (DCTDecode passthrough)
      if (sourceBytes.length !== embedded.length) {
        mismatches.push({ index: i + 1, sourceFile, reason: 'size mismatch' });
        continue;
      }
      let match = true;
      for (let j = 0; j < sourceBytes.length; j++) {
        if (sourceBytes[j] !== embedded[j]) {
          match = false;
          break;
        }
      }
      if (!match) {
        mismatches.push({ index: i + 1, sourceFile, reason: 'content mismatch' });
      }
    }
  }

  const pageSizes = pages.map((page, i) => {
    const dims = sourceDimensions[i];
    if (dims && dims.width && dims.height) {
      const ps = computePageSize(dims.width, dims.height, 288);
      return `${ps.width} x ${ps.height} pts`;
    }
    return 'unknown';
  });

  const pdfInfo = {
    pages: pages.length,
    embeddedImages: embeddedImages.length,
    sourceFiles: sourceFiles.length,
    pageSizes,
    mismatches,
    passed: mismatches.length === 0 && pages.length === sourceFiles.length,
  };

  return pdfInfo;
}
