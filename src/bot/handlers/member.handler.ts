// src/bot/handlers/member.handler.ts
// Handles new members: raid detection, captcha, welcome messages

import { GuardianContext } from '../../types';
import { prisma } from '../../db';
import { trackJoin, setPendingCaptcha, getPendingCaptcha, clearCaptcha } from '../../services/cache/redis';
import { log } from '../../services/logging/logger';
import { ModerationAction } from '../../types';
import { dispatchAction } from '../../services/moderation/engine';

// ─── New member joined ─────────────────────────────────────────────────────────

export async function handleNewMember(ctx: GuardianContext): Promise<void> {
  if (!ctx.chat || !ctx.message) return;

  const message = ctx.message as any;
  const newMembers = message.new_chat_members ?? [];

  for (const member of newMembers) {
    if (member.is_bot) continue;

    const chatId = String(ctx.chat.id);
    const userId = String(member.id);

    // Raid detection
    const joinCount = await trackJoin(chatId);
    const settings = ctx.chatSettings;

    if (settings?.raidMode || (settings && joinCount >= settings.raidThreshold)) {
      await activateRaidMode(ctx, chatId, joinCount);

      // Auto-mute newcomer during raid
      try {
        await ctx.telegram.restrictChatMember(ctx.chat.id, member.id, {
          permissions: { can_send_messages: false },
          until_date: Math.floor(Date.now() / 1000) + 3600,
        });
        log.raid('Auto-muted newcomer during raid', { userId, chatId });
      } catch (_) {}
      continue;
    }

    // Captcha verification
    if (settings?.captchaEnabled) {
      await sendCaptcha(ctx, member.id, member.first_name, chatId);
      continue;
    }

    // Welcome message
    if (settings) {
      const chat = await prisma.chat.findFirst({
        where: { telegramId: BigInt(chatId) },
        include: { settings: true },
      });

      const welcomeMsg = (chat?.settings as any)?.welcomeMessage;
      if (welcomeMsg) {
        await ctx.reply(
          welcomeMsg.replace('{name}', `<a href="tg://user?id=${member.id}">${member.first_name}</a>`),
          { parse_mode: 'HTML' },
        );
      }
    }
  }
}

// ─── Captcha ──────────────────────────────────────────────────────────────────

async function sendCaptcha(
  ctx: GuardianContext,
  userId: number,
  firstName: string,
  chatId: string,
): Promise<void> {
  const { question, answer } = generateMathCaptcha();

  await setPendingCaptcha(chatId, String(userId), answer);

  // Mute until verified
  await ctx.telegram.restrictChatMember(ctx.chat!.id, userId, {
    permissions: { can_send_messages: false },
  });

  const msg = await ctx.reply(
    `👋 Welcome <a href="tg://user?id=${userId}">${firstName}</a>!\n\n` +
    `🔐 <b>Verification required</b>\n` +
    `Please solve: <b>${question}</b>\n\n` +
    `You have 2 minutes. Reply with the answer.`,
    { parse_mode: 'HTML' },
  );

  // Auto-kick if not verified in time
  setTimeout(async () => {
    const pending = await getPendingCaptcha(chatId, String(userId));
    if (pending) {
      await clearCaptcha(chatId, String(userId));
      await ctx.telegram.banChatMember(ctx.chat!.id, userId, {
        until_date: Math.floor(Date.now() / 1000) + 60,
      });
      await ctx.telegram.deleteMessage(ctx.chat!.id, msg.message_id).catch(() => {});
      log.moderation('Captcha timeout — kicked', { userId, chatId });
    }
  }, 120_000);
}

export async function handleCaptchaAnswer(ctx: GuardianContext): Promise<void> {
  if (!ctx.from || !ctx.chat || ctx.chat.type === 'private') return;

  const message = ctx.message as any;
  const text = message?.text?.trim();
  if (!text) return;

  const chatId = String(ctx.chat.id);
  const userId = String(ctx.from.id);

  const expected = await getPendingCaptcha(chatId, userId);
  if (!expected) return; // not pending captcha

  if (text === expected) {
    await clearCaptcha(chatId, userId);

    // Unmute
    await ctx.telegram.restrictChatMember(ctx.chat.id, ctx.from.id, {
      permissions: {
        can_send_messages: true,
        can_send_media_messages: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
      },
    });

    await ctx.reply(
      `✅ <a href="tg://user?id=${ctx.from.id}">${ctx.from.first_name}</a> verified! Welcome to the group.`,
      { parse_mode: 'HTML' },
    );
  } else {
    await ctx.reply(`❌ Wrong answer. Try again!`);
  }
}

// ─── Raid mode activation ─────────────────────────────────────────────────────

async function activateRaidMode(ctx: GuardianContext, chatId: string, joinCount: number): Promise<void> {
  // Enable slow mode
  try {
    await ctx.telegram.setChatSlowModeDelay(Number(chatId), 30);
  } catch (_) {}

  // Log raid event
  const chat = await prisma.chat.findFirst({ where: { telegramId: BigInt(chatId) } });
  if (chat) {
    await prisma.raidEvent.create({
      data: {
        chatId: chat.id,
        joinCount,
        windowSecs: 60,
      },
    });
  }

  log.raid('Raid mode activated', { chatId, joinCount });

  await ctx.reply(
    `🚨 <b>Anti-Raid Mode Active</b>\n` +
    `Detected ${joinCount} joins in 60 seconds.\n` +
    `Slow mode enabled. New members temporarily muted.`,
    { parse_mode: 'HTML' },
  );
}

// ─── Math captcha generator ───────────────────────────────────────────────────

function generateMathCaptcha(): { question: string; answer: string } {
  const a = Math.floor(Math.random() * 20) + 1;
  const b = Math.floor(Math.random() * 20) + 1;
  const ops = ['+', '-', '*'] as const;
  const op = ops[Math.floor(Math.random() * ops.length)];

  let result: number;
  switch (op) {
    case '+': result = a + b; break;
    case '-': result = Math.abs(a - b); break;
    case '*': result = a * b; break;
  }

  const question = op === '-'
    ? `${Math.max(a, b)} - ${Math.min(a, b)}`
    : `${a} ${op} ${b}`;

  return { question, answer: String(result!) };
}
