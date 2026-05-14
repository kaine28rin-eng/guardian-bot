// src/index.ts
// Guardian Bot — Entry Point

import { Telegraf } from 'telegraf';
import { ENV } from './config';
import { log } from './services/logging/logger';
import { connectDB, disconnectDB } from './db';
import { connectRedis } from './services/cache/redis';
import { GuardianContext } from './types';
import {
  bootstrapMiddleware,
  settingsMiddleware,
  whitelistMiddleware,
  errorBoundary,
  rateLimitMiddleware,
} from './bot/middleware';
import { registerPublicCommands } from './bot/commands/public.commands';
import { registerAdminCommands } from './bot/commands/admin.commands';
import { handleMessage, handleEditedMessage } from './bot/handlers/message.handler';
import { handleNewMember, handleCaptchaAnswer } from './bot/handlers/member.handler';
import { startCleanupJobs } from './services/cleanup';

async function main() {
  log.info('🛡️  Guardian Bot starting up...');

  // ─── Connect infrastructure ──────────────────────────────────────────────
  await connectDB();
  await connectRedis();

  // ─── Create bot ──────────────────────────────────────────────────────────
  const bot = new Telegraf<GuardianContext>(ENV.BOT_TOKEN);

  // ─── Global middleware (order matters) ───────────────────────────────────
  bot.use(errorBoundary);          // anti-crash first
  bot.use(rateLimitMiddleware);    // rate limit commands
  bot.use(bootstrapMiddleware);    // upsert user & chat
  bot.use(settingsMiddleware);     // load chat settings
  bot.use(whitelistMiddleware);    // check whitelist

  // ─── Register commands ────────────────────────────────────────────────────
  registerPublicCommands(bot);
  registerAdminCommands(bot);

  // ─── Message scanning ────────────────────────────────────────────────────
  bot.on('message', handleMessage);
  bot.on('edited_message', handleEditedMessage);

  // ─── New member events ────────────────────────────────────────────────────
  bot.on('new_chat_members', handleNewMember);

  // ─── Captcha answers (text from muted members) ───────────────────────────
  bot.on('message', handleCaptchaAnswer);

  // ─── Background jobs ──────────────────────────────────────────────────────
  startCleanupJobs();

  // ─── Launch ───────────────────────────────────────────────────────────────
  await bot.launch({
    allowedUpdates: [
      'message',
      'edited_message',
      'callback_query',
      'chat_member',
      'new_chat_members',
    ],
  });

  log.info(`✅ Guardian Bot launched as @${bot.botInfo?.username}`);

  // ─── Graceful shutdown ────────────────────────────────────────────────────
  const shutdown = async (signal: string) => {
    log.info(`Received ${signal}, shutting down gracefully...`);
    bot.stop(signal);
    await disconnectDB();
    process.exit(0);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  // Unhandled rejection safety net
  process.on('unhandledRejection', (reason) => {
    log.error('Unhandled rejection', { reason: String(reason) });
  });

  process.on('uncaughtException', (err) => {
    log.error('Uncaught exception', { err: err.message, stack: err.stack });
    // Don't exit — let the bot keep running
  });
}

main().catch((err) => {
  log.error('Fatal startup error', { err: err.message });
  process.exit(1);
});
