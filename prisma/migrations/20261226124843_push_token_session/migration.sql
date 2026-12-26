/*
  Warnings:

  - Added the required column `sessionId` to the `PushToken` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "PushToken" ADD COLUMN     "sessionId" TEXT NOT NULL;
