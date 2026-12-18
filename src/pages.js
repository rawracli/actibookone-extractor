export function parsePages(input) {
  if (!input || !input.trim()) {
    throw new Error('Invalid page selection: empty');
  }
  const result = new Set();
  const parts = input.split(',').map(s => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [start, end] = part.split('-').map(Number);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start) {
        throw new Error(`Invalid page range: ${part}`);
      }
      for (let i = start; i <= end; i++) result.add(i);
    } else {
      const n = Number(part);
      if (!Number.isInteger(n) || n < 1) {
        throw new Error(`Invalid page number: ${part}`);
      }
      result.add(n);
    }
  }
  if (result.size === 0) throw new Error('Invalid page selection: no pages');
  return Array.from(result).sort((a, b) => a - b);
}

export function resolvePages(input, total) {
  const pages = input ? parsePages(input) : Array.from({ length: total }, (_, i) => i + 1);
  const invalid = pages.filter(p => p < 1 || p > total);
  if (invalid.length > 0) {
    throw new Error(`Page(s) ${invalid.join(', ')} outside the available range 1-${total}`);
  }
  return pages;
}
