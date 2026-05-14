// src/services/ai/moderator.ts
// AI-powered moderation using Claude (Anthropic API)
// Detects: toxic content, scams, harassment, NSFW, crypto fraud, impersonation

import { ENV } from '../../config';
import { log } from '../logging/logger';
import {
  AIModerationResult,
  ModerationAction,
  ThreatLevel,
} from '../../types';

// ─── Prompt ────────────────────────────────────────────────────────────────────

const SYSTEM_PROMPT = `You are Guardian, a Telegram moderation AI.
Analyze messages for: spam, scams, harassment, crypto fraud, NSFW, impersonation, fake giveaways, toxic behavior, phishing.

Respond ONLY with valid JSON (no markdown, no explanation):
{
  "flagged": boolean,
  "threatLevel": "NONE" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL",
  "confidence": 0.0-1.0,
  "categories": ["scam", "harassment", "nsfw", "spam", "crypto_fraud", "impersonation", "phishing"],
  "suggestedAction": "NONE" | "WARN" | "MUTE" | "DELETE" | "TEMP_BAN" | "PERMANENT_BAN",
  "explanation": "brief reason"
}`;

// ─── Main AI Moderation Function ──────────────────────────────────────────────

export async function aiModerateMessage(text: string): Promise<AIModerationResult> {
  if (!ENV.ANTHROPIC_API_KEY) {
    return buildSafeDefault();
  }

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': ENV.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001', // Fast + cheap for high-volume moderation
        max_tokens: 256,
        system: SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: `Analyze this message:\n\n${text.slice(0, 1000)}`,
          },
        ],
      }),
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const data = await response.json() as any;
    const rawText = data.content?.[0]?.text ?? '{}';

    const parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim());

    return {
      flagged: parsed.flagged ?? false,
      threatLevel: parsed.threatLevel ?? ThreatLevel.NONE,
      confidence: parsed.confidence ?? 0,
      categories: parsed.categories ?? [],
      suggestedAction: parsed.suggestedAction ?? ModerationAction.NONE,
      explanation: parsed.explanation ?? '',
    };

  } catch (err: any) {
    log.error('AI moderation error', { err: err.message });
    return buildSafeDefault();
  }
}

// ─── Batch moderation (for AI queue) ────────────────────────────────────────

export async function batchModerate(
  messages: Array<{ id: string; text: string }>,
): Promise<Map<string, AIModerationResult>> {
  const results = new Map<string, AIModerationResult>();

  // Process concurrently with limit (avoid API rate limits)
  const CONCURRENCY = 3;
  for (let i = 0; i < messages.length; i += CONCURRENCY) {
    const batch = messages.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((msg) => aiModerateMessage(msg.text)),
    );

    settled.forEach((result, idx) => {
      const msgId = batch[idx].id;
      if (result.status === 'fulfilled') {
        results.set(msgId, result.value);
      } else {
        results.set(msgId, buildSafeDefault());
      }
    });
  }

  return results;
}

// ─── Threat level → action mapping ───────────────────────────────────────────

export function threatLevelToAction(level: ThreatLevel, confidence: number): ModerationAction {
  if (confidence < 0.5) return ModerationAction.NONE;

  switch (level) {
    case ThreatLevel.CRITICAL: return ModerationAction.PERMANENT_BAN;
    case ThreatLevel.HIGH:     return ModerationAction.TEMP_BAN;
    case ThreatLevel.MEDIUM:   return ModerationAction.MUTE;
    case ThreatLevel.LOW:      return ModerationAction.WARN;
    default:                   return ModerationAction.NONE;
  }
}

function buildSafeDefault(): AIModerationResult {
  return {
    flagged: false,
    threatLevel: ThreatLevel.NONE,
    confidence: 0,
    categories: [],
    suggestedAction: ModerationAction.NONE,
    explanation: 'AI unavailable',
  };
}
