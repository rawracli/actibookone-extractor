export function sourceFileName(page) {
  if (!Number.isInteger(page) || page < 1) {
    throw new Error('Page must be a positive integer');
  }
  return `source_${String(page).padStart(3, '0')}.jpg`;
}
