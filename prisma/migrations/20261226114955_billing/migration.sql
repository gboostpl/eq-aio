-- CreateTable
CREATE TABLE "ProductModule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "features" TEXT[],
    "audience" TEXT NOT NULL,
    "requires" TEXT[],
    "available" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ProductModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Package" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "audience" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "trialDays" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Package_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PackageVersion" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "modules" TEXT[],
    "limits" JSONB NOT NULL,
    "priceMonthly" INTEGER NOT NULL,
    "priceYearly" INTEGER NOT NULL,
    "priceGross" BOOLEAN NOT NULL,
    "storeSku" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PackageVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "organizationId" TEXT,
    "versionId" TEXT NOT NULL,
    "interval" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "priceGrosze" INTEGER NOT NULL,
    "limits" JSONB,
    "currentPeriodEnd" TIMESTAMPTZ(3),
    "graceUntil" TIMESTAMPTZ(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "externalId" TEXT,
    "customerId" TEXT,
    "promoCode" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaasSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SaasSubscriptionEvent" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amountGrosze" INTEGER,
    "detail" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SaasSubscriptionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoCode" (
    "code" TEXT NOT NULL,
    "percentOff" INTEGER NOT NULL DEFAULT 0,
    "trialDays" INTEGER NOT NULL DEFAULT 0,
    "packageId" TEXT,
    "validUntil" TIMESTAMPTZ(3),
    "maxUses" INTEGER,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "UsageEvent" (
    "id" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL,
    "metric" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "SupportReport" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMPTZ(3),

    CONSTRAINT "SupportReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAudit" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "detail" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAudit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InfraCost" (
    "id" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "amountGrosze" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InfraCost_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Package_code_key" ON "Package"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PackageVersion_packageId_version_key" ON "PackageVersion"("packageId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "SaasSubscription_externalId_key" ON "SaasSubscription"("externalId");

-- CreateIndex
CREATE INDEX "SaasSubscription_userId_idx" ON "SaasSubscription"("userId");

-- CreateIndex
CREATE INDEX "SaasSubscription_organizationId_idx" ON "SaasSubscription"("organizationId");

-- CreateIndex
CREATE INDEX "SaasSubscriptionEvent_subscriptionId_idx" ON "SaasSubscriptionEvent"("subscriptionId");

-- CreateIndex
CREATE INDEX "UsageEvent_scopeKey_metric_createdAt_idx" ON "UsageEvent"("scopeKey", "metric", "createdAt");

-- AddForeignKey
ALTER TABLE "PackageVersion" ADD CONSTRAINT "PackageVersion_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SaasSubscription" ADD CONSTRAINT "SaasSubscription_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "PackageVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Robocza konfiguracja demonstracyjna (ceny z PRD jako hipotezy). Operator zmienia ją w panelu.
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M00','Wspólny rdzeń','Konto, koń, kalendarz, udostępnianie, powiadomienia, eksport',ARRAY['Konto i profil konia','Kalendarz','Udostępnianie i zaproszenia','Eksport danych']::TEXT[],'ALL',ARRAY[]::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M01','Pensjonat','Pobyt, boksy, umowy, klienci',ARRAY['Boksy','Pobyty i umowy','Lista oczekujących']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M02','Opieka i zadania','Harmonogram, karty i wykonania',ARRAY['Zadania','Plany opieki']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M03','Magazyn','Partie, ruchy, zakupy, prognoza',ARRAY['Stany i partie','Zakupy','Prognoza zapasów']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M04','Obiekty i rezerwacje','Zasoby, dostępność, rezerwacje',ARRAY['Hala i zasoby','Rezerwacje']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M05','Szkółka','Zajęcia, obecności, karnety',ARRAY['Grafik zajęć','Jeźdźcy','Karnety']::TEXT[],'ORGANIZATION',ARRAY['M00','M04']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M06','Zespół','Grafiki, zmiany, przekazania',ARRAY['Zmiany','Nieobecności','Czas pracy']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M07','Rozliczenia','Opłaty, zestawienia, płatności, eksport',ARRAY['Cenniki i opłaty','Zestawienia miesięczne']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M08','Infrastruktura','Pastwiska, serwis, odpady',ARRAY['Padokowanie','Serwis i usterki']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M09','Analizy biznesowe','Koszty, obłożenie, rentowność',ARRAY['Analizy finansowe ośrodka']::TEXT[],'ORGANIZATION',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M10','Horse Plus','Rozbudowany dziennik, dokumenty, zdrowie',ARRAY['Historia i dokumenty','Analityka konia']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M11','Budżet konia','Koszty, faktury, współwłasność',ARRAY['Wydatki i limity','Rozrachunki']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M12','Trening','Pary, cele, dziennik, analiza',ARRAY['Dziennik treningowy','Cele']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M13','Trener Pro','Praktyka trenera',ARRAY['Profil zawodowy','Klienci i terminy']::TEXT[],'PROFESSIONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M14','Usługi specjalistów','Wizyty i raporty',ARRAY['Profil specjalisty','Wizyty i raporty']::TEXT[],'PROFESSIONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M15','Sport i transport','Zawody, checklisty, wyjazdy',ARRAY['Zawody','Transport']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M16','Hodowla','Cykle, rodowody, odchów',ARRAY['Rodowód','Zdarzenia hodowlane']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M17','Sprzedaż i dzierżawa','Oferty i dzierżawy',ARRAY['Prywatna oferta','Dzierżawa']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M18','Jazda i GPS','Zapis przejazdów',ARRAY['Zapis trasy','Ulubione trasy']::TEXT[],'PERSONAL',ARRAY['M00']::TEXT[]);
INSERT INTO "ProductModule" ("id","name","description","features","audience","requires") VALUES ('M19','AI','Asystent, skanowanie, głos',ARRAY['Asystent','Skan dokumentów','Wpis głosowy']::TEXT[],'ALL',ARRAY['M00']::TEXT[]);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_free','FREE','Free','Jeden koń, kalendarz, karta i udział w stajni','PERSONAL','FREE',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_free_v1','pkg_free',1,ARRAY['M00']::TEXT[],'{"horses": 1, "organizations": 1, "storageMb": 200, "aiOps": 0, "scans": 0, "transcriptionMinutes": 0, "sms": 0}'::jsonb,0,0,true,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_org_free','ORG_FREE','Bez pakietu','Ośrodek bez wykupionego pakietu','ORGANIZATION','FREE',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_org_free_v1','pkg_org_free',1,ARRAY['M00']::TEXT[],'{"horses": 3, "locations": 1, "students": 5, "storageMb": 500, "aiOps": 0, "scans": 0, "transcriptionMinutes": 0, "sms": 0}'::jsonb,0,0,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_horse_plus','HORSE_PLUS','Horse Plus','Historia, budżet konia, trening i trochę AI','PERSONAL','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_horse_plus_v1','pkg_horse_plus',1,ARRAY['M00','M10','M11','M12','M19']::TEXT[],'{"horses": 2, "organizations": 1, "storageMb": 2000, "aiOps": 60, "scans": 10, "transcriptionMinutes": 15, "sms": 0}'::jsonb,1990,19900,true,'eqaio.horse_plus');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_horse_team','HORSE_TEAM','Horse Team','Kilka koni, sport i współpraca','PERSONAL','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_horse_team_v1','pkg_horse_team',1,ARRAY['M00','M10','M11','M12','M15','M16','M17','M18','M19']::TEXT[],'{"horses": 6, "organizations": 1, "storageMb": 8000, "aiOps": 200, "scans": 40, "transcriptionMinutes": 60, "sms": 0}'::jsonb,4990,49900,true,'eqaio.horse_team');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_operations','OPERATIONS','Stable Operations','Mały pensjonat: pobyt, opieka i zadania','ORGANIZATION','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_operations_v1','pkg_operations',1,ARRAY['M00','M01','M02']::TEXT[],'{"horses": 25, "locations": 1, "storageMb": 5000, "aiOps": 0, "scans": 0, "transcriptionMinutes": 0, "sms": 0}'::jsonb,9900,99000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_boarding_pro','BOARDING_PRO','Boarding Pro','Pensjonat z magazynem, rezerwacjami i rozliczeniami','ORGANIZATION','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_boarding_pro_v1','pkg_boarding_pro',1,ARRAY['M00','M01','M02','M03','M04','M07']::TEXT[],'{"horses": 60, "locations": 2, "storageMb": 20000, "aiOps": 0, "scans": 0, "transcriptionMinutes": 0, "sms": 0}'::jsonb,19900,199000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_riding_school','RIDING_SCHOOL','Riding School','Szkółka: zajęcia, karnety, rozliczenia','ORGANIZATION','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_riding_school_v1','pkg_riding_school',1,ARRAY['M00','M04','M05','M07']::TEXT[],'{"horses": 40, "locations": 2, "students": 150, "storageMb": 10000, "aiOps": 0, "scans": 0, "transcriptionMinutes": 0, "sms": 0}'::jsonb,14900,149000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_full_yard','FULL_YARD','Full Yard','Wszystkie moduły ośrodka i AI','ORGANIZATION','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_full_yard_v1','pkg_full_yard',1,ARRAY['M00','M01','M02','M03','M04','M05','M06','M07','M08','M09','M12','M19']::TEXT[],'{"horses": 150, "locations": 5, "students": 400, "storageMb": 100000, "aiOps": 1500, "scans": 300, "transcriptionMinutes": 300, "sms": 0}'::jsonb,34900,349000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_trainer_pro','TRAINER_PRO','Trainer Pro','Praktyka trenera','PROFESSIONAL','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_trainer_pro_v1','pkg_trainer_pro',1,ARRAY['M00','M12','M13','M19']::TEXT[],'{"horses": 3, "organizations": 1, "storageMb": 5000, "aiOps": 100, "scans": 10, "transcriptionMinutes": 60, "sms": 0}'::jsonb,4900,49000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_specialist_pro','SPECIALIST_PRO','Specialist Pro','Wizyty i raporty specjalisty','PROFESSIONAL','BUNDLE',14);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_specialist_pro_v1','pkg_specialist_pro',1,ARRAY['M00','M14','M19']::TEXT[],'{"horses": 1, "organizations": 1, "storageMb": 5000, "aiOps": 100, "scans": 20, "transcriptionMinutes": 60, "sms": 0}'::jsonb,4900,49000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_budget','ADD_BUDGET','Budżet konia','Dodatkowy moduł','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_budget_v1','pkg_add_budget',1,ARRAY['M11']::TEXT[],'{}'::jsonb,990,9900,true,'eqaio.add_budget');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_training','ADD_TRAINING','Dziennik treningowy','Dodatkowy moduł','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_training_v1','pkg_add_training',1,ARRAY['M12']::TEXT[],'{}'::jsonb,990,9900,true,'eqaio.add_training');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_sport','ADD_SPORT','Sport i transport','Dodatkowy moduł','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_sport_v1','pkg_add_sport',1,ARRAY['M15']::TEXT[],'{}'::jsonb,990,9900,true,'eqaio.add_sport');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_breeding','ADD_BREEDING','Hodowla','Dodatkowy moduł','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_breeding_v1','pkg_add_breeding',1,ARRAY['M16']::TEXT[],'{}'::jsonb,990,9900,true,'eqaio.add_breeding');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_rides','ADD_RIDES','Jazda i GPS','Dodatkowy moduł','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_rides_v1','pkg_add_rides',1,ARRAY['M18']::TEXT[],'{}'::jsonb,790,7900,true,'eqaio.add_rides');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_warehouse','ADD_WAREHOUSE','Magazyn','Dodatkowy moduł','ORGANIZATION','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_warehouse_v1','pkg_add_warehouse',1,ARRAY['M03']::TEXT[],'{}'::jsonb,3900,39000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_team','ADD_TEAM','Zespół','Dodatkowy moduł','ORGANIZATION','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_team_v1','pkg_add_team',1,ARRAY['M06']::TEXT[],'{}'::jsonb,2900,29000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_infra','ADD_INFRA','Infrastruktura','Dodatkowy moduł','ORGANIZATION','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_infra_v1','pkg_add_infra',1,ARRAY['M08']::TEXT[],'{}'::jsonb,2900,29000,false,NULL);
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_ai','ADD_AI','Dodatkowe AI (osoba)','Więcej operacji, skanów i minut','PERSONAL','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_ai_v1','pkg_add_ai',1,ARRAY['M19']::TEXT[],'{"aiOps": 100, "scans": 20, "transcriptionMinutes": 30, "sms": 0}'::jsonb,1490,14900,true,'eqaio.add_ai');
INSERT INTO "Package" ("id","code","name","description","audience","kind","trialDays") VALUES ('pkg_add_ai_org','ADD_AI_ORG','Dodatkowe AI (ośrodek)','Więcej operacji, skanów i minut','ORGANIZATION','ADDON',0);
INSERT INTO "PackageVersion" ("id","packageId","version","modules","limits","priceMonthly","priceYearly","priceGross","storeSku") VALUES ('pkg_add_ai_org_v1','pkg_add_ai_org',1,ARRAY['M19']::TEXT[],'{"aiOps": 500, "scans": 100, "transcriptionMinutes": 120, "sms": 0}'::jsonb,4900,49000,false,NULL);
