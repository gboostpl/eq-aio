# Instrukcje dla agentów

Obowiązuje [CLAUDE.md](CLAUDE.md). Uruchomienie i komendy: [README.md](README.md).

- Wspólne DTO i walidacja w `packages/contracts`; teksty UI w `packages/i18n` (bez literałów w ekranach); kolory i odstępy w `packages/ui`.
- Każdy endpoint sprawdza sesję i uprawnienia po stronie serwera.
- Różnice platform przez pliki `*.native.ts`.
- Przed commitem: `pnpm typecheck`, `pnpm build`, smoke etapu.
