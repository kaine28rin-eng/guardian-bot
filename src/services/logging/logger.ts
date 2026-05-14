// src/services/logging/logger.ts
// Structured Winston logger for Guardian bot

import winston from 'winston';
import path from 'path';
import fs from 'fs';
import { ENV } from '../../config';

const LOG_DIR = path.dirname(ENV.LOG_FILE);
if (!fs.existsSync(LOG_DIR)) {
  fs.mkdirSync(LOG_DIR, { recursive: true });
}

const { combine, timestamp, printf, colorize, errors, json } = winston.format;

// Pretty console format
const consoleFormat = printf(({ level, message, timestamp, stack, ...meta }) => {
  const metaStr = Object.keys(meta).length ? `\n  ${JSON.stringify(meta)}` : '';
  const errStr = stack ? `\n${stack}` : '';
  return `${timestamp} [${level}] ${message}${metaStr}${errStr}`;
});

export const logger = winston.createLogger({
  level: ENV.LOG_LEVEL,
  defaultMeta: { service: 'guardian-bot' },
  transports: [
    // Console — colorized, human-readable
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: 'HH:mm:ss' }),
        errors({ stack: true }),
        consoleFormat,
      ),
    }),

    // File — JSON for log ingestion / export
    new winston.transports.File({
      filename: ENV.LOG_FILE,
      format: combine(
        timestamp(),
        errors({ stack: true }),
        json(),
      ),
      maxsize: 10 * 1024 * 1024, // 10 MB per file
      maxFiles: 5,
      tailable: true,
    }),

    // Separate error file
    new winston.transports.File({
      filename: path.join(LOG_DIR, 'error.log'),
      level: 'error',
      format: combine(timestamp(), errors({ stack: true }), json()),
    }),
  ],
});

// Convenience helpers
export const log = {
  info:  (msg: string, meta?: object) => logger.info(msg, meta),
  warn:  (msg: string, meta?: object) => logger.warn(msg, meta),
  error: (msg: string, meta?: object) => logger.error(msg, meta),
  debug: (msg: string, meta?: object) => logger.debug(msg, meta),

  moderation: (action: string, meta: object) =>
    logger.info(`[MOD] ${action}`, { ...meta, category: 'moderation' }),

  ai: (action: string, meta: object) =>
    logger.info(`[AI] ${action}`, { ...meta, category: 'ai' }),

  raid: (action: string, meta: object) =>
    logger.warn(`[RAID] ${action}`, { ...meta, category: 'raid' }),
};
