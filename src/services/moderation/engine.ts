// src/services/moderation/engine.ts
// Guardian Moderation Engine — pattern scanning, escalation, action dispatch

import { Context } from 'telegraf';
import { Message } from 'telegraf/types';
import { prisma } from '../../db';
import { log } from '../logging/logger';
import {
  trackFlood,
  checkDuplicate,
  isUserWhitelisted,
} from '../cache/redis';
import { aiModerateMessage } from '../ai/moderator';
import {
  ModerationAction,
  ModerationResult,
  ScanResult,
  ChatSettingsCache,
  ThreatLevel,
} from '../../types';
import { CONSTANTS } from '../../config';
import { escapeHtml, normalizeText } from '../../utils/text';

// ─── Pattern Lists ────────────────────────────────────────────────────────────

const SCAM_PATTERNS = [
  /t\.me\/\+[a-zA-Z0-9]+/i,            // invite links
  /t\.me\/[a-zA-Z0-9_]{5,}/i,          // t.me links
  /bit\.ly|tinyurl|rebrand\.ly|is\.gd/i,// shorteners
  /free\s*(usdt|btc|eth|crypto)/i,
  /double\s*your\s*(money|crypto|btc)/i,
  /(airdrop|giveaway).{0,30}(click|join|send)/i,
  /investment.{0,20}(profit|return|guaranteed)/i,
  /(paypal|cashapp|venmo).{0,20}(send|flip|money)/i,
];

const PHISHING_DOMAINS = [
  /paypa[l1]\.com/i,
  /te[l1]egram\.org/i,
  /b[l1]nance\.com/i,
  /[l1]nstagram\.com/i,
  /fa[c¢]ebook\.com/i,
];

const OBFUSCATION_PATTERNS = [
  /p[o0][r®]n/i,
  /pr[o0]n/i,
  /c[@a][r®]d/i,
  /c\.c\b/i,
  /cr[3e]d[i1]t/i,
  /v[i1][s$]a/i,
  /[s5][e3][x*]/i,
  /f[u*][c(k)]/i,
  /[cс][o0][c(k)]/i,
];

const CRYPTO_SCAM_PATTERNS = [
  /send\s*\d+\s*(btc|eth|usdt)/i,
  /wallet\s*address/i,
  /crypto\s*(signal|pump|roi)/i,
  /nft\s*(mint|whitelist|free)/i,
];

// ─── Main Message Scanner ────────────────────────────────────────────────────

export async function scanMessage(
  text: string,
  chatId: string,
  userId: string,
  settings: ChatSettingsCache,
  bannedWords: string[],
): Promise<ScanResult> {
  const result: ScanResult = {
    flagged: false,
    reasons: [],
    actions: [],
  };

  const normalizedText = normalizeText(text);

  // 1. Banned words check
  if (settings.antiBannedWords && bannedWords.length > 0) {
    for (const word of bannedWords) {
      const pattern = new RegExp(`\\b${escapeRegex(word)}\\b`, 'i');
      if (pattern.test(normalizedText)) {
        result.flagged = true;
        result.reasons.push(`banned_word:${word}`);
        result.actions.push(ModerationAction.DELETE);
        break;
      }
    }
  }

  // 2. Scam / phishing links
  if (settings.antiLinks) {
    for (const pattern of SCAM_PATTERNS) {
      if (pattern.test(text)) {
        result.flagged = true;
        result.reasons.push('scam_link');
        result.actions.push(ModerationAction.DELETE);
        break;
      }
    }

    for (const pattern of PHISHING_DOMAINS) {
      if (pattern.test(text)) {
        result.flagged = true;
        result.reasons.push('phishing_domain');
        result.actions.push(ModerationAction.DELETE);
        break;
      }
    }
  }

  // 3. Invite links
  if (settings.antiInvites && /t\.me\/\+/.test(text)) {
    result.flagged = true;
    result.reasons.push('invite_link');
    result.actions.push(ModerationAction.DELETE);
  }

  // 4. Obfuscated words
  if (settings.antiObfuscation) {
    for (const pattern of OBFUSCATION_PATTERNS) {
      if (pattern.test(normalizedText)) {
        result.flagged = true;
        result.reasons.push('obfuscated_word');
        result.actions.push(ModerationAction.DELETE);
        break;
      }
    }
  }

  // 5. Crypto scam patterns
  for (const pattern of CRYPTO_SCAM_PATTERNS) {
    if (pattern.test(normalizedText)) {
      result.flagged = true;
      result.reasons.push('crypto_scam');
      result.actions.push(ModerationAction.DELETE);
      break;
    }
  }

  // 6. Emoji spam
  if (settings.antiEmoji) {
    const emojiCount = countEmoji(text);
    if (emojiCount > settings.maxEmoji) {
      result.flagged = true;
      result.reasons.push(`emoji_spam:${emojiCount}`);
      result.actions.push(ModerationAction.DELETE);
    }
  }

  // 7. Flood detection
  if (settings.antiFlood) {
    const floodEntry = await trackFlood(chatId, userId);
    if (floodEntry.count > CONSTANTS.FLOOD_MAX_MESSAGES) {
      result.flagged = true;
      result.reasons.push('flood');
      result.actions.push(ModerationAction.MUTE);
    }
  }

  // 8. Duplicate message detection
  if (text.length > 10) {
    const isDuplicate = await checkDuplicate(chatId, userId, text);
    if (isDuplicate) {
      result.flagged = true;
      result.reasons.push('duplicate_message');
      result.actions.push(ModerationAction.DELETE);
    }
  }

  // 9. Hidden links (markdown abuse)
  if (settings.antiHiddenLinks && hasHiddenLinks(text)) {
    result.flagged = true;
    result.reasons.push('hidden_link');
    result.actions.push(ModerationAction.DELETE);
  }

  // 10. AI moderation (last — most expensive)
  if (settings.aiModeration && !result.flagged) {
    try {
      const aiResult = await aiModerateMessage(text);
      result.aiScore = aiResult.confidence;
      if (aiResult.flagged && aiResult.confidence >= settings.aiThreshold) {
        result.flagged = true;
        result.reasons.push(`ai:${aiResult.categories.join(',')}`);
        result.actions.push(aiResult.suggestedAction);
      }
    } catch (err) {
      log.error('AI moderation failed', { err });
    }
  }

  return result;
}

