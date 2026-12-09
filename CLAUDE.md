# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

**Palpitão (PT) / FanPicks (EN)** — a **multi-group football prediction pool**. Each group is an
isolated tenant (its own admins, participants, seasons, rounds, matches, predictions, standings);
data never crosses groups. Monorepo: `.NET 10` backend (`backend/`) + `Angular 21` frontend
(`frontend/`). Mobile-first, PT/EN at runtime.

The domain rulebook (scoring tables, multipliers, absences, Flávio Rule) lives in
[docs/domain-rules.md](docs/domain-rules.md), feature behaviour (accounts and groups, OCR import,
fixtures/results providers, public link) in [docs/features/](docs/features/), the system design in
[docs/architecture.md](docs/architecture.md) and the decisions behind it in [docs/adr/](docs/adr/) —
consult them before changing business logic, and update them with it.
[docs/internal/development-checkpoint.md](docs/internal/development-checkpoint.md) tracks the current
working state, build/test status, and the roadmap.

## Environment note

The dev environment is **Windows / PowerShell** (a Bash tool is also available). Do not assume a
POSIX shell — PowerShell here-strings (`@'...'@`) are not bash heredocs, and vice-versa.

## Commands

Backend (`backend/`):
```bash
dotnet build Palpitao.slnx
dotnet test  tests/Palpitao.UnitTests/Palpitao.UnitTests.csproj
dotnet test  --filter "FullyQualifiedName~ScoringServiceTests"   # one test class/method
dotnet run   --project src/Palpitao.Api                          # https://localhost:7099
dotnet ef database update    --project src/Palpitao.Infrastructure --startup-project src/Palpitao.Api
dotnet ef migrations add <Name> --project src/Palpitao.Infrastructure --startup-project src/Palpitao.Api
```

Frontend (`frontend/`):
```bash
npm start                  # ng serve → http://localhost:4200
npm run build              # ng build (prod) — respects bundle budgets
npm run lint               # ng lint (must be 0 errors)
npm test -- --watch=false  # Vitest, run once
npm run e2e                # Playwright (starts ng serve, mocks the API)
npm run format:check       # Prettier (CI enforces this — run npm run format before committing)
```

