import type { PlatformSettings } from '@eq/contracts';
import { db } from '../db';
import { env } from '../env';

const defaults = (): PlatformSettings => ({
  // Wyłączone: dopóki operator nie ma płatności, wszystkie funkcje są dostępne (pilotaż).
  enforcement: false,
  graceDays: 7,
  aiUserMonthlyUsd: env.AI_USER_MONTHLY_USD,
  aiOrgMonthlyUsd: env.AI_ORG_MONTHLY_USD,
  aiPlatformMonthlyUsd: 300,
  aiModelFast: env.AI_MODEL_FAST,
  aiModelStandard: env.AI_MODEL_STANDARD,
});

/** Konfiguracja platformy czytana z bazy przy każdym użyciu – zmiana działa od razu. */
export async function settings(): Promise<PlatformSettings> {
  const rows = await db.platformSetting.findMany();
  return { ...defaults(), ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}