// ─── Escalation Engine ────────────────────────────────────────────────────────

export async function escalate(
  userId: string,
  chatId: string,
  reason: string,
  settings: ChatSettingsCache,
): Promise<ModerationAction> {
  // Get or create user+chat warning record
  const existing = await prisma.warning.findFirst({
    where: { userId, chatId },
    orderBy: { createdAt: 'desc' },
  });

  const newCount = (existing?.count ?? 0) + 1;

  await prisma.warning.upsert({
    where: { id: existing?.id ?? 'new' },
    update: { count: newCount },
    create: { userId, chatId, reason, count: newCount },
  });

  log.moderation('Escalation', { userId, chatId, reason, newCount });

  // Escalation ladder
  if (newCount === 1) return ModerationAction.WARN;
  if (newCount === 2) return ModerationAction.MUTE;
  if (newCount === 3) return ModerationAction.TEMP_BAN;
  return ModerationAction.PERMANENT_BAN;
}

// ─── Action Dispatcher ────────────────────────────────────────────────────────

export async function dispatchAction(
  ctx: Context,
  userId: number,
  chatId: number,
  action: ModerationAction,
  reason: string,
  messageId?: number,
  muteDuration?: number,
): Promise<void> {
  const untilDate = muteDuration
    ? Math.floor(Date.now() / 1000) + muteDuration
    : undefined;

  try {
    switch (action) {
      case ModerationAction.DELETE:
        if (messageId) {
          await ctx.telegram.deleteMessage(chatId, messageId);
        }
        break;

      case ModerationAction.WARN:
        await ctx.telegram.sendMessage(
          chatId,
          `⚠️ <b>Warning issued</b>\nUser: <a href="tg://user?id=${userId}">${userId}</a>\nReason: ${escapeHtml(reason)}`,
          { parse_mode: 'HTML' },
        );
        break;

      case ModerationAction.MUTE:
        await ctx.telegram.restrictChatMember(chatId, userId, {
          permissions: { can_send_messages: false },
          until_date: untilDate ?? Math.floor(Date.now() / 1000) + 3600,
        });
        await ctx.telegram.sendMessage(
          chatId,
          `🔇 <b>User muted</b>\nReason: ${escapeHtml(reason)}`,
          { parse_mode: 'HTML' },
        );
        break;

      case ModerationAction.TEMP_BAN:
        await ctx.telegram.banChatMember(chatId, userId, {
          until_date: untilDate ?? Math.floor(Date.now() / 1000) + 86400,
        });
        await ctx.telegram.sendMessage(
          chatId,
          `⛔ <b>Temporary ban</b>\nReason: ${escapeHtml(reason)}`,
          { parse_mode: 'HTML' },
        );
        break;

      case ModerationAction.PERMANENT_BAN:
        await ctx.telegram.banChatMember(chatId, userId);
        await ctx.telegram.sendMessage(
          chatId,
          `🚫 <b>Permanently banned</b>\nReason: ${escapeHtml(reason)}`,
          { parse_mode: 'HTML' },
        );
        break;

      case ModerationAction.KICK:
        await ctx.telegram.banChatMember(chatId, userId, {
          until_date: Math.floor(Date.now() / 1000) + 45,
        });
        break;
    }

    // Log to DB
    await logModerationAction(String(chatId), String(userId), action, reason);

  } catch (err: any) {
    log.error('dispatchAction failed', { action, userId, chatId, err: err.message });
  }
}

// ─── DB Log Helper ────────────────────────────────────────────────────────────

async function logModerationAction(
  chatId: string,
  userId: string,
  action: ModerationAction,
  reason: string,
): Promise<void> {
  try {
    // Ensure chat exists
    const chat = await prisma.chat.findFirst({ where: { telegramId: BigInt(chatId) } });
    if (!chat) return;

    // Ensure user exists
    const user = await prisma.user.findFirst({ where: { telegramId: BigInt(userId) } });
    if (!user) return;

    await prisma.moderationLog.create({
      data: {
        chatId: chat.id,
        userId: user.id,
        action: action as any,
        reason,
      },
    });
  } catch (err) {
    log.error('Failed to log moderation action', { err });
  }
}

// ─── Utility helpers ──────────────────────────────────────────────────────────

function countEmoji(text: string): number {
  const emojiRegex = /\p{Emoji_Presentation}|\p{Extended_Pictographic}/gu;
  return (text.match(emojiRegex) ?? []).length;
}

function hasHiddenLinks(text: string): boolean {
  // Detect markdown links where display text hides a URL
  const markdownLinkPattern = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g;
  let match;
  while ((match = markdownLinkPattern.exec(text)) !== null) {
    const displayText = match[1];
    const url = match[2];
    // Flag if display text doesn't look like the domain
    if (!url.includes(displayText.toLowerCase())) return true;
  }
  return false;
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