Database: `docker compose up -d` (Postgres 16). Dev admin (Development only, seeded at startup into an
empty database): see [docs/development.md](docs/development.md#the-development-admin).

**i18n parity is mandatory** — `en-US.json` and `pt-BR.json` must have identical key sets. Every new
string goes in both. Verify:
```bash
node -e "const f=o=>Object.entries(o).flatMap(([k,v])=>v&&typeof v==='object'?f(v).map(s=>k+'.'+s):[k]);const en=require('./frontend/public/i18n/en-US.json'),pt=require('./frontend/public/i18n/pt-BR.json');const a=new Set(f(en)),b=new Set(f(pt));console.log('onlyEn',[...a].filter(k=>!b.has(k)),'onlyPt',[...b].filter(k=>!a.has(k)));"
```

## Backend architecture

Four projects, dependencies pointing inwards: `Palpitao.Api` (controllers, filters, middleware,
composition root in `Program.cs` + `Extensions/`) → `Palpitao.Infrastructure` (EF Core +
migrations under `Persistence/`, providers under `ExternalData/`, JWT/BCrypt, Tesseract, jobs) →
`Palpitao.Application` (use cases, DTOs and validators, one folder per area:
`Scoring`, `Rounds`, `Predictions`, `Absences`, `Flavio`, `Standings`, `Groups`,
`Fixtures`, `Results`, `Ocr`, `Auth`, …; ports in `Abstractions/`) → `Palpitao.Domain` (entities,
enums, pure rules). The Application reaches the database only through `IAppDbContext` (DbSets +
SaveChanges; transactions via `ITransactionRunner`); `Palpitao.ArchitectureTests` enforces the
layering, and the build treats warnings as errors (unused usings included). Tests are
xUnit + **SQLite in-memory**.

Four patterns to understand before touching backend logic:

1. **Multi-tenant isolation chokepoint.** `GroupId` lives only on tenant *roots* (`Season`, `Round`,
   `Standing`, `RoundParticipantResult`, `SeasonScoringConfig`, `OcrParticipantAlias`, `AuditLog`,
   `GroupUser`); per-round entities
   (`Prediction`, `RoundMatch`, `Absence`, `Ocr*`…) derive their group from the parent. The frontend
   sends an `X-Group-Id` header on every authenticated call (`group.interceptor`); the backend
   **always revalidates** it in `CurrentGroupService` (the primary access chokepoint — requires an
   `Approved` + active `GroupUser`), guarded by `[RequireGroupAdmin]`/`[RequireGroupParticipant]`.
   Never trust the client's group claim. `Team` is the one **global** (non-tenant) catalogue.
   *Defence in depth:* the roots that implement `IGroupOwned` (all but `GroupUser` and `AuditLog`, whose
   lookups span groups) get an EF Core **global query filter** (driven by the DB-free
   `IRequestGroupContext` / `RequestGroupContext`) that scopes reads to the request group, and
   `SaveChanges` **stamps** the group on inserts with an
   unset `GroupId`. Both are **inert when there is no HTTP context** (background refresh, EF seeding,
   design-time, unit tests) — so a test or background job sees all groups; don't rely on the filter there.

2. **Two access gates, don't conflate them.** `User.IsActive` + `UserStatus.Approved` = the global
   account *login* gate. `GroupUser.IsActive` + `GroupUser.Status = Approved` = the per-group *access*
   gate (deactivation/elimination here are per-group → 403 `group.membershipInactive`). Scoring,
   roster and standings read the **per-group** flags, not the global role.

3. **The public link is the one anonymous read path — and it inverts both rules above.**
   `/api/public/seasons/{key}/…` (`PublicStandingsController`) has no session and no `X-Group-Id`:
   the season's public key *is* the credential. Three traps live here. `[RequireGroupAdmin]` and
   `[RequireGroupParticipant]` are **action filters, not authorization filters**, so
   `[AllowAnonymous]` on a method of an existing controller would switch off `[Authorize]` and still
   get a 403 from the filter — hence a **separate controller**. With no request group the EF global
   filter matches **every** group rather than none, so `PublicStandingsService` derives the tenant
   from the resolved season and scopes every query explicitly with `IgnoreQueryFilters()` — never
   rely on the filter here. And `[IgnoreRequestGroup]` makes `RequestGroupContext` report no group
   even when a signed-in browser sends a stray `X-Group-Id`, which would otherwise hide the season
   and 404 a valid link. On the frontend the matching opt-out is the `SKIP_TENANT_HEADERS`
   `HttpContextToken`, which stops both the auth and group interceptors.

4. **Tournament type is a strategy keyed on `Season.TournamentType`** (`PalpitaoEngland` /
   `FifaWorldCup`), fixed after creation. It drives the allowed competitions/phases, the multiplier
   table, and which Flávio Rule variant applies. When adding tournament behaviour, branch on this —
   see `Palpitao.Domain/Tournaments` and `Palpitao.Domain/Scoring`.

**Scoring is idempotent**: re-scoring a round clears its `PredictionScores`/`RoundParticipantResults`
and recomputes; `recalculate` on a season resets eliminations and re-scores finished rounds in order.
Round lifecycle is `Draft → Published → Locked → Scored` (+ `Cancelled`); a Scored round can be
reopened to Locked without wiping scores, a Cancelled one restored to the status it was cancelled
from, and a Draft/Cancelled one deleted (`RoundWeekService.DeleteAsync`: purges children
explicitly — two of the FKs to the round/its matches are RESTRICT — and closes the numbering gap).

External integrations are isolated behind interfaces with no domain/DB access — `IFixtureProvider`
(OneFootball default; selectable via `Fixtures:Provider`) and `IResultsProvider`. Swapping a provider
is one config line; tests stub the `HttpMessageHandler` so nothing touches the network. Both provider
HTTP clients wrap a transient-retry `DelegatingHandler` (`ExternalData/Http/TransientHttpRetryHandler`).

Resilience / abuse-protection invariants (keep these intact when touching the relevant paths):
unauthenticated auth endpoints are **per-IP rate limited** (`Program.cs`, tunable via
`RateLimiting:Auth`; configure the real client IP behind a proxy); **scoring runs in a DB
transaction**; the **background results refresh is single-runner across instances** via a Postgres
advisory lock (`BackgroundJobs/SingleRunnerJob`). Passwords go through the shared
`Palpitao.Domain/Common/PasswordPolicy`. Errors are RFC 7807 problem details with the localized
`detail`, a `message` copy (the SPA reads it — keep it) and a `traceId`; domain exceptions are mapped in
`ExceptionHandlingMiddleware`, deliberately not an `IExceptionHandler` (Sentry would capture every 4xx).

Dates/times are stored in **UTC**, displayed in pt-BR locale. Backend messages are localized via the
`Accept-Language` header (`LocalizationService` / `DomainMessages`).

## Frontend architecture

Angular 21 **standalone components + signals + OnPush** throughout. Layout: `core/` (auth,
interceptors, theme, i18n; `models/` — one `<area>.models.ts` per backend area behind the
`@core/models` barrel; `services/` — `services/admin/` has one service per backend admin controller),
`shared/` (reusable components, validators, pipes, utils), `layout/` (responsive Shell: desktop
topbar + mobile bottom nav), `features/` (auth, dashboard, rounds, standings, public, admin — admin in
sub-features with its own `admin.routes.ts`). Import through the aliases `@core/*`, `@shared/*`,
`@env/*`, `@version`; ESLint enforces the layers (no `../../`, `core` never imports `shared`/features,
`shared` never imports features, features never import each other, models via the barrel). Pure
logic goes in a tested `*.util.ts` beside its component; templates over ~100 lines in `.html`.
`core/services/admin-http-contract.spec.ts` pins every admin request — update it with any admin API
change. See `frontend/README.md`.

UX conventions (mirror existing patterns rather than inventing new ones):

- **Visual language:** flat and quiet. **One accent** — the brand green (`--bs-primary`) is the
  action, link, focus and selection colour; amber means "worth more / attention", red means live,
  eliminated, destructive or error; everything else is neutral. No gradients, no shadow on resting
  surfaces (`--shadow` is for floating layers only), sentence-case labels. Use the tokens in
  `styles.scss` (`--radius-sm/--radius/--radius-lg`, `--fs-2xs…--fs-2xl`, `--accent-soft`,
  `--inverse`) instead of literal colours, radii and font sizes. Badges are soft tints: the
  Bootstrap `text-bg-*` classes are remapped globally, `badge-solid` is the loud exception.
  The one **categorical palette** is the competition colour (`--comp-*` in `styles.scss`, light and
  dark), used only by the period calendar's lanes, legend and round list — always beside a text
  label ("PL 16"), never as the only signal.
- **Lists and tabs:** a list is **one surface with divided rows** (`.list-card` + `.list-row`), not
  a stack of cards; a row of numbers is a `.stat-strip`; tabs are the underlined `.tab-strip`
  (`.tab-strip--sub` for a second level). Admin screens show the list first and open the form from
  a header button.
- **Navigation:** the participant has three tabs. The admin menu has four areas (Panel · Rounds ·
  Participants · Settings); the active one comes from the URL (`adminAreaOf`), and a new admin page
  must be placed in one of them. The round page is split into `?tab=` tabs (`round-detail.util.ts`);
  link to the tab that holds what the user is going back to. Breadcrumbs go through
  `app-page-header`'s `crumbs` (ancestors only, every item a link, no "Admin" root) and every
  route sets a `title` i18n key (`TranslatedTitleStrategy`).
- **Icons:** never use emoji as UI icons — use the `<app-icon name="…">` wrapper over Lucide. Icons
  must be registered in `provideLucideIcons(...)` in `app.config.ts` (a `Lucide*` import that isn't
  in the provider list = an unused-import lint error; a name that isn't registered renders nothing
  and logs a console error). The logo is the `<app-brand-mark>` SVG, not an emoji. Emoji are
  reserved for **WhatsApp message content** in `shared/utils/*-message.util.ts` (that emoji is sent
  text, keep it).
- **Loading / empty / error:** use the shared `app-skeleton`/`app-skeleton-list`, `app-empty-state`,
  `app-error-state` (with `(retry)`), and `app-page-header`. Standard order: `loading → error → empty
  → content`. Animations honour `prefers-reduced-motion`.
- **Theme:** `ThemeService` (mirrors `LanguageService`) flips Bootstrap's `data-bs-theme` and custom
  CSS-variable tokens; an inline no-FOUC script in `index.html` sets it before first paint. Dark token
  overrides and shimmer/fade keyframes live in **global** `styles.scss`, not per-component (the
  `anyComponentStyle` budget is 4kB warn / 8kB error — keep component styles small, put heavy/shared
  CSS in `styles.scss`).
- **Predictions draft:** in-progress scores persist to `localStorage` per round (client-side only)
  and restore on return, cleared on save. There is **no** server-side autosave (roadmap item).

Frontend interceptors: `group.interceptor` (adds `X-Group-Id`), an auth interceptor that refreshes +
retries **once** on a 401, and `Accept-Language` injection. The active season is resolved via
`GET /api/seasons/active` (not `rounds[0]`).

## Workflow / CI

Trunk-based on `main`; CI (`.github/workflows/ci.yml`) runs backend build+tests, frontend
format-check + build + unit + e2e, and actionlint. **Conventional Commits** drive semantic-release
(`feat` → minor, `fix` → patch, `BREAKING CHANGE` → major; `chore/ci/docs/refactor/test` ship
nothing). Merge to `main` may release+deploy production (there is no staging). Commit/push only
when asked; if on `main`, branch first; never force-push or rewrite `main`'s history.

Real secrets (connection string, `Jwt:Key`, `Sentry:Dsn`, `Fixtures:ApiKey`) come only from env /
user-secrets / GitHub Secrets — versioned `appsettings*.json` and `.env.example` hold placeholders
only. See [docs/operations.md](docs/operations.md#secrets-and-security-hardening).
