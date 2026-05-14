// src/types/index.ts
// Guardian Bot – shared type definitions

import { Context, NarrowedContext } from 'telegraf';
import { Message, Update, Chat, User } from 'telegraf/types';

// ─── Extended Telegraf Context ────────────────────────────────────────────────

export interface GuardianContext extends Context {
  chatSettings?: ChatSettingsCache;
  isWhitelisted?: boolean;
  memberRole?: GuardianRole;
}

// ─── Roles ────────────────────────────────────────────────────────────────────

export enum GuardianRole {
  OWNER = 'OWNER',
  SUPER_ADMIN = 'SUPER_ADMIN',
  ADMIN = 'ADMIN',
  MODERATOR = 'MODERATOR',
  TRUSTED = 'TRUSTED',
  MEMBER = 'MEMBER',
}

// ─── Moderation ───────────────────────────────────────────────────────────────

export enum ModerationAction {
  WARN = 'WARN',
  MUTE = 'MUTE',
  TEMP_BAN = 'TEMP_BAN',
  PERMANENT_BAN = 'PERMANENT_BAN',
  DELETE = 'DELETE',
  KICK = 'KICK',
  NONE = 'NONE',
}

export interface ModerationResult {
  shouldAct: boolean;
  action: ModerationAction;
  reason: string;
  confidence?: number;          // 0.0–1.0, for AI detections
  ruleTriggered?: string;       // e.g. "banned_word", "scam_link"
}

export interface ScanResult {
  flagged: boolean;
  reasons: string[];
  actions: ModerationAction[];
  aiScore?: number;
}

// ─── AI Moderation ────────────────────────────────────────────────────────────

export enum ThreatLevel {
  NONE = 'NONE',
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL',
}

export interface AIModerationResult {
  flagged: boolean;
  threatLevel: ThreatLevel;
  confidence: number;
  categories: string[];         // e.g. ["scam", "crypto_promo"]
  suggestedAction: ModerationAction;
  explanation: string;
}

// ─── Settings Cache ───────────────────────────────────────────────────────────

export interface ChatSettingsCache {
  chatTelegramId: bigint;
  maxWarnings: number;
  muteDuration: number;
  tempBanDuration: number;
  antiSpam: boolean;
  antiLinks: boolean;
  antiInvites: boolean;
  antiBannedWords: boolean;
  antiFlood: boolean;
  antiEmoji: boolean;
  maxEmoji: number;
  antiObfuscation: boolean;
  antiHiddenLinks: boolean;
  monitorEdits: boolean;
  aiModeration: boolean;
  aiThreshold: number;
  raidMode: boolean;
  raidThreshold: number;
  captchaEnabled: boolean;
  logChannelId?: bigint;
}

// ─── Warning Summary ─────────────────────────────────────────────────────────

export interface WarningSummary {
  userId: bigint;
  chatId: bigint;
  count: number;
  maxWarnings: number;
}

// ─── Flood Tracker ────────────────────────────────────────────────────────────

export interface FloodEntry {
  count: number;
  firstSeen: number;
  lastSeen: number;
}

// ─── Edit Log Entry ───────────────────────────────────────────────────────────

export interface EditEntry {
  originalText: string;
  editedAt: number;
}

// ─── Rate Limit ───────────────────────────────────────────────────────────────

export interface RateLimitResult {
  blocked: boolean;
  remainingPoints?: number;
  msBeforeNext?: number;
}
