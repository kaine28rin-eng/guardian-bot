// src/bot/commands/admin.commands.ts
// All moderation commands for Guardian bot

import { Telegraf } from 'telegraf';
import { GuardianContext } from '../../types';
import { prisma, upsertUser, getWarningCount } from '../../db';
import { dispatchAction } from '../../services/moderation/engine';
import { ModerationAction } from '../../types';
import {
  addToWhitelistCache,
  removeFromWhitelistCache,
  invalidateSettings,
} from '../../services/cache/redis';
import { log } from '../../services/logging/logger';
import { requireRole } from '../middleware';
import { escapeHtml } from '../../utils/text';

export function registerAdminCommands(bot: Telegraf<GuardianContext>): void {

  // ─── /warn ─────────────────────────────────────────────────────────────────

  bot.command('warn', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('⚠️ Reply to a message or provide a user ID.');

    const reason = extractReason(ctx) || 'No reason provided';

    const chat = await requireChat(ctx);
    if (!chat) return;

    const user = await upsertUser({ id: target.id, username: target.username, first_name: target.first_name });

    // Escalate
    const warnCount = await incrementWarning(user.id, chat.id, reason);
    const maxWarnings = ctx.chatSettings?.maxWarnings ?? 3;

    await ctx.reply(
      `⚠️ <b>Warning issued</b>\n` +
      `User: <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a>\n` +
      `Reason: ${escapeHtml(reason)}\n` +
      `Warnings: <b>${warnCount}/${maxWarnings}</b>`,
      { parse_mode: 'HTML' },
    );

    if (warnCount >= maxWarnings) {
      await dispatchAction(ctx, target.id, ctx.chat!.id, ModerationAction.MUTE, 'max_warnings_reached');
    }

    log.moderation('/warn', { targetId: target.id, reason, warnCount });
  });

  // ─── /warnings ─────────────────────────────────────────────────────────────

  bot.command('warnings', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to check warnings.');

    const chat = await requireChat(ctx);
    if (!chat) return;

    const user = await prisma.user.findFirst({ where: { telegramId: BigInt(target.id) } });
    if (!user) return ctx.reply('User not found in database.');

    const count = await getWarningCount(user.id, chat.id);

    await ctx.reply(
      `📋 <b>Warnings</b>\n` +
      `User: <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a>\n` +
      `Warnings: <b>${count}/${ctx.chatSettings?.maxWarnings ?? 3}</b>`,
      { parse_mode: 'HTML' },
    );
  });

  // ─── /resetwarns ───────────────────────────────────────────────────────────

  bot.command('resetwarns', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to reset warnings.');

    const chat = await requireChat(ctx);
    if (!chat) return;

    const user = await prisma.user.findFirst({ where: { telegramId: BigInt(target.id) } });
    if (!user) return ctx.reply('User not found.');

    await prisma.warning.deleteMany({ where: { userId: user.id, chatId: chat.id } });

    await ctx.reply(`✅ Warnings reset for <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a>`, { parse_mode: 'HTML' });
  });

  // ─── /mute ─────────────────────────────────────────────────────────────────

  bot.command('mute', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to mute a user.');

    const reason = extractReason(ctx) || 'Muted by admin';
    const duration = ctx.chatSettings?.muteDuration ?? 3600;

    await dispatchAction(ctx, target.id, ctx.chat!.id, ModerationAction.MUTE, reason, undefined, duration);
    log.moderation('/mute', { targetId: target.id, reason, duration });
  });

  // ─── /unmute ───────────────────────────────────────────────────────────────

  bot.command('unmute', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to unmute a user.');

    await ctx.telegram.restrictChatMember(ctx.chat!.id, target.id, {
      permissions: {
        can_send_messages: true,
        can_send_media_messages: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
      },
    });

    await ctx.reply(`🔊 <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a> has been unmuted.`, { parse_mode: 'HTML' });
  });

  // ─── /ban ──────────────────────────────────────────────────────────────────

  bot.command('ban', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to ban a user.');

    const reason = extractReason(ctx) || 'Banned by admin';

    await dispatchAction(ctx, target.id, ctx.chat!.id, ModerationAction.PERMANENT_BAN, reason);
    log.moderation('/ban', { targetId: target.id, reason });
  });

  // ─── /unban ────────────────────────────────────────────────────────────────

  bot.command('unban', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to unban a user.');

    await ctx.telegram.unbanChatMember(ctx.chat!.id, target.id, { only_if_banned: true });
    await ctx.reply(`✅ <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a> has been unbanned.`, { parse_mode: 'HTML' });
  });

  // ─── /kick ─────────────────────────────────────────────────────────────────

  bot.command('kick', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to kick a user.');

    const reason = extractReason(ctx) || 'Kicked by admin';
    await dispatchAction(ctx, target.id, ctx.chat!.id, ModerationAction.KICK, reason);
  });

  // ─── /whitelist ────────────────────────────────────────────────────────────

  bot.command('whitelist', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to whitelist a user.');

    const chat = await requireChat(ctx);
    if (!chat) return;

    const user = await upsertUser({ id: target.id, username: target.username, first_name: target.first_name });

    await prisma.whitelist.upsert({
      where: { userId_chatId: { userId: user.id, chatId: chat.id } },
      update: {},
      create: { userId: user.id, chatId: chat.id },
    });

    await addToWhitelistCache(String(ctx.chat!.id), String(target.id));

    await ctx.reply(
      `✅ <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a> added to whitelist. They will bypass all filters.`,
      { parse_mode: 'HTML' },
    );
  });

  // ─── /unwhitelist ──────────────────────────────────────────────────────────

  bot.command('unwhitelist', requireRole('ADMIN' as any), async (ctx) => {
    const target = await resolveTarget(ctx);
    if (!target) return ctx.reply('Reply to a message to remove from whitelist.');

    const chat = await requireChat(ctx);
    if (!chat) return;

    const user = await prisma.user.findFirst({ where: { telegramId: BigInt(target.id) } });
    if (user) {
      await prisma.whitelist.deleteMany({ where: { userId: user.id, chatId: chat.id } });
      await removeFromWhitelistCache(String(ctx.chat!.id), String(target.id));
    }

    await ctx.reply(`✅ <a href="tg://user?id=${target.id}">${escapeHtml(target.first_name)}</a> removed from whitelist.`, { parse_mode: 'HTML' });
  });

  // ─── /whitelisted ──────────────────────────────────────────────────────────

  bot.command('whitelisted', requireRole('ADMIN' as any), async (ctx) => {
    const chat = await requireChat(ctx);
    if (!chat) return;

    const list = await prisma.whitelist.findMany({
      where: { chatId: chat.id },
      include: { user: true },
    });

    if (list.length === 0) return ctx.reply('No whitelisted users in this chat.');

    const lines = list.map((w) => `• <a href="tg://user?id=${w.user.telegramId}">${escapeHtml(w.user.firstName ?? 'Unknown')}</a>`);
    await ctx.reply(`🛡️ <b>Whitelisted Users</b>\n${lines.join('\n')}`, { parse_mode: 'HTML' });
  });

  // ─── /addword ──────────────────────────────────────────────────────────────

  bot.command('addword', requireRole('ADMIN' as any), async (ctx) => {
    const word = ctx.message.text.split(' ').slice(1).join(' ').trim().toLowerCase();
    if (!word) return ctx.reply('Usage: /addword <word>');

    const chat = await requireChat(ctx);
    if (!chat) return;

    await prisma.bannedWord.upsert({
      where: { chatId_word: { chatId: chat.id, word } },
      update: {},
      create: { chatId: chat.id, word },
    });

    await ctx.reply(`🚫 Word "<b>${escapeHtml(word)}</b>" added to banned list.`, { parse_mode: 'HTML' });
  });

  // ─── /removeword ───────────────────────────────────────────────────────────

  bot.command('removeword', requireRole('ADMIN' as any), async (ctx) => {
    const word = ctx.message.text.split(' ').slice(1).join(' ').trim().toLowerCase();
    if (!word) return ctx.reply('Usage: /removeword <word>');

    const chat = await requireChat(ctx);
    if (!chat) return;

    await prisma.bannedWord.deleteMany({ where: { chatId: chat.id, word } });
    await ctx.reply(`✅ Word "<b>${escapeHtml(word)}</b>" removed from banned list.`, { parse_mode: 'HTML' });
  });

  // ─── /listwords ────────────────────────────────────────────────────────────

  bot.command('listwords', requireRole('ADMIN' as any), async (ctx) => {
    const chat = await requireChat(ctx);
    if (!chat) return;

    const words = await prisma.bannedWord.findMany({ where: { chatId: chat.id } });
    if (words.length === 0) return ctx.reply('No banned words configured.');

    const list = words.map((w) => `• <code>${escapeHtml(w.word)}</code>`).join('\n');
    await ctx.reply(`🚫 <b>Banned Words</b>\n${list}`, { parse_mode: 'HTML' });
  });

  // ─── /setlink ──────────────────────────────────────────────────────────────

  bot.command('setlink', requireRole('ADMIN' as any), async (ctx) => {
    const content = ctx.message.text.split(' ').slice(1).join(' ').trim();
    if (!content) return ctx.reply('Usage: /setlink <text or URL>');

    const chat = await requireChat(ctx);
    if (!chat) return;

    await prisma.linkSettings.upsert({
      where: { chatId: chat.id },
      update: { content, isEnabled: true },
      create: { chatId: chat.id, content, isEnabled: true },
    });

    await ctx.reply('✅ Link saved. When someone sends "-" I will reply with it.');
  });

  // ─── /getlink ──────────────────────────────────────────────────────────────

  bot.command('getlink', requireRole('ADMIN' as any), async (ctx) => {
    const chat = await requireChat(ctx);
    if (!chat) return;

    const link = await prisma.linkSettings.findUnique({ where: { chatId: chat.id } });
    if (!link?.content) return ctx.reply('No link configured. Use /setlink <content>');

    await ctx.reply(`🔗 Current link:\n<code>${escapeHtml(link.content)}</code>`, { parse_mode: 'HTML' });
  });

  // ─── /togglelinks ──────────────────────────────────────────────────────────

  bot.command('togglelinks', requireRole('ADMIN' as any), async (ctx) => {
    const chat = await requireChat(ctx);
    if (!chat) return;

    const link = await prisma.linkSettings.findUnique({ where: { chatId: chat.id } });
    const newState = !(link?.isEnabled ?? true);

    await prisma.linkSettings.upsert({
      where: { chatId: chat.id },
      update: { isEnabled: newState },
      create: { chatId: chat.id, isEnabled: newState },
    });

    await ctx.reply(`🔗 Auto-link reply: <b>${newState ? 'Enabled' : 'Disabled'}</b>`, { parse_mode: 'HTML' });
  });

  // ─── /slowmode ─────────────────────────────────────────────────────────────

  bot.command('slowmode', requireRole('ADMIN' as any), async (ctx) => {
    const seconds = parseInt(ctx.message.text.split(' ')[1] ?? '0', 10);
    if (isNaN(seconds)) return ctx.reply('Usage: /slowmode <seconds> (0 to disable)');

    await ctx.telegram.setChatSlowModeDelay(ctx.chat!.id, Math.min(seconds, 900));
    await ctx.reply(`⏱ Slow mode set to <b>${seconds}s</b>`, { parse_mode: 'HTML' });
  });

  // ─── /raidmode ─────────────────────────────────────────────────────────────

  bot.command('raidmode', requireRole('ADMIN' as any), async (ctx) => {
    const toggle = ctx.message.text.split(' ')[1]?.toLowerCase();
    const enable = toggle === 'on' || toggle === '1' || toggle === 'enable';

    const chat = await requireChat(ctx);
    if (!chat) return;

    await prisma.chatSettings.update({
      where: { chatId: chat.id },
      data: { raidMode: enable },
    });
    await invalidateSettings(String(ctx.chat!.id));

    await ctx.reply(
      `🛡️ Raid mode: <b>${enable ? '🔴 Active' : '🟢 Disabled'}</b>`,
      { parse_mode: 'HTML' },
    );
  });

  // ─── /logs ─────────────────────────────────────────────────────────────────

  bot.command('logs', requireRole('ADMIN' as any), async (ctx) => {
    const chat = await requireChat(ctx);
    if (!chat) return;

    const recent = await prisma.moderationLog.findMany({
      where: { chatId: chat.id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { user: true },
    });

    if (recent.length === 0) return ctx.reply('No moderation logs yet.');

    const lines = recent.map((l) => {
      const time = l.createdAt.toISOString().slice(11, 16);
      const name = l.user?.firstName ?? 'Unknown';
      return `[${time}] ${l.action} — ${escapeHtml(name)} — ${escapeHtml(l.reason ?? '-')}`;
    });

    await ctx.reply(`📋 <b>Recent Logs</b>\n<pre>${lines.join('\n')}</pre>`, { parse_mode: 'HTML' });
  });
}

