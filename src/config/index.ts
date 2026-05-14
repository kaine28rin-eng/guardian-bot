// src/config/index.ts
// Validated environment configuration

import { config } from 'dotenv';
import { z } from 'zod';

config();

const envSchema = z.object({
  BOT_TOKEN: z.string().min(10, 'BOT_TOKEN is required'),
  BOT_USERNAME: z.string().optional(),

  DATABASE_URL: z.string().url('DATABASE_URL must be a valid URL'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  ANTHROPIC_API_KEY: z.string().optional(),
  AI_CONFIDENCE_THRESHOLD: z.coerce.number().min(0).max(1).default(0.75),

  NSFW_API_URL: z.string().optional(),
  NSFW_API_KEY: z.string().optional(),

  IPQUALITYSCORE_KEY: z.string().optional(),

  LOG_LEVEL: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  LOG_FILE: z.string().default('logs/guardian.log'),

  DASHBOARD_PORT: z.coerce.number().default(3000),
  DASHBOARD_SECRET: z.string().default('change_me'),

  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().default(3001),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  parsed.error.errors.forEach((err) => {
    console.error(`  ${err.path.join('.')}: ${err.message}`);
  });
  process.exit(1);
}

export const ENV = parsed.data;

// Bot-level constants
export const CONSTANTS = {
  FLOOD_WINDOW_MS: 5_000,          // 5 seconds flood window
  FLOOD_MAX_MESSAGES: 5,           // max messages in window
  RAID_JOIN_WINDOW_MS: 60_000,     // 1 minute
  DUPLICATE_TTL_MS: 30_000,        // 30 second duplicate window
  MAX_EMOJI_DEFAULT: 10,
  CAPTCHA_TIMEOUT_SECONDS: 120,
  SLOW_MODE_MAX: 900,              // 15 minutes max slow mode
  MAX_MESSAGE_LENGTH: 4096,
  CACHE_TTL_SETTINGS: 300,         // 5 minutes settings cache
  CACHE_TTL_WHITELIST: 600,        // 10 minutes whitelist cache
} as const;
