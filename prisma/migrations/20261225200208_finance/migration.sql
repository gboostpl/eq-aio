-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "sellGrosze" INTEGER;

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'MONTH',
    "discountPct" INTEGER NOT NULL DEFAULT 0,
    "absenceDiscountPct" INTEGER NOT NULL DEFAULT 0,
    "includedServiceIds" TEXT[],
    "startsOn" TEXT NOT NULL,
    "endsOn" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PriceRule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "serviceTypeId" TEXT NOT NULL,
    "clientId" TEXT,
    "priceGrosze" INTEGER NOT NULL,
    "validFrom" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PriceRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charge" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "horseId" TEXT,
    "period" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "dueOn" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "detail" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "method" TEXT NOT NULL,
    "paidOn" TEXT NOT NULL,
    "note" TEXT,
    "requestKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "horseId" TEXT,
    "monthly" BOOLEAN NOT NULL DEFAULT false,
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalExpense" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "paidById" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "horseIds" TEXT[],
    "repeat" TEXT NOT NULL DEFAULT 'NONE',
    "planned" BOOLEAN NOT NULL DEFAULT false,
    "shares" JSONB NOT NULL,
    "memberIds" TEXT[],
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Budget" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'ALL',
    "monthlyGrosze" INTEGER NOT NULL,

    CONSTRAINT "Budget_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShareRule" (
    "id" TEXT NOT NULL,
    "horseId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'ALL',
    "shares" JSONB NOT NULL,

    CONSTRAINT "ShareRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "date" TEXT NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Subscription_organizationId_idx" ON "Subscription"("organizationId");

-- CreateIndex
CREATE INDEX "PriceRule_organizationId_serviceTypeId_idx" ON "PriceRule"("organizationId", "serviceTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "Charge_sourceKey_key" ON "Charge"("sourceKey");

-- CreateIndex
CREATE INDEX "Charge_organizationId_period_idx" ON "Charge"("organizationId", "period");

-- CreateIndex
CREATE INDEX "Charge_clientId_idx" ON "Charge"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_requestKey_key" ON "Payment"("requestKey");

-- CreateIndex
CREATE INDEX "Payment_organizationId_clientId_idx" ON "Payment"("organizationId", "clientId");

-- CreateIndex
CREATE INDEX "Expense_organizationId_date_idx" ON "Expense"("organizationId", "date");

-- CreateIndex
CREATE INDEX "PersonalExpense_memberIds_idx" ON "PersonalExpense"("memberIds");

-- CreateIndex
CREATE UNIQUE INDEX "Budget_userId_category_key" ON "Budget"("userId", "category");

-- CreateIndex
CREATE UNIQUE INDEX "ShareRule_horseId_category_key" ON "ShareRule"("horseId", "category");

-- CreateIndex
CREATE INDEX "Settlement_fromUserId_idx" ON "Settlement"("fromUserId");

-- CreateIndex
CREATE INDEX "Settlement_toUserId_idx" ON "Settlement"("toUserId");

-- Zarządzający dostają uprawnienie finansowe.
UPDATE "Membership" SET "permissions" = "permissions" || ARRAY['finance.manage']::text[] WHERE "role" IN ('OWNER','MANAGER');
