// src/bot/handlers/message.handler.ts
// Scans every incoming message through the moderation engine

import { GuardianContext } from '../../types';
import { scanMessage, escalate, dispatchAction } from '../../services/moderation/engine';
import { prisma, getBannedWords } from '../../db';
import { log } from '../../services/logging/logger';
import { ModerationAction } from '../../types';

// Default fallback settings (when DB not yet loaded)
const DEFAULT_SETTINGS = {
  chatTelegramId: BigInt(0),
  maxWarnings: 3,
  muteDuration: 3600,
  tempBanDuration: 86400,
  antiSpam: true,
  antiLinks: true,
  antiInvites: true,
  antiBannedWords: true,
  antiFlood: true,
  antiEmoji: false,
  maxEmoji: 10,
  antiObfuscation: true,
  antiHiddenLinks: true,
  monitorEdits: true,
  aiModeration: false,
  aiThreshold: 0.75,
  raidMode: false,
  raidThreshold: 10,
  captchaEnabled: false,
};

export async function handleMessage(ctx: GuardianContext): Promise<void> {
  // Only scan group/supergroup messages
  if (!ctx.chat || ctx.chat.type === 'private') return;
  if (!ctx.from || ctx.from.is_bot) return;

  // Skip whitelisted users
  if (ctx.isWhitelisted) return;

  const message = ctx.message as any;
  const text: string = message?.text ?? message?.caption ?? '';
  if (!text) return;

  const settings = ctx.chatSettings ?? DEFAULT_SETTINGS;
  const chatId = String(ctx.chat.id);
  const userId = String(ctx.from.id);

  // Get banned words for this chat
  const chat = await prisma.chat.findFirst({ where: { telegramId: BigInt(chatId) } });
  const bannedWords = chat ? await getBannedWords(chat.id) : [];

  // Run scan
  const scan = await scanMessage(text, chatId, userId, settings as any, bannedWords);

  if (!scan.flagged) return;

  const primaryReason = scan.reasons[0] ?? 'policy_violation';

  log.moderation('Message flagged', {
    userId,
    chatId,
    reasons: scan.reasons,
    aiScore: scan.aiScore,
  });

  // Determine action — highest severity wins
  const primaryAction = pickHighestAction(scan.actions);

  if (primaryAction === ModerationAction.DELETE) {
    // Delete first, then warn via escalation
    await dispatchAction(ctx, ctx.from.id, ctx.chat.id, ModerationAction.DELETE, primaryReason, message.message_id);

    if (chat) {
      const user = await prisma.user.findFirst({ where: { telegramId: BigInt(userId) } });
      if (user) {
        const escalatedAction = await escalate(user.id, chat.id, primaryReason, settings as any);
        if (escalatedAction !== ModerationAction.WARN) {
          await dispatchAction(ctx, ctx.from.id, ctx.chat.id, escalatedAction, primaryReason);
        } else {
          // Send warning message
          const warnCount = await getWarnCount(user.id, chat.id);
          await ctx.reply(
            `⚠️ <b>Warning</b> (<a href="tg://user?id=${ctx.from.id}">${ctx.from.first_name}</a>)\n` +
            `Reason: ${primaryReason}\n` +
            `Warnings: ${warnCount}/${settings.maxWarnings}`,
            { parse_mode: 'HTML' },
          );
        }
      }
    }
  } else if (primaryAction !== ModerationAction.NONE) {
    await dispatchAction(ctx, ctx.from.id, ctx.chat.id, primaryAction, primaryReason, message.message_id);
  }
}

// ─── Edit monitor handler ─────────────────────────────────────────────────────

export async function handleEditedMessage(ctx: GuardianContext): Promise<void> {
  if (!ctx.chat || ctx.chat.type === 'private') return;
  if (!ctx.from || ctx.from.is_bot) return;
  if (!ctx.chatSettings?.monitorEdits) return;
  if (ctx.isWhitelisted) return;

  const message = ctx.editedMessage as any;
  const text: string = message?.text ?? message?.caption ?? '';
  if (!text) return;

  const settings = ctx.chatSettings;
  const chatId = String(ctx.chat.id);
  const userId = String(ctx.from.id);

  const chat = await prisma.chat.findFirst({ where: { telegramId: BigInt(chatId) } });
  const bannedWords = chat ? await getBannedWords(chat.id) : [];

  const scan = await scanMessage(text, chatId, userId, settings as any, bannedWords);

  if (!scan.flagged) return;

  log.moderation('Edited message bypass detected', { userId, chatId, reasons: scan.reasons });

  // Log edit attempt
  if (chat) {
    await prisma.editLog.create({
      data: {
        chatId: chat.id,
        userId: BigInt(userId),
        messageId: BigInt(message.message_id),
        editedText: text.slice(0, 2000),
        flagged: true,
        actionTaken: 'DELETE' as any,
      },
    });
  }

  // Delete the edited message
  await dispatchAction(ctx, ctx.from.id, ctx.chat.id, ModerationAction.DELETE, 'edit_bypass', message.message_id);

  await ctx.reply(
    `🚫 <b>Edited message removed</b>\n<a href="tg://user?id=${ctx.from.id}">${ctx.from.first_name}</a> attempted to bypass filters via edit.`,
    { parse_mode: 'HTML' },
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ACTION_SEVERITY: Record<ModerationAction, number> = {
  [ModerationAction.NONE]:          0,
  [ModerationAction.DELETE]:        1,
  [ModerationAction.WARN]:          2,
  [ModerationAction.MUTE]:          3,
  [ModerationAction.KICK]:          4,
  [ModerationAction.TEMP_BAN]:      5,
  [ModerationAction.PERMANENT_BAN]: 6,
};

function pickHighestAction(actions: ModerationAction[]): ModerationAction {
  if (actions.length === 0) return ModerationAction.NONE;
  return actions.reduce((a, b) =>
    ACTION_SEVERITY[a] >= ACTION_SEVERITY[b] ? a : b,
  );
}

async function getWarnCount(userId: string, chatId: string): Promise<number> {
  const warn = await prisma.warning.findFirst({
    where: { userId, chatId },
    orderBy: { createdAt: 'desc' },
  });
  return warn?.count ?? 1;
}
