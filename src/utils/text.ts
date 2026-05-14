// src/utils/text.ts
// Text helpers: normalization, escaping, sanitization

/**
 * Normalize text for pattern matching:
 * - Lowercase
 * - Replace look-alike Unicode with ASCII
 * - Strip zero-width chars
 * - Collapse whitespace
 */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    // Zero-width chars (common bypass technique)
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    // Common Unicode → ASCII substitutions
    .replace(/[аа]/g, 'a')
    .replace(/[еe]/g, 'e')
    .replace(/[іi]/g, 'i')
    .replace(/[оo]/g, 'o')
    .replace(/[уy]/g, 'y')
    .replace(/[0]/g, 'o')
    .replace(/[1]/g, 'i')
    .replace(/[3]/g, 'e')
    .replace(/[4]/g, 'a')
    .replace(/[5]/g, 's')
    .replace(/[@]/g, 'a')
    .replace(/[$]/g, 's')
    .replace(/[!]/g, 'i')
    // Collapse whitespace
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Escape HTML entities for Telegram HTML parse mode
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Escape special Markdown v2 characters for Telegram MarkdownV2
 */
export function escapeMd(text: string): string {
  return text.replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

/**
 * Truncate text to maxLen, appending ellipsis if needed
 */
export function truncate(text: string, maxLen = 200): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + '...';
}

/**
 * Parse duration string like "1h", "30m", "2d" into seconds
 */
export function parseDuration(str: string): number | null {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;

  const n = parseInt(match[1], 10);
  switch (match[2].toLowerCase()) {
    case 's': return n;
    case 'm': return n * 60;
    case 'h': return n * 3600;
    case 'd': return n * 86400;
    default: return null;
  }
}

/**
 * Format seconds into human-readable duration
 */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
}

/**
 * Extract all URLs from text
 */
export function extractUrls(text: string): string[] {
  const urlRegex = /https?:\/\/[^\s/$.?#].[^\s]*/gi;
  return Array.from(text.matchAll(urlRegex), (m) => m[0]);
}

/**
 * Check if a string is likely a Telegram username
 */
export function isTelegramUsername(text: string): boolean {
  return /^@[a-zA-Z0-9_]{5,32}$/.test(text);
}

/**
 * Sanitize user input to prevent injection
 */
export function sanitizeInput(input: string): string {
  return input
    .replace(/[<>'"]/g, '')
    .trim()
    .slice(0, 500);
}
