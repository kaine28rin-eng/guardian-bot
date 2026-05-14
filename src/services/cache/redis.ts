// src/services/cache/redis.ts
// Redis client + typed cache helpers

import { createClient, RedisClientType } from 'redis';
import { ENV, CONSTANTS } from '../../config';
import { log } from '../logging/logger';
import { ChatSettingsCache, FloodEntry } from '../../types';

let redisClient: RedisClientType;

export async function connectRedis(): Promise<void> {
  redisClient = createClient({ url: ENV.REDIS_URL }) as RedisClientType;

  redisClient.on('error', (err) => log.error('Redis error', { err: err.message }));
  redisClient.on('connect', () => log.info('Redis connected'));
  redisClient.on('reconnecting', () => log.warn('Redis reconnecting...'));

  await redisClient.connect();
}

export function getRedis(): RedisClientType {
  if (!redisClient) throw new Error('Redis not initialized. Call connectRedis() first.');
  return redisClient;
}

// ─── Settings cache ───────────────────────────────────────────────────────────

export async function getCachedSettings(chatId: string): Promise<ChatSettingsCache | null> {
  const raw = await getRedis().get(`settings:${chatId}`);
  return raw ? JSON.parse(raw) : null;
}

export async function setCachedSettings(chatId: string, settings: ChatSettingsCache): Promise<void> {
  await getRedis().setEx(
    `settings:${chatId}`,
    CONSTANTS.CACHE_TTL_SETTINGS,
    JSON.stringify(settings),
  );
}

export async function invalidateSettings(chatId: string): Promise<void> {
  await getRedis().del(`settings:${chatId}`);
}

// ─── Whitelist cache ──────────────────────────────────────────────────────────

export async function isUserWhitelisted(chatId: string, userId: string): Promise<boolean> {
  const result = await getRedis().sIsMember(`whitelist:${chatId}`, userId);
  return result;
}

export async function addToWhitelistCache(chatId: string, userId: string): Promise<void> {
  await getRedis().sAdd(`whitelist:${chatId}`, userId);
  await getRedis().expire(`whitelist:${chatId}`, CONSTANTS.CACHE_TTL_WHITELIST);
}

export async function removeFromWhitelistCache(chatId: string, userId: string): Promise<void> {
  await getRedis().sRem(`whitelist:${chatId}`, userId);
}

// ─── Flood detection ──────────────────────────────────────────────────────────

const FLOOD_KEY = (chatId: string, userId: string) => `flood:${chatId}:${userId}`;

export async function trackFlood(chatId: string, userId: string): Promise<FloodEntry> {
  const redis = getRedis();
  const key = FLOOD_KEY(chatId, userId);
  const now = Date.now();

  const raw = await redis.get(key);
  let entry: FloodEntry = raw
    ? JSON.parse(raw)
    : { count: 0, firstSeen: now, lastSeen: now };

  // Reset window if expired
  if (now - entry.firstSeen > CONSTANTS.FLOOD_WINDOW_MS) {
    entry = { count: 1, firstSeen: now, lastSeen: now };
  } else {
    entry.count++;
    entry.lastSeen = now;
  }

  await redis.setEx(key, 10, JSON.stringify(entry));
  return entry;
}

// ─── Duplicate message detection ──────────────────────────────────────────────

export async function checkDuplicate(chatId: string, userId: string, text: string): Promise<boolean> {
  const key = `dup:${chatId}:${userId}:${Buffer.from(text).toString('base64').slice(0, 32)}`;
  const exists = await getRedis().exists(key);
  if (!exists) {
    await getRedis().setEx(key, Math.floor(CONSTANTS.DUPLICATE_TTL_MS / 1000), '1');
  }
  return exists === 1;
}

// ─── Raid join tracker ────────────────────────────────────────────────────────

export async function trackJoin(chatId: string): Promise<number> {
  const key = `raid:${chatId}`;
  const count = await getRedis().incr(key);
  if (count === 1) {
    await getRedis().expire(key, Math.floor(CONSTANTS.RAID_JOIN_WINDOW_MS / 1000));
  }
  return count;
}

// ─── Captcha state ────────────────────────────────────────────────────────────

export async function setPendingCaptcha(chatId: string, userId: string, answer: string): Promise<void> {
  await getRedis().setEx(
    `captcha:${chatId}:${userId}`,
    CONSTANTS.CAPTCHA_TIMEOUT_SECONDS,
    answer,
  );
}

export async function getPendingCaptcha(chatId: string, userId: string): Promise<string | null> {
  return getRedis().get(`captcha:${chatId}:${userId}`);
}

export async function clearCaptcha(chatId: string, userId: string): Promise<void> {
  await getRedis().del(`captcha:${chatId}:${userId}`);
}
