-- CreateTable
CREATE TABLE "SchoolSettings" (
    "organizationId" TEXT NOT NULL,
    "publicBooking" BOOLEAN NOT NULL DEFAULT false,
    "autoApprove" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "SchoolSettings_pkey" PRIMARY KEY ("organizationId")
);

-- CreateTable
CREATE TABLE "LessonType" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "priceGrosze" INTEGER NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 60,
    "level" INTEGER NOT NULL DEFAULT 1,
    "capacity" INTEGER NOT NULL DEFAULT 1,
    "needsHorse" BOOLEAN NOT NULL DEFAULT true,
    "resourceId" TEXT,
    "cancelHours" INTEGER NOT NULL DEFAULT 24,
    "lateUsesEntry" BOOLEAN NOT NULL DEFAULT true,
    "noShowUsesEntry" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LessonType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rider" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "guardianId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "birthYear" INTEGER,
    "level" INTEGER NOT NULL DEFAULT 1,
    "emergencyContact" TEXT,
    "consents" TEXT,
    "goals" TEXT,
    "preferences" TEXT,
    "preferredInstructorId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Rider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RiderGroup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lessonTypeId" TEXT NOT NULL,
    "instructorId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "time" TEXT NOT NULL,
    "riderIds" TEXT[],

    CONSTRAINT "RiderGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SchoolHorse" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "lessonTypeIds" TEXT[],
    "maxLevel" INTEGER NOT NULL DEFAULT 5,
    "maxLessonsDay" INTEGER NOT NULL DEFAULT 3,
    "maxMinutesDay" INTEGER NOT NULL DEFAULT 180,
    "restDays" INTEGER[],
    "preferredInstructorId" TEXT,
    "note" TEXT,

    CONSTRAINT "SchoolHorse_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Lesson" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "lessonTypeId" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "instructorId" TEXT NOT NULL,
    "groupId" TEXT,
    "capacity" INTEGER NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "endsAt" TIMESTAMPTZ(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',

    CONSTRAINT "Lesson_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enrollment" (
    "id" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "horseId" TEXT,
    "horseConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "passId" TEXT,
    "status" TEXT NOT NULL,
    "topic" TEXT,
    "exercises" TEXT,
    "skills" TEXT,
    "remarks" TEXT,
    "nextGoal" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PassType" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "entries" INTEGER NOT NULL,
    "validDays" INTEGER NOT NULL,
    "priceGrosze" INTEGER NOT NULL,
    "lessonTypeIds" TEXT[],
    "transferable" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PassType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pass" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "passTypeId" TEXT NOT NULL,
    "riderId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lessonTypeIds" TEXT[],
    "transferable" BOOLEAN NOT NULL DEFAULT false,
    "priceGrosze" INTEGER NOT NULL,
    "validFrom" TEXT NOT NULL,
    "validTo" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Pass_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PassOp" (
    "id" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "entries" INTEGER NOT NULL,
    "note" TEXT,
    "sourceKey" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PassOp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LessonRequest" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "lessonId" TEXT,
    "name" TEXT NOT NULL,
    "contact" TEXT NOT NULL,
    "riderName" TEXT,
    "message" TEXT,
    "handled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LessonRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "LessonType_organizationId_idx" ON "LessonType"("organizationId");

-- CreateIndex
CREATE INDEX "Rider_organizationId_idx" ON "Rider"("organizationId");

-- CreateIndex
CREATE INDEX "Rider_guardianId_idx" ON "Rider"("guardianId");

-- CreateIndex
CREATE INDEX "RiderGroup_organizationId_idx" ON "RiderGroup"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "SchoolHorse_organizationId_horseId_key" ON "SchoolHorse"("organizationId", "horseId");

-- CreateIndex
CREATE UNIQUE INDEX "Lesson_bookingId_key" ON "Lesson"("bookingId");

-- CreateIndex
CREATE INDEX "Lesson_organizationId_startsAt_idx" ON "Lesson"("organizationId", "startsAt");

-- CreateIndex
CREATE INDEX "Lesson_instructorId_idx" ON "Lesson"("instructorId");

-- CreateIndex
CREATE INDEX "Enrollment_riderId_idx" ON "Enrollment"("riderId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_lessonId_riderId_key" ON "Enrollment"("lessonId", "riderId");

-- CreateIndex
CREATE INDEX "PassType_organizationId_idx" ON "PassType"("organizationId");

-- CreateIndex
CREATE INDEX "Pass_riderId_idx" ON "Pass"("riderId");

-- CreateIndex
CREATE INDEX "Pass_organizationId_idx" ON "Pass"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "PassOp_sourceKey_key" ON "PassOp"("sourceKey");

-- CreateIndex
CREATE INDEX "PassOp_passId_idx" ON "PassOp"("passId");

-- CreateIndex
CREATE INDEX "LessonRequest_organizationId_handled_idx" ON "LessonRequest"("organizationId", "handled");

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "Lesson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PassOp" ADD CONSTRAINT "PassOp_passId_fkey" FOREIGN KEY ("passId") REFERENCES "Pass"("id") ON DELETE CASCADE ON UPDATE CASCADE;

UPDATE "Membership" SET "permissions" = "permissions" || ARRAY['school.manage']::text[] WHERE "role" IN ('OWNER','MANAGER');