// ─── Utility functions ────────────────────────────────────────────────────────

async function resolveTarget(ctx: GuardianContext): Promise<{ id: number; first_name: string; username?: string } | null> {
  const message = ctx.message as any;

  // Reply-based: target is the replied-to user
  if (message?.reply_to_message?.from) {
    return message.reply_to_message.from;
  }

  // Argument-based: /command @username or /command user_id
  const parts = message?.text?.split(' ') ?? [];
  const arg = parts[1];
  if (!arg) return null;

  const userId = parseInt(arg, 10);
  if (!isNaN(userId)) {
    try {
      const member = await ctx.telegram.getChatMember(ctx.chat!.id, userId);
      return member.user;
    } catch {
      return null;
    }
  }

  return null;
}

function extractReason(ctx: GuardianContext): string {
  const message = ctx.message as any;
  const parts = message?.text?.split(' ') ?? [];
  // Skip command + possible user arg
  const hasUserArg = parts[1] && !parts[1].startsWith('/');
  const reasonStart = hasUserArg ? 2 : 1;
  return parts.slice(reasonStart).join(' ').trim();
}

async function requireChat(ctx: GuardianContext) {
  if (!ctx.chat) return null;
  const chat = await prisma.chat.findFirst({
    where: { telegramId: BigInt(ctx.chat.id) },
  });
  return chat;
}

async function incrementWarning(userId: string, chatId: string, reason: string): Promise<number> {
  const existing = await prisma.warning.findFirst({
    where: { userId, chatId },
    orderBy: { createdAt: 'desc' },
  });

  const newCount = (existing?.count ?? 0) + 1;

  await prisma.warning.upsert({
    where: { id: existing?.id ?? 'new-warn' },
    update: { count: newCount, reason },
    create: { userId, chatId, reason, count: newCount },
  });

  return newCount;
}
