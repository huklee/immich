import { toDay } from './sync.ts';

export type DayStat = { day: string; count: number; videos: number; imported: number; bytes: number; estimated: number };

/**
 * Google Photos items per local day (oldest first). Bytes are exact for items already in Immich
 * (`imported` maps Google id to Immich id, `sizes` maps Immich id to bytes); the rest get the average
 * size of imported items of the same kind and are counted in `estimated`.
 */
export const dailyStats = (
  items: { id: string; takenAt: Date; video: boolean }[],
  imported: Record<string, string>,
  sizes: Map<string, number>,
) => {
  const known = (id: string) => (imported[id] === undefined ? undefined : sizes.get(imported[id]));
  const average = (video: boolean) => {
    const list = items.filter((item) => item.video === video).flatMap((item) => known(item.id) ?? []);
    return list.length > 0 ? list.reduce((a, b) => a + b, 0) / list.length : 0;
  };
  const guess = { photo: average(false), video: average(true) };
  const days = new Map<string, DayStat>();
  for (const { id, takenAt, video } of items) {
    const day = toDay(takenAt);
    const stat = days.get(day) ?? { day, count: 0, videos: 0, imported: 0, bytes: 0, estimated: 0 };
    const bytes = known(id);
    stat.count++;
    stat.videos += video ? 1 : 0;
    stat.imported += bytes === undefined ? 0 : 1;
    stat.estimated += bytes === undefined ? 1 : 0;
    stat.bytes += Math.round(bytes ?? (video ? guess.video : guess.photo));
    days.set(day, stat);
  }
  return [...days.values()].toSorted((a, b) => a.day.localeCompare(b.day));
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
