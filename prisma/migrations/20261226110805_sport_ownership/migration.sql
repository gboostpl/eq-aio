-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "refKey" TEXT,
ADD COLUMN     "sealed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "HealthRecord" ADD COLUMN     "sealed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "HorseEvent" ADD COLUMN     "sealed" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "HorseRelationship" ADD COLUMN     "read" TEXT[],
ADD COLUMN     "write" TEXT[];

-- AlterTable
ALTER TABLE "PersonalExpense" ADD COLUMN     "endsOn" TEXT,
ADD COLUMN     "refKey" TEXT;

-- AlterTable
ALTER TABLE "TrainingSession" ADD COLUMN     "sealed" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Competition" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "organizationId" TEXT,
    "name" TEXT NOT NULL,
    "place" TEXT,
    "discipline" TEXT NOT NULL,
    "startDate" TEXT NOT NULL,
    "endDate" TEXT NOT NULL,
    "entryDeadline" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Competition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompetitionEntry" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "trainerId" TEXT,
    "responsibleId" TEXT,
    "className" TEXT NOT NULL,
    "startsAt" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "place" INTEGER,
    "score" DOUBLE PRECISION,
    "result" TEXT,
    "notes" TEXT,
    "trainerNotes" TEXT,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "CompetitionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistTemplate" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "items" TEXT[],

    CONSTRAINT "ChecklistTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChecklistItem" (
    "id" TEXT NOT NULL,
    "refKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "due" TEXT,
    "assigneeId" TEXT,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "ChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Trip" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "organizationId" TEXT,
    "competitionId" TEXT,
    "purpose" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "stops" TEXT,
    "departAt" TIMESTAMPTZ(3) NOT NULL,
    "returnAt" TIMESTAMPTZ(3) NOT NULL,
    "carrier" TEXT,
    "driver" TEXT,
    "vehicleId" TEXT,
    "vehicle" TEXT,
    "emergency" TEXT,
    "horseIds" TEXT[],
    "bookingId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',

    CONSTRAINT "Trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PedigreeNode" (
    "horseId" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "parentHorseId" TEXT,
    "name" TEXT NOT NULL,

    CONSTRAINT "PedigreeNode_pkey" PRIMARY KEY ("horseId","path")
);

-- CreateTable
CREATE TABLE "BreedingRecord" (
    "id" TEXT NOT NULL,
    "mareId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "sireId" TEXT,
    "sireName" TEXT,
    "foalId" TEXT,
    "specialist" TEXT,
    "notes" TEXT,
    "remindOn" TEXT,
    "remindedAt" TIMESTAMPTZ(3),
    "createdById" TEXT NOT NULL,
    "sealed" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BreedingRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleListing" (
    "id" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "sellerId" TEXT NOT NULL,
    "description" TEXT,
    "priceGrosze" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaleListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleLead" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contact" TEXT,
    "stage" TEXT NOT NULL DEFAULT 'INTERESTED',
    "meetingAt" TEXT,
    "history" TEXT[],

    CONSTRAINT "SaleLead_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaleLink" (
    "id" TEXT NOT NULL,
    "listingId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "fields" TEXT[],
    "documentIds" TEXT[],
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SaleLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnershipTransfer" (
    "id" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toEmail" TEXT NOT NULL,
    "toUserId" TEXT,
    "categories" TEXT[],
    "documentIds" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "OwnershipTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lease" (
    "id" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "lesseeEmail" TEXT NOT NULL,
    "lesseeId" TEXT,
    "kind" TEXT NOT NULL,
    "startsOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "days" INTEGER[],
    "duties" TEXT,
    "expenseRules" TEXT,
    "feeGrosze" INTEGER NOT NULL DEFAULT 0,
    "read" TEXT[],
    "write" TEXT[],
    "canBook" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Lease_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CompetitionEntry_horseId_idx" ON "CompetitionEntry"("horseId");

-- CreateIndex
CREATE INDEX "CompetitionEntry_riderId_idx" ON "CompetitionEntry"("riderId");

-- CreateIndex
CREATE INDEX "ChecklistTemplate_userId_idx" ON "ChecklistTemplate"("userId");

-- CreateIndex
CREATE INDEX "ChecklistItem_refKey_idx" ON "ChecklistItem"("refKey");

-- CreateIndex
CREATE INDEX "Trip_createdById_idx" ON "Trip"("createdById");

-- CreateIndex
CREATE INDEX "PedigreeNode_parentHorseId_idx" ON "PedigreeNode"("parentHorseId");

-- CreateIndex
CREATE INDEX "BreedingRecord_mareId_date_idx" ON "BreedingRecord"("mareId", "date");

-- CreateIndex
CREATE INDEX "SaleListing_sellerId_idx" ON "SaleListing"("sellerId");

-- CreateIndex
CREATE INDEX "SaleLead_listingId_idx" ON "SaleLead"("listingId");

-- CreateIndex
CREATE UNIQUE INDEX "SaleLink_tokenHash_key" ON "SaleLink"("tokenHash");

-- CreateIndex
CREATE INDEX "OwnershipTransfer_horseId_idx" ON "OwnershipTransfer"("horseId");

-- CreateIndex
CREATE INDEX "OwnershipTransfer_toEmail_idx" ON "OwnershipTransfer"("toEmail");

-- CreateIndex
CREATE INDEX "Lease_horseId_idx" ON "Lease"("horseId");

-- CreateIndex
CREATE INDEX "Lease_lesseeId_idx" ON "Lease"("lesseeId");

-- AddForeignKey
ALTER TABLE "CompetitionEntry" ADD CONSTRAINT "CompetitionEntry_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "Competition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLead" ADD CONSTRAINT "SaleLead_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "SaleListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaleLink" ADD CONSTRAINT "SaleLink_listingId_fkey" FOREIGN KEY ("listingId") REFERENCES "SaleListing"("id") ON DELETE CASCADE ON UPDATE CASCADE;
