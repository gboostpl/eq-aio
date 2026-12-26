-- CreateTable
CREATE TABLE "Ride" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "horseId" TEXT,
    "pairId" TEXT,
    "planId" TEXT,
    "type" TEXT NOT NULL,
    "goal" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECORDING',
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "endedAt" TIMESTAMPTZ(3),
    "totalSeconds" INTEGER NOT NULL DEFAULT 0,
    "movingSeconds" INTEGER NOT NULL DEFAULT 0,
    "distanceM" INTEGER NOT NULL DEFAULT 0,
    "avgSpeedKmh" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "maxSpeedKmh" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "stops" INTEGER NOT NULL DEFAULT 0,
    "ascentM" INTEGER,
    "sessionId" TEXT,
    "shareWithTrainer" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Ride_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RidePoint" (
    "rideId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "segment" INTEGER NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "altitude" DOUBLE PRECISION,
    "altitudeAccuracy" DOUBLE PRECISION,
    "speed" DOUBLE PRECISION,

    CONSTRAINT "RidePoint_pkey" PRIMARY KEY ("rideId","seq")
);

-- CreateTable
CREATE TABLE "FavouriteRoute" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "distanceM" INTEGER NOT NULL,
    "points" JSONB NOT NULL,

    CONSTRAINT "FavouriteRoute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyContact" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,

    CONSTRAINT "EmergencyContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RidePlan" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "horseId" TEXT,
    "participants" TEXT,
    "startPlace" TEXT NOT NULL,
    "route" TEXT,
    "routeId" TEXT,
    "departAt" TIMESTAMPTZ(3) NOT NULL,
    "returnAt" TIMESTAMPTZ(3) NOT NULL,
    "contactId" TEXT,
    "sharedWith" TEXT[],
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "remindedAt" TIMESTAMPTZ(3),
    "alertedAt" TIMESTAMPTZ(3),
    "alertStatus" TEXT,

    CONSTRAINT "RidePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LiveShare" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "rideId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "recipients" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "LiveShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RideSetting" (
    "userId" TEXT NOT NULL,
    "retentionDays" INTEGER,

    CONSTRAINT "RideSetting_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Ride_sessionId_key" ON "Ride"("sessionId");

-- CreateIndex
CREATE INDEX "Ride_userId_startedAt_idx" ON "Ride"("userId", "startedAt");

-- CreateIndex
CREATE INDEX "FavouriteRoute_userId_idx" ON "FavouriteRoute"("userId");

-- CreateIndex
CREATE INDEX "EmergencyContact_userId_idx" ON "EmergencyContact"("userId");

-- CreateIndex
CREATE INDEX "RidePlan_userId_departAt_idx" ON "RidePlan"("userId", "departAt");

-- CreateIndex
CREATE UNIQUE INDEX "LiveShare_tokenHash_key" ON "LiveShare"("tokenHash");

-- CreateIndex
CREATE INDEX "LiveShare_userId_idx" ON "LiveShare"("userId");

-- AddForeignKey
ALTER TABLE "RidePoint" ADD CONSTRAINT "RidePoint_rideId_fkey" FOREIGN KEY ("rideId") REFERENCES "Ride"("id") ON DELETE CASCADE ON UPDATE CASCADE;
