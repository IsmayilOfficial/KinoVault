import type { MediaItem } from './catalog.ts';

export interface ParsedSubtitleCue {
  startSec: number;
  endSec: number;
  text: string;
}

const MAX_SUBTITLE_BYTES = 512 * 1024;
const MAX_CUES = 1500;

function parseTimestampToSeconds(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  let hours = 0;
  let minutes = 0;
  let seconds = 0;

  if (parts.length === 3) {
    hours = Number(parts[0]);
    minutes = Number(parts[1]);
    seconds = Number(parts[2]);
  } else {
    minutes = Number(parts[0]);
    seconds = Number(parts[1]);
  }

  if (
    !Number.isFinite(hours) ||
    !Number.isFinite(minutes) ||
    !Number.isFinite(seconds) ||
    hours < 0 ||
    minutes < 0 ||
    minutes >= 60 ||
    seconds < 0 ||
    seconds >= 60
  ) {
    return null;
  }

  return Math.round((hours * 3600 + minutes * 60 + seconds) * 1000) / 1000;
}

export function formatVttTimestamp(totalSec: number): string {
  const clamped = Math.max(0, totalSec);
  const hours = Math.floor(clamped / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const safeMs = ms >= 1000 ? 999 : ms;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(safeMs).padStart(3, '0')}`;
}

function sanitizeCueText(raw: string): string {
  return raw
    .replace(/<\/?[^>]+>/g, '')
    .replace(/\r/g, '')
    .trim();
}

export function parseWebVttCues(vtt: string): ParsedSubtitleCue[] {
  const normalized = vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues: ParsedSubtitleCue[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.trim() !== '');
    if (lines.length === 0) continue;

    const first = lines[0].trim();
    if (
      first.startsWith('WEBVTT') ||
      first.startsWith('NOTE') ||
      first.startsWith('STYLE') ||
      first.startsWith('REGION')
    ) {
      continue;
    }

    let timingIdx = lines.findIndex((l) => l.includes('-->'));
    if (timingIdx === -1) continue;

    const timingLine = lines[timingIdx];
    const arrowParts = timingLine.split('-->');
    if (arrowParts.length !== 2) continue;

    const startRaw = arrowParts[0].trim();
    const endRaw = arrowParts[1].trim().split(/\s+/)[0];
    const startSec = parseTimestampToSeconds(startRaw);
    const endSec = parseTimestampToSeconds(endRaw);
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = sanitizeCueText(lines.slice(timingIdx + 1).join('\n'));
    if (!text) continue;

    cues.push({ startSec, endSec, text });
    if (cues.length >= MAX_CUES) break;
  }

  return cues.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

export function cuesToWebVtt(cues: ParsedSubtitleCue[]): string {
  const body = cues
    .map(
      (cue, idx) =>
        `${idx + 1}\n${formatVttTimestamp(cue.startSec)} --> ${formatVttTimestamp(cue.endSec)}\n${cue.text}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function convertSrtOrVttToWebVtt(
  rawInput: string
): { ok: true; vtt: string; cues: ParsedSubtitleCue[] } | { ok: false; error: string } {
  if (typeof rawInput !== 'string') {
    return { ok: false, error: 'Subtitle file content must be text.' };
  }
  if (Buffer.byteLength(rawInput, 'utf8') > MAX_SUBTITLE_BYTES) {
    return { ok: false, error: 'Subtitle file exceeds the 512 KB limit.' };
  }

  const normalized = rawInput.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) {
    return { ok: false, error: 'Subtitle content is empty.' };
  }

  const cues = parseWebVttCues(normalized);
  if (cues.length === 0) {
    return {
      ok: false,
      error: 'No valid WebVTT or SRT timed cues found (expected timestamps like 00:00:02.000 --> 00:00:06.000).',
    };
  }

  return {
    ok: true,
    vtt: cuesToWebVtt(cues),
    cues,
  };
}

export function buildDefaultTimedVtt(options: {
  media: MediaItem;
  episodeTitle?: string | null;
  episodeSynopsis?: string | null;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  durationSeconds: number;
  code: string;
}): { vtt: string; cues: ParsedSubtitleCue[] } {
  const { media, episodeTitle, episodeSynopsis, seasonNumber, episodeNumber, durationSeconds, code } =
    options;
  const dur = Math.max(12, durationSeconds || 24);
  const langTag = code.split('-')[0].toUpperCase();
  const isClosedCaptions = code.endsWith('-cc');
  const sourceSynopsis = (episodeSynopsis || media.synopsis || media.tagline || media.title).trim();
  const sentences = sourceSynopsis
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const lines: string[] = [
    isClosedCaptions
      ? `[Atmospheric ${media.audio} score swells]`
      : langTag === 'ES'
        ? `[ES] ${media.title} — ${media.tagline}`
        : langTag === 'FR'
          ? `[FR] ${media.title} — ${media.tagline}`
          : `${media.title} — ${media.tagline}`,
    episodeTitle
      ? `S${seasonNumber ?? 1} E${episodeNumber ?? 1}: ${episodeTitle}`
      : `Directed by ${media.director} (${media.year})`,
    sentences[0] || media.tagline,
    sentences[1] || media.synopsis,
    isClosedCaptions
      ? `[Tension builds · ${media.genres[0] ?? 'Cinema'} motif continues]`
      : `[${langTag}] ${media.cast.slice(0, 2).join(', ') || media.director}`,
  ];

  const count = lines.length;
  const sliceLen = dur / count;
  const cues: ParsedSubtitleCue[] = lines.map((text, idx) => {
    const startSec = Math.round((idx * sliceLen + 0.2) * 100) / 100;
    const rawEnd = Math.min(dur - 0.1, (idx + 1) * sliceLen - 0.2);
    const endSec = Math.max(startSec + 1.2, Math.round(rawEnd * 100) / 100);
    return {
      startSec,
      endSec: Math.min(dur, endSec),
      text: !isClosedCaptions && langTag !== 'EN' && !text.startsWith(`[${langTag}]`)
        ? `[${langTag}] ${text}`
        : text,
    };
  });

  return {
    vtt: cuesToWebVtt(cues),
    cues,
  };
}
