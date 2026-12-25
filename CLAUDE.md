# EQ-AIO — instrukcja projektu

- Źródło wymagań: `docs/product/PRD.pdf` i jego tekstowa kopia `docs/product/PRD.txt`.
- Roadmapa, architektura i komplet promptów: `docs/IMPLEMENTATION_PLAN.md`.
- Aktualny etap i licznik: `docs/PROGRESS.md`.
- Realizuj etap wskazany przez użytkownika zgodnie z planem. Jeśli E01 nie został ukończony, rozpocznij od P01.
- Priorytet: działające oprogramowanie, minimalne niezbędne kontrole, native Android/iOS oraz web. Nie omijaj kontroli uprawnień, integralności danych ani wymaganych bramek publikacji.
- Nie rozpoczynaj samodzielnie kolejnego etapu. Nie publikuj sekretów i nie wdrażaj na produkcję bez zgody.

## Kod

- pnpm monorepo: `apps/app` (Expo Router), `apps/api` (Fastify + Better Auth), `packages/*`, `prisma/`.
- Start: `pnpm bootstrap`, potem `pnpm dev`. Kontrole: `pnpm typecheck`, `pnpm build`, `pnpm smoke`.
- Konwencje: [AGENTS.md](AGENTS.md).
