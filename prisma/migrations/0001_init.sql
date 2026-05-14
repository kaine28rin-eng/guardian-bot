-- CreateEnum
CREATE TYPE "ChatType" AS ENUM ('GROUP', 'SUPERGROUP', 'CHANNEL', 'PRIVATE');
CREATE TYPE "Action" AS ENUM ('WARN', 'MUTE', 'TEMP_BAN', 'PERMANENT_BAN', 'DELETE', 'KICK');
CREATE TYPE "EditAction" AS ENUM ('IGNORE', 'WARN', 'MUTE', 'WARN_AND_DELETE', 'DELETE');
CREATE TYPE "LogAction" AS ENUM ('WARN', 'MUTE', 'UNMUTE', 'BAN', 'UNBAN', 'KICK', 'DELETE_MESSAGE', 'WHITELIST_ADD', 'WHITELIST_REMOVE', 'SETTINGS_CHANGE', 'RAID_MODE_ON', 'RAID_MODE_OFF', 'AI_DETECTION', 'EDIT_DETECTED', 'SPAM_DETECTED', 'LINK_DETECTED', 'BANNED_WORD_DETECTED');
CREATE TYPE "Role" AS ENUM ('OWNER', 'SUPER_ADMIN', 'ADMIN', 'MODERATOR', 'TRUSTED', 'MEMBER');

-- CreateTable: User
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "telegramId" BIGINT NOT NULL,
    "username" TEXT,
    "firstName" TEXT,
    "lastName" TEXT,
    "isBot" BOOLEAN NOT NULL DEFAULT false,
    "reputation" INTEGER NOT NULL DEFAULT 0,
    "trustScore" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "vpnScore" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "accountAge" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "User_telegramId_key" ON "User"("telegramId");
CREATE INDEX "User_telegramId_idx" ON "User"("telegramId");

-- CreateTable: Chat
CREATE TABLE "Chat" (
    "id" TEXT NOT NULL,
    "telegramId" BIGINT NOT NULL,
    "title" TEXT,
    "type" "ChatType" NOT NULL DEFAULT 'GROUP',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "logChannelId" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Chat_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Chat_telegramId_key" ON "Chat"("telegramId");
CREATE INDEX "Chat_telegramId_idx" ON "Chat"("telegramId");
