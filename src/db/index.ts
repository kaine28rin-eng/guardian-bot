// src/db/index.ts
// Prisma singleton — prevents connection pool exhaustion

import { PrismaClient } from '@prisma/client';
import { log } from '../services/logging/logger';

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  global.__prisma ??
  new PrismaClient({
    log: [
      { emit: 'event', level: 'query' },
      { emit: 'event', level: 'error' },
      { emit: 'event', level: 'warn' },
    ],
  });

if (process.env.NODE_ENV !== 'production') {
  global.__prisma = prisma;
}

// Forward Prisma events to Winston
(prisma as any).$on('error', (e: any) => log.error('Prisma error', { e }));
(prisma as any).$on('warn',  (e: any) => log.warn('Prisma warn', { e }));

export async function connectDB(): Promise<void> {
  await prisma.$connect();
  log.info('PostgreSQL connected via Prisma');
}

export async function disconnectDB(): Promise<void> {
  await prisma.$disconnect();
  log.info('PostgreSQL disconnected');
}

// ─── Helper: upsert user ─────────────────────────────────────────────────────

export async function upsertUser(telegramUser: {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  is_bot?: boolean;
}) {
  return prisma.user.upsert({
    where: { telegramId: BigInt(telegramUser.id) },
    update: {
      username: telegramUser.username,
      firstName: telegramUser.first_name,
      lastName: telegramUser.last_name,
    },
    create: {
      telegramId: BigInt(telegramUser.id),
      username: telegramUser.username,
      firstName: telegramUser.first_name,
      lastName: telegramUser.last_name,
      isBot: telegramUser.is_bot ?? false,
    },
  });
}

// ─── Helper: upsert chat ─────────────────────────────────────────────────────

export async function upsertChat(telegramChat: {
  id: number;
  title?: string;
  type: string;
}) {
  const typeMap: Record<string, any> = {
    group: 'GROUP',
    supergroup: 'SUPERGROUP',
    channel: 'CHANNEL',
    private: 'PRIVATE',
  };

  const chat = await prisma.chat.upsert({
    where: { telegramId: BigInt(telegramChat.id) },
    update: { title: telegramChat.title },
    create: {
      telegramId: BigInt(telegramChat.id),
      title: telegramChat.title,
      type: typeMap[telegramChat.type] ?? 'GROUP',
    },
  });

  // Create default settings if not exist
  const exists = await prisma.chatSettings.findUnique({ where: { chatId: chat.id } });
  if (!exists) {
    await prisma.chatSettings.create({ data: { chatId: chat.id } });
  }

  return chat;
}

// ─── Helper: get settings with cache fallback ─────────────────────────────────

export async function getChatSettings(chatDbId: string) {
  return prisma.chatSettings.findUnique({ where: { chatId: chatDbId } });
}

// ─── Helper: get warning count ───────────────────────────────────────────────

export async function getWarningCount(userId: string, chatId: string): Promise<number> {
  const warn = await prisma.warning.findFirst({
    where: { userId, chatId },
    orderBy: { createdAt: 'desc' },
  });
  return warn?.count ?? 0;
}

// ─── Helper: get banned words ────────────────────────────────────────────────

export async function getBannedWords(chatId: string): Promise<string[]> {
  const words = await prisma.bannedWord.findMany({ where: { chatId } });
  return words.map((w) => w.word);
}
