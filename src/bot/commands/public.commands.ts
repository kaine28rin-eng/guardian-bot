// src/bot/commands/public.commands.ts
// Public-facing commands: /start, /help, /settings

import { Telegraf } from 'telegraf';
import { GuardianContext } from '../../types';
import { prisma } from '../../db';

const START_TEXT = `
🛡️ <b>Guardian Moderation Bot</b>

Guardian is a powerful moderation & automation bot.

• Deletes spam, scam links, and promotional messages
• Custom banned-word lists per chat
• Warn → Mute → Temp Ban → Permanent Ban escalation
• Whitelist trusted users
• Channel auto-reply: post <code>-</code> and the bot replies with your saved link
• Full moderation logs
• AI-powered threat detection
• Anti-raid protection with math CAPTCHA

<b>Add me to your group/channel and promote me as admin</b>
(Delete + Ban + Post messages permissions needed)

Type /help to see all commands.
`.trim();

const HELP_TEXT = `
🛡️ <b>Guardian — Admin Commands</b>

<b>Moderation:</b>
/warn — Warn a user (reply)
/warnings — View warning count (reply)
/resetwarns — Reset warnings (reply)
/mute — Mute user (reply)
/unmute — Unmute user (reply)
/ban — Permanently ban (reply)
/unban — Unban a user (reply)
/kick — Kick from group (reply)

<b>Filters:</b>
/addword <word> — Add banned word
/removeword <word> — Remove banned word
/listwords — List all banned words

<b>Link Auto-Reply:</b>
/setlink <text/url> — Set auto-reply for "-"
/getlink — View current link
/togglelinks — Enable/disable link reply

<b>Whitelist:</b>
/whitelist — Whitelist user (reply)
/unwhitelist — Remove from whitelist (reply)
/whitelisted — List whitelisted users

<b>Group Control:</b>
/slowmode <seconds> — Set slow mode
/raidmode on/off — Toggle raid mode
/settings — View chat settings
/logs — View recent moderation logs

<b>Tips:</b>
• All moderation commands work via <b>reply</b>
• Whitelisted users bypass all filters
• Raid mode auto-mutes new joiners
`.trim();

export function registerPublicCommands(bot: Telegraf<GuardianContext>): void {

  // ─── /start ──────────────────────────────────────────────────────────────

  bot.command('start', async (ctx) => {
    await ctx.reply(START_TEXT, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[
          { text: '📖 Help', callback_data: 'help' },
          { text: '⚙️ Settings', callback_data: 'settings' },
        ], [
          { text: '➕ Add to Group', url: `https://t.me/${ctx.botInfo.username}?startgroup=true` },
        ]],
      },
    });
  });

  // ─── /help ───────────────────────────────────────────────────────────────

  bot.command('help', async (ctx) => {
    await ctx.reply(HELP_TEXT, { parse_mode: 'HTML' });
  });

  bot.action('help', async (ctx) => {
    await ctx.editMessageText(HELP_TEXT, { parse_mode: 'HTML' });
    await ctx.answerCbQuery();
  });

  // ─── /settings ───────────────────────────────────────────────────────────

  bot.command('settings', async (ctx) => {
    if (!ctx.chat || ctx.chat.type === 'private') {
      return ctx.reply('⚙️ Add me to a group to configure settings.');
    }

    const s = ctx.chatSettings;
    if (!s) return ctx.reply('Settings not loaded for this chat.');

    const text = `
⚙️ <b>Guardian Settings</b>
Chat: <i>${(ctx.chat as any).title ?? 'Unknown'}</i>

<b>Filters:</b>
Anti-Spam: ${s.antiSpam ? '✅' : '❌'}
Anti-Links: ${s.antiLinks ? '✅' : '❌'}
Anti-Invites: ${s.antiInvites ? '✅' : '❌'}
Anti-BadWords: ${s.antiBannedWords ? '✅' : '❌'}
Anti-Flood: ${s.antiFlood ? '✅' : '❌'}
Anti-Obfuscation: ${s.antiObfuscation ? '✅' : '❌'}
Monitor Edits: ${s.monitorEdits ? '✅' : '❌'}
AI Moderation: ${s.aiModeration ? '✅' : '❌'}

<b>Escalation:</b>
Max Warnings: ${s.maxWarnings}
Mute Duration: ${s.muteDuration}s
Temp Ban Duration: ${s.tempBanDuration}s

<b>Anti-Raid:</b>
Raid Mode: ${s.raidMode ? '🔴 Active' : '🟢 Off'}
Raid Threshold: ${s.raidThreshold} joins/min
CAPTCHA: ${s.captchaEnabled ? '✅' : '❌'}
`.trim();

    await ctx.reply(text, { parse_mode: 'HTML' });
  });

  bot.action('settings', async (ctx) => {
    await ctx.answerCbQuery('Use /settings in a group to manage settings.');
  });

  // ─── Auto-link trigger: "-" message ───────────────────────────────────────

  bot.on('message', async (ctx, next) => {
    if (!ctx.chat || ctx.chat.type === 'private') return next();

    const message = ctx.message as any;
    const text = (message?.text ?? '').trim();

    if (text !== '-') return next();

    const chat = await prisma.chat.findFirst({ where: { telegramId: BigInt(ctx.chat.id) } });
    if (!chat) return next();

    const link = await prisma.linkSettings.findUnique({ where: { chatId: chat.id } });
    if (!link?.isEnabled || !link.content) return next();

    await ctx.reply(link.content, {
      disable_web_page_preview: false,
      reply_markup: link.buttonLabel && link.buttonUrl
        ? { inline_keyboard: [[{ text: link.buttonLabel, url: link.buttonUrl }]] }
        : undefined,
    });

    return next();
  });
}
