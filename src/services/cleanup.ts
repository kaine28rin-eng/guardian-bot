// src/services/cleanup.ts
// Scheduled background cleanup tasks

import cron from 'node-cron';
import { prisma } from '../db';
import { log } from './logging/logger';

export function startCleanupJobs(): void {
  log.info('Starting background cleanup jobs...');

  // ─── Expire temporary bans ─────────────────────────────────────────────────
  // Runs every 5 minutes
  cron.schedule('*/5 * * * *', async () => {
    try {
      const now = new Date();
      const expired = await prisma.ban.updateMany({
        where: { isActive: true, isPermanent: false, expiresAt: { lt: now } },
        data: { isActive: false },
      });
      if (expired.count > 0) {
        log.info(`Cleanup: expired ${expired.count} temporary ban(s)`);
      }
    } catch (err) {
      log.error('Ban expiry job failed', { err });
    }
  });

  // ─── Expire temporary mutes ────────────────────────────────────────────────
  cron.schedule('*/5 * * * *', async () => {
    try {
      const now = new Date();
      const expired = await prisma.mute.updateMany({
        where: { isActive: true, expiresAt: { lt: now } },
        data: { isActive: false },
      });
      if (expired.count > 0) {
        log.info(`Cleanup: expired ${expired.count} mute(s)`);
      }
    } catch (err) {
      log.error('Mute expiry job failed', { err });
    }
  });

  // ─── Prune old moderation logs (keep 90 days) ─────────────────────────────
  // Runs daily at 3am
  cron.schedule('0 3 * * *', async () => {
    try {
      const cutoff = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
      const deleted = await prisma.moderationLog.deleteMany({
        where: { createdAt: { lt: cutoff } },
      });
      log.info(`Cleanup: pruned ${deleted.count} old log entries`);
    } catch (err) {
      log.error('Log cleanup job failed', { err });
    }
  });

  // ─── Deactivate stale raid events ─────────────────────────────────────────
  cron.schedule('*/15 * * * *', async () => {
    try {
      const cutoff = new Date(Date.now() - 60 * 60 * 1000); // 1 hour
      await prisma.raidEvent.updateMany({
        where: { isActive: true, startedAt: { lt: cutoff } },
        data: { isActive: false, endedAt: new Date() },
      });
    } catch (err) {
      log.error('Raid event cleanup failed', { err });
    }
  });

  log.info('✅ Cleanup jobs registered');
}
