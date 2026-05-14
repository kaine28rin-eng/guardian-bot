# 🛡️ Guardian Bot — Production Deployment Guide

## Prerequisites

- Node.js 18+
- PostgreSQL 14+
- Redis 7+
- A Telegram Bot Token (from @BotFather)
- (Optional) Anthropic API key for AI moderation

---

## 1. BotFather Setup

```
1. Open @BotFather on Telegram
2. /newbot → set name: Guardian Mod Bot → username: GuardianModBot
3. Copy the token → paste into .env as BOT_TOKEN
4. /setcommands → paste the command list below:
   start - Start the bot
   help - List all commands
   settings - View chat settings
   warn - Warn a user (reply)
   warnings - Check warning count (reply)
   resetwarns - Reset warnings (reply)
   mute - Mute a user (reply)
   unmute - Unmute a user (reply)
   ban - Ban a user (reply)
   unban - Unban a user (reply)
   kick - Kick a user (reply)
   whitelist - Add to whitelist (reply)
   unwhitelist - Remove from whitelist (reply)
   whitelisted - List whitelisted users
   addword - Add banned word
   removeword - Remove banned word
   listwords - List banned words
   setlink - Set auto-reply link
   getlink - View current link
   togglelinks - Toggle auto-link
   slowmode - Set slow mode
   raidmode - Toggle raid mode
   logs - View moderation logs
```

---

## 2. Environment Setup

```bash
cp .env.example .env
nano .env
# Fill in: BOT_TOKEN, DATABASE_URL, REDIS_URL, ANTHROPIC_API_KEY
```

---

## 3. Option A — Docker (Recommended)

```bash
# Clone the repo
git clone https://github.com/yourname/guardian-bot.git
cd guardian-bot

# Set environment
cp .env.example .env
nano .env   # add BOT_TOKEN at minimum

# Build and start
docker compose up -d --build

# Check logs
docker compose logs -f guardian

# Run migrations (first time only — auto-runs on startup)
docker compose exec guardian npx prisma migrate deploy
```

---

## 4. Option B — VPS (Manual)

```bash
# Install Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

# Install PM2
npm install -g pm2

# Install PostgreSQL
sudo apt install -y postgresql postgresql-contrib
sudo -u postgres createuser guardian --pwprompt
sudo -u postgres createdb guardian_db --owner guardian

# Install Redis
sudo apt install -y redis-server
sudo systemctl enable redis-server

# Setup project
git clone https://github.com/yourname/guardian-bot.git
cd guardian-bot
npm install
cp .env.example .env
nano .env

# Run migrations
npx prisma migrate deploy

# Build
npm run build

# Start with PM2
pm2 start ecosystem.config.js
pm2 save
pm2 startup   # follow the printed command to enable autostart
```

---

## 5. Option C — Railway

```bash
# 1. Push to GitHub
# 2. Create new Railway project → Deploy from GitHub
# 3. Add services: PostgreSQL + Redis (Railway provides both)
# 4. Add environment variables in Railway dashboard:
#    BOT_TOKEN, ANTHROPIC_API_KEY
#    (DATABASE_URL and REDIS_URL auto-injected by Railway)
# 5. Railway auto-detects Node.js and runs: npm run build && npm start
```

---

## 6. Add Bot to Group

1. Open your Telegram group
2. Group Settings → Administrators → Add Administrator → search your bot
3. Grant permissions:
   - ✅ Delete messages
   - ✅ Ban users
   - ✅ Restrict members
   - ✅ Post messages (for channels)
4. Send `/start` in the group — Guardian will initialize settings

---

## 7. First Configuration

```
# In your group/channel:

# Set auto-reply link
/setlink https://your-link.com

# Add banned words
/addword badword1
/addword badword2

# Whitelist trusted admins
(reply to their message) /whitelist

# Enable AI moderation (needs ANTHROPIC_API_KEY)
→ Enabled automatically when key is set in .env

# Enable CAPTCHA for new members
→ Configure in settings (coming: /setsettings captcha on)
```

---

## 8. Security Checklist

- [ ] BOT_TOKEN is secret — never commit to git
- [ ] DATABASE_URL uses a strong password
- [ ] Redis has a password set
- [ ] Bot runs as non-root user (Docker handles this)
- [ ] Firewall: only expose ports 80/443 publicly
- [ ] Enable PostgreSQL SSL in production
- [ ] Rotate ANTHROPIC_API_KEY periodically
- [ ] Monitor logs: `pm2 logs guardian-bot` or `docker compose logs -f`

---

## 9. Monitoring

```bash
# PM2
pm2 status
pm2 logs guardian-bot --lines 100
pm2 monit

# Docker
docker compose ps
docker compose logs -f guardian
docker stats guardian_bot
```

---

## 10. Updating

```bash
# Docker
git pull
docker compose up -d --build

# PM2
git pull
npm install
npm run build
pm2 reload guardian-bot
```

---

## Architecture Overview

```
src/
├── index.ts                    # Entry point
├── config/                     # Env + constants
├── types/                      # TypeScript types
├── db/                         # Prisma client + helpers
├── services/
│   ├── logging/logger.ts       # Winston logger
│   ├── cache/redis.ts          # Redis helpers
│   ├── moderation/engine.ts    # 🔥 Core moderation engine
│   ├── ai/moderator.ts         # 🤖 Claude AI detection
│   └── cleanup.ts              # Cron jobs
├── bot/
│   ├── middleware/             # Auth, settings, whitelist
│   ├── handlers/               # Message, edit, member events
│   └── commands/               # Admin + public commands
└── utils/text.ts               # String utilities
```

---

## Feature Reference

| Feature | Status |
|---------|--------|
| Spam detection | ✅ |
| Scam link detection | ✅ |
| Phishing detection | ✅ |
| Obfuscated word detection | ✅ |
| Crypto scam patterns | ✅ |
| Flood detection | ✅ |
| Duplicate detection | ✅ |
| Hidden link detection | ✅ |
| Emoji spam | ✅ |
| Edit monitoring | ✅ |
| Auto-escalation (Warn→Mute→Ban) | ✅ |
| Whitelist system | ✅ |
| Banned words | ✅ |
| Auto-link reply ("-") | ✅ |
| Anti-raid mode | ✅ |
| Math CAPTCHA | ✅ |
| AI moderation (Claude) | ✅ |
| Slow mode | ✅ |
| Moderation logs | ✅ |
| Redis caching | ✅ |
| Scheduled cleanup | ✅ |
| Docker support | ✅ |
| PM2 support | ✅ |
| Railway deployment | ✅ |
