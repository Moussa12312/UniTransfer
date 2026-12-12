export function parseLimit(
  raw: string | number | undefined,
  defaultVal = 50,
  max = 200,
): number {
  if (raw === undefined || raw === null || raw === '') return defaultVal;
  const parsed = typeof raw === 'number' ? raw : Number.parseInt(String(raw), 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) return defaultVal;
  return Math.min(Math.max(parsed, 1), max);
}
