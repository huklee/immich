export const selectors = {
  timelineItem: 'a[href*="/photo/"]',
  confirmDelete: 'button:has-text("Move to trash"), [role="button"]:has-text("Move to trash")',
  missing: 'text=/not found|no longer available|unable to load/i',
};

export const shortcuts = {
  download: 'Shift+D',
  delete: '#',
};

export const urls = {
  home: (base: string) => `${base}/?hl=en`,
  photo: (base: string, id: string) => `${base}/photo/${id}?hl=en`,
  isLogin: (url: string) => /accounts\.google\.com|\/signin|ServiceLogin|\/photos\/about/.test(url),
};

const ID = /\/photo\/([\w-]+)/;
const LABEL = /^(Photo|Video)\b.*?([A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2}:\d{2}\s?[AP]M)/;

export type TimelineItem = { id: string; takenAt: Date; video: boolean };

export const parseItem = (href: string | null, label: string | null): TimelineItem | null => {
  const id = href?.match(ID)?.[1];
  const match = label?.replaceAll(/\s+/g, ' ').match(LABEL);
  if (!id || !match) {
    return null;
  }
  const takenAt = new Date(match[2].replace(/\s?([AP]M)$/, ' $1'));
  return Number.isNaN(takenAt.getTime()) ? null : { id, takenAt, video: match[1] === 'Video' };
};
