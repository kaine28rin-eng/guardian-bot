// src/bot/middleware/index.ts
// Guardian middleware stack

import { MiddlewareFn } from 'telegraf';
import { GuardianContext, GuardianRole } from '../../types';
import { prisma, upsertUser, upsertChat } from '../../db';
import {
  getCachedSettings,
  setCachedSettings,
  isUserWhitelisted,
} from '../../services/cache/redis';
import { log } from '../../services/logging/logger';
import { ChatSettingsCache } from '../../types';

// ─── 1. Bootstrap: upsert user & chat, attach to ctx ─────────────────────────

export const bootstrapMiddleware: MiddlewareFn<GuardianContext> = async (ctx, next) => {
  try {
    if (ctx.from) await upsertUser(ctx.from);
    if (ctx.chat && ctx.chat.type !== 'private') {
      await upsertChat(ctx.chat as any);
    }
  } catch (err) {
    log.error('Bootstrap middleware error', { err });
  }
  return next();
};

// ─── 2. Settings loader ────────────────────────────────────────────────────────

export const settingsMiddleware: MiddlewareFn<GuardianContext> = async (ctx, next) => {
  if (!ctx.chat || ctx.chat.type === 'private') return next();

  const chatTelegramId = String(ctx.chat.id);

  // Try cache first
  let settings = await getCachedSettings(chatTelegramId);

  if (!settings) {
    // Load from DB
    const chat = await prisma.chat.findFirst({
      where: { telegramId: BigInt(chatTelegramId) },
      include: { settings: true },
    });

    if (chat?.settings) {
      settings = mapDbSettings(chat.settings, chat.telegramId);
      await setCachedSettings(chatTelegramId, settings);
    }
  }

  if (settings) {
    ctx.chatSettings = settings;
  }

  return next();
};

// ─── 3. Whitelist check ───────────────────────────────────────────────────────

export const whitelistMiddleware: MiddlewareFn<GuardianContext> = async (ctx, next) => {
  if (!ctx.from || !ctx.chat) return next();

  const chatId = String(ctx.chat.id);
  const userId = String(ctx.from.id);

  ctx.isWhitelisted = await isUserWhitelisted(chatId, userId);

  return next();
};

// ─── 4. Admin guard factory ───────────────────────────────────────────────────

export function requireRole(minRole: GuardianRole): MiddlewareFn<GuardianContext> {
  return async (ctx, next) => {
    if (!ctx.from || !ctx.chat) return;

    // Always allow bot owner
    if (ctx.from.id === Number(process.env.BOT_OWNER_ID)) return next();

    try {
      const member = await ctx.telegram.getChatMember(ctx.chat.id, ctx.from.id);
      const tgStatus = member.status;

      const hasPermission =
        tgStatus === 'creator' ||
        tgStatus === 'administrator';

      if (!hasPermission) {
        await ctx.reply('🚫 You do not have permission to use this command.');
        return;
      }

      return next();
    } catch (err) {
      log.error('requireRole check failed', { err });
      await ctx.reply('❌ Could not verify permissions.');
    }
  };
}

// ─── 5. Anti-crash / error boundary ──────────────────────────────────────────

export const errorBoundary: MiddlewareFn<GuardianContext> = async (ctx, next) => {
  try {
    return await next();
  } catch (err: any) {
    log.error('Unhandled middleware error', {
      err: err.message,
      chatId: ctx.chat?.id,
      userId: ctx.from?.id,
      updateType: ctx.updateType,
    });

    // Don't crash the bot — swallow and continue
  }
};

// ─── 6. Rate limiter for commands ─────────────────────────────────────────────

const commandCooldowns = new Map<string, number>();
const COMMAND_COOLDOWN_MS = 1_000; // 1 second between commands per user

export const rateLimitMiddleware: MiddlewareFn<GuardianContext> = async (ctx, next) => {
  if (!ctx.from) return next();

  const key = `${ctx.from.id}:${ctx.chat?.id ?? 'pm'}`;
  const lastCmd = commandCooldowns.get(key) ?? 0;
  const now = Date.now();

  if (now - lastCmd < COMMAND_COOLDOWN_MS) {
    return; // silently drop
  }

  commandCooldowns.set(key, now);

  // Cleanup old entries periodically
  if (commandCooldowns.size > 10_000) {
    const cutoff = now - 60_000;
    for (const [k, v] of commandCooldowns.entries()) {
      if (v < cutoff) commandCooldowns.delete(k);
    }
  }

  return next();
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function mapDbSettings(s: any, chatTelegramId: bigint): ChatSettingsCache {
  return {
    chatTelegramId,
    maxWarnings: s.maxWarnings,
    muteDuration: s.muteDuration,
    tempBanDuration: s.tempBanDuration,
    antiSpam: s.antiSpam,
    antiLinks: s.antiLinks,
    antiInvites: s.antiInvites,
    antiBannedWords: s.antiBannedWords,
    antiFlood: s.antiFlood,
    antiEmoji: s.antiEmoji,
    maxEmoji: s.maxEmoji,
    antiObfuscation: s.antiObfuscation,
    antiHiddenLinks: s.antiHiddenLinks,
    monitorEdits: s.monitorEdits,
    aiModeration: s.aiModeration,
    aiThreshold: s.aiThreshold,
    raidMode: s.raidMode,
    raidThreshold: s.raidThreshold,
    captchaEnabled: s.captchaEnabled,
    logChannelId: undefined,
  };
}
