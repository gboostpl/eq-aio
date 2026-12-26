-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "appointmentId" TEXT,
ADD COLUMN     "sessionId" TEXT;

-- AlterTable
ALTER TABLE "ServiceType" ADD COLUMN     "minutes" INTEGER NOT NULL DEFAULT 60;

-- CreateTable
CREATE TABLE "ProProfile" (
    "userId" TEXT NOT NULL,
    "kinds" TEXT[],
    "headline" TEXT,
    "bio" TEXT,
    "disciplines" TEXT,
    "areas" TEXT,

    CONSTRAINT "ProProfile_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "Pair" (
    "id" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "trainerId" TEXT,
    "discipline" TEXT,
    "level" TEXT,
    "goals" TEXT,
    "plan" TEXT,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Pair_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrainingSession" (
    "id" TEXT NOT NULL,
    "horseId" TEXT,
    "riderId" TEXT NOT NULL,
    "trainerId" TEXT,
    "pairId" TEXT,
    "date" TEXT NOT NULL,
    "time" TEXT,
    "minutes" INTEGER NOT NULL DEFAULT 45,
    "type" TEXT NOT NULL,
    "place" TEXT,
    "plan" TEXT,
    "done" TEXT,
    "intensity" INTEGER,
    "observations" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrainingSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Goal" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "horseId" TEXT,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'SHORT',
    "targetDate" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Goal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Appointment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "horseId" TEXT,
    "serviceTypeId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "startsAt" TIMESTAMPTZ(3),
    "minutes" INTEGER NOT NULL,
    "place" TEXT,
    "note" TEXT,
    "priceGrosze" INTEGER,
    "travelGrosze" INTEGER NOT NULL DEFAULT 0,
    "bookingId" TEXT,
    "hostOrgId" TEXT,
    "shareRead" TEXT[],
    "report" TEXT,
    "recommendations" TEXT,
    "followUpOn" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Appointment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Pair_riderId_idx" ON "Pair"("riderId");

-- CreateIndex
CREATE INDEX "Pair_trainerId_idx" ON "Pair"("trainerId");

-- CreateIndex
CREATE INDEX "Pair_horseId_idx" ON "Pair"("horseId");

-- CreateIndex
CREATE INDEX "TrainingSession_horseId_date_idx" ON "TrainingSession"("horseId", "date");

-- CreateIndex
CREATE INDEX "TrainingSession_riderId_date_idx" ON "TrainingSession"("riderId", "date");

-- CreateIndex
CREATE INDEX "TrainingSession_trainerId_date_idx" ON "TrainingSession"("trainerId", "date");

-- CreateIndex
CREATE INDEX "Goal_userId_idx" ON "Goal"("userId");

-- CreateIndex
CREATE INDEX "Appointment_providerId_startsAt_idx" ON "Appointment"("providerId", "startsAt");

-- CreateIndex
CREATE INDEX "Appointment_clientId_idx" ON "Appointment"("clientId");
