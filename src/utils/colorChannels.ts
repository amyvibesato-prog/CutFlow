import type { Locale } from '../i18n/types';

const STANDARD_CMYK_ORDER = ['C', 'M', 'Y', 'K'] as const;

const CHANNEL_DOT_COLORS: Record<string, string> = {
  C: '#06B6D4',
  M: '#EC4899',
  Y: '#EAB308',
  K: '#94A3B8',
};

const SPOT_FALLBACK_PALETTE = [
  '#F97316',
  '#8B5CF6',
  '#10B981',
  '#3B82F6',
  '#EF4444',
  '#14B8A6',
];

export const DEFAULT_CMYK_CHANNELS: string[] = ['C', 'M', 'Y', 'K'];

export function normalizeColorChannels(channels?: readonly string[] | null): string[] {
  if (!Array.isArray(channels) || channels.length === 0) {
    return [...DEFAULT_CMYK_CHANNELS];
  }

  const seen = new Map<string, string>();
  for (const raw of channels) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;

    const upper = trimmed.toUpperCase();
    if (upper === 'C' || upper === 'M' || upper === 'Y' || upper === 'K') {
      seen.set(upper, upper);
    } else {
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, trimmed);
      }
    }
  }

  if (seen.size === 0) {
    return [...DEFAULT_CMYK_CHANNELS];
  }

  return sortColorChannels(Array.from(seen.values()));
}

export function sortColorChannels(channels: readonly string[]): string[] {
  const cmykSet = new Set<string>();
  const spots: string[] = [];

  for (const ch of channels) {
    const upper = ch.toUpperCase();
    if (upper === 'C' || upper === 'M' || upper === 'Y' || upper === 'K') {
      cmykSet.add(upper);
    } else {
      spots.push(ch);
    }
  }

  const orderedCmyk = STANDARD_CMYK_ORDER.filter((c) => cmykSet.has(c));
  spots.sort((a, b) => a.localeCompare(b));
  return [...orderedCmyk, ...spots];
}

export function getChannelDotColor(channel: string): string {
  const upper = channel.toUpperCase();
  if (upper in CHANNEL_DOT_COLORS) {
    return CHANNEL_DOT_COLORS[upper];
  }
  let hash = 0;
  for (let i = 0; i < channel.length; i += 1) {
    hash = (hash * 31 + channel.charCodeAt(i)) | 0;
  }
  return SPOT_FALLBACK_PALETTE[Math.abs(hash) % SPOT_FALLBACK_PALETTE.length];
}

export function formatChannelsShortLabel(
  channels?: readonly string[],
  locale: Locale = 'uk'
): string {
  const norm = normalizeColorChannels(channels);
  const hasC = norm.includes('C');
  const hasM = norm.includes('M');
  const hasY = norm.includes('Y');
  const hasK = norm.includes('K');
  const isFullCmyk = hasC && hasM && hasY && hasK;
  const spots = norm.filter(
    (c) => c !== 'C' && c !== 'M' && c !== 'Y' && c !== 'K'
  );

  if (norm.length === 1 && hasK) {
    return 'K (1+0)';
  }
  if (isFullCmyk && spots.length === 0) {
    return 'CMYK (4)';
  }
  if (isFullCmyk && spots.length > 0) {
    return `CMYK+${spots.length}`;
  }
  if (norm.length === 1) {
    return `${norm[0]} (1)`;
  }
  if (locale === 'en') {
    return `${norm.length} inks`;
  }
  if (norm.length === 2 || norm.length === 3) {
    return `${norm.length} фарби`;
  }
  return `${norm.length} фарб`;
}

export function colorChannelsSignature(channels?: readonly string[]): string {
  return normalizeColorChannels(channels).join('+');
}
