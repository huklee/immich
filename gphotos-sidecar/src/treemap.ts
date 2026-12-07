import { toDay } from './sync.ts';

export type MonthStat = { month: string; count: number; bytes: number; google: number };

/** Photos per local month (oldest first); `google` counts the ones this sidecar imported. */
export const monthlyStats = (assets: { id: string; takenAt: string; bytes: number }[], imported: Set<string>) => {
  const months = new Map<string, MonthStat>();
  for (const { id, takenAt, bytes } of assets) {
    const month = toDay(new Date(takenAt)).slice(0, 7);
    const stat = months.get(month) ?? { month, count: 0, bytes: 0, google: 0 };
    stat.count++;
    stat.bytes += bytes;
    stat.google += imported.has(id) ? 1 : 0;
    months.set(month, stat);
  }
  return [...months.values()].toSorted((a, b) => a.month.localeCompare(b.month));
};

/**
 * Squarified treemap: one rectangle per value (same order), tiling x/y/w/h with areas in proportion.
 * Self-contained on purpose: the status page inlines it via `squarify.toString()`.
 */
export function squarify(values: number[], x: number, y: number, w: number, h: number) {
  const total = values.reduce((sum, value) => sum + value, 0);
  const areas = values.map((value) => (total > 0 ? (value * w * h) / total : 0));
  const out: { x: number; y: number; w: number; h: number }[] = [];
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max((side * side * Math.max(...row)) / (sum * sum), (sum * sum) / (side * side * Math.min(...row)));
  };
  const place = (row: number[]) => {
    const sum = row.reduce((a, b) => a + b, 0);
    if (w >= h) {
      const width = h > 0 ? sum / h : 0;
      let top = y;
      for (const area of row) {
        const height = width > 0 ? area / width : 0;
        out.push({ x, y: top, w: width, h: height });
        top += height;
      }
      x += width;
      w -= width;
    } else {
      const height = w > 0 ? sum / w : 0;
      let left = x;
      for (const area of row) {
        const width = height > 0 ? area / height : 0;
        out.push({ x: left, y, w: width, h: height });
        left += width;
      }
      y += height;
      h -= height;
    }
  };
  let row: number[] = [];
  for (const area of areas) {
    const side = Math.min(w, h);
    if (row.length > 0 && area > 0 && worst([...row, area], side) > worst(row, side)) {
      place(row);
      row = [];
    }
    row.push(area);
  }
  if (row.length > 0) {
    place(row);
  }
  return out;
}
