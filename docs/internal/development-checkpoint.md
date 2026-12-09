# Development checkpoint

> Internal working log: current state, open items and per-session notes. Public documentation lives
> in [docs/](../). "README §N" references below point at the pre-October 2026 README, whose sections
> moved into `docs/` (rules → `domain-rules.md`, features → `features/`, setup → `development.md`,
> CI/CD → `operations.md`).

_Last updated: 2026-10-05 (a cancelled round can be restored, and a draft/cancelled round deleted, closing the numbering gap — branch `claude/rodada-delete-cancel-f71491`)._

## 0. Status at a glance

| Check | Result |
|---|---|
| Backend build (`dotnet build`) | ✅ 0 errors (1 pre-existing xUnit2012 analyzer warning) |
| Backend tests (`dotnet test`) | ✅ **1048** passed, 0 failed (1 skipped: `OcrSamplesTests`, runs only with `OCR_SAMPLES_DIR`) |
| Frontend build (`ng build` prod) | ✅ success |
| Frontend lint (`ng lint`) | ✅ 0 errors |
| Frontend unit tests (Vitest) | ✅ **199** passed (31 files) |
| Frontend e2e (Playwright) | ✅ **93** passed |
| Frontend prod budgets | ✅ within budget (no warnings) |
| i18n parity | ✅ 896 = 896 (`en-US` / `pt-BR`) |
| OCR on real screenshots (`OcrSamplesTests`) | ✅ **574/575** fixtures over rounds 4–9 (was 557) — not re-run this session |
| Working tree | branch `claude/rodada-delete-cancel-f71491` from `main` at `f6547ee` (#58). |

> Measured on branch `claude/rodada-delete-cancel-f71491` (2026-10-05), cut from `main` at
> `f6547ee`. No migration. The round delete was only exercised on SQLite (FKs enforced): try it on
> a local Postgres copy (a cancelled round with predictions) before production.
>
> ⚠️ **`format:check` fails locally and that is expected.** The working copy is CRLF
> (`core.autocrlf=true`) while Prettier's default `endOfLine` is `lf`, so ~56 files report as
> unformatted with no real diff. `prettier --check --end-of-line auto` passes; CI checks out LF
> and passes too. Do not "fix" it by rewriting every file.
>
> ⚠️ **The PR-level CI workflow is `disabled_manually`** — `gh pr checks` reports nothing, ever.
> Run the gates locally, **after merging `main` into the branch**: `main` moves during long
> sessions (PR #45 was cut before #43/#44 landed and had to be re-verified on the merged tree).
> What a push to `main` *does* run: semantic-release → production deploy (there is no staging
> since November 2026), and `deploy-iis.yml` runs the full `dotnet test` + `npm run build` before
> publishing.

## 1. Project overview

**Palpitão / FanPicks** — a multi-group football **prediction pool** ("bolão"). Each group is an
independent pool with its own admins, participants, seasons, rounds, matches, predictions and
standings; data never crosses groups. Two tournament types (per **season**): **Palpitão England**
(Premier League, FA Cup, Championship, League One) and **FIFA World Cup** (national teams).
Mobile-first. PT/EN at runtime.

Flow: admin creates a round with matches → participants predict scores until the first kickoff →
admin locks, enters results and scores → system applies multipliers, absences and the Flávio Rule →
overall standings update.

## 2. Stack

- **Backend:** C# / .NET 10, ASP.NET Core Web API (controllers), EF Core 10 (code-first) + PostgreSQL 16.
  Auth: JWT Bearer (access + rotating refresh tokens) + BCrypt. Sentry. Tesseract (OCR).
- **Frontend:** Angular 21 (standalone, signals), TypeScript, Bootstrap 5 (mobile-first),
  ngx-translate, **Lucide icons** (`@lucide/angular` via the `<app-icon>` wrapper), **light/dark
  theme** (Bootstrap `data-bs-theme` + CSS-variable tokens). Tests: Vitest
  (`@angular/build:unit-test`) + Playwright (e2e).
- **Repo:** monorepo — `backend/` (`src/Palpitao.Api`, `tests/Palpitao.Api.Tests`), `frontend/`,
  `docker-compose.yml` (Postgres 16), `README.md`.

## 3. Implemented features

**Core domain**
- Round lifecycle `Draft → Published → Locked → Scored` (+ `Cancelled`), now with a **guided stepper**
  in the admin round-detail screen (one primary action per state, prerequisites enforced).
- **Reopen** a Scored round back to Locked (admin), keeping scores until recalculated.
- **Restore** a Cancelled round to the status it was cancelled from, and **delete** a Draft or
  Cancelled round for good (matches, predictions, OCR imports, leftover results); the later rounds
  close the gap and the season replays in the same transaction when a scored round is affected.
- Predictions per match (editable while Published, deadline = **one minute before** the first
  kickoff); prediction **mirror** released when predictions close (or live, per season setting);
  **scoring** by column/exact score with **multipliers** by competition/phase/classic.
- **Absences** (progressive penalties, elimination on the 5th) + **Flávio Rule** (England: from the
  season's configured round, live leader; World Cup: quarter-finals+, leader captured at
  publication). Both **configurable per season** in admin → *Regras de pontuação*.
- **Rounds played in parts** (`10.1` + `10.2`): the lists of a week count as one round for absences,
  decided by the last part. Grouped when created ("same week") or later from the round detail
  (join previous / ungroup), scored rounds included — renumbering the rounds after it and replaying
  the season in the same transaction. The public link addresses parts as `?rodada=10.2`.
- **Overall standings** (idempotent recompute); **temporary standings** while in play.
- **Two tournament types** per season (England / FIFA World Cup), fixed after creation; World Cup uses
  seeded national-team world champions for the knockout "classic" multiplier.
- Admin: manual predictions, **OCR import** (Tesseract, review-before-confirm), external **fixture
  import** (OneFootball default; the four England competitions + FIFA World Cup), **results refresh**
  (OneFootball provider) + periodic background refresh.

**Multi-tenant / auth**
- Groups (tenants) with per-group `GroupAdmin`/`Participant` roles; public **create-group** and
  **register-into-a-group** (per-group approval); group switcher; `X-Group-Id` header validated
  server-side on every call (`CurrentGroupService`).
- **Refresh tokens** (rotate on `/auth/refresh`, revoke on `/auth/logout`, stored hashed); frontend
  interceptor refreshes-and-retries once on 401.
- **Awaiting-approval screen** (`/pending`): after login with no active group, shows pending/rejected/
  **deactivated** memberships, with re-check and logout.
- **Per-group deactivation** is now a real access gate: a deactivated member (`GroupUser.IsActive=false`)
  is blocked from that group (403 `group.membershipInactive`); SuperAdmin bypasses; `User.IsActive`
  remains the global account login gate.

**Usability / polish**
- HTTP error messages localized (PT/EN) via `errors.*` keys; per-page **error states** with retry on
  the 5 participant fetch screens (predictions, results, rounds, standings, temporary-standings);
  shared `error-state` component.
- aria-labels on icon-only buttons; confirmations before Lock/Finalize/Reopen; multiplier justification
  visibly required; tournament type locked on edit (UI + backend).
- Shared `round-results-editor` (used inline in round-detail; dedicated admin `/results` route removed).

**UI modernization pack (this session)**
- Shared `page-header` (trail + title + actions) unifying screen headers; **error-state triad**
  (loading/error/empty) now also on the admin home + all admin list screens (`admin-rounds`,
  `admin-participants`, `admin-seasons`, `admin-registration-requests`, `admin-audit`, `admin-matches`).
- **Skeleton loaders** (`app-skeleton` + `app-skeleton-list`) replacing spinners on dashboard, rounds,
  standings, admin-rounds; subtle `.fade-in-up` entrance (both honour `prefers-reduced-motion`).
- **Light/dark theme**: `ThemeService` (persisted, follows OS until overridden), no-FOUC inline script
  in `index.html`, dark token overrides + a navbar sun/moon toggle.
- **Lucide icons** via `<app-icon name="…">` (registered in `app.config.ts`) replacing emoji across the
  **whole UI** — shell, state components, dashboards, participant **and** admin screens (`.icon-tile`
  accent flows to the icon via `currentColor`). Only WhatsApp message content
  (`*-message.util.ts`) and a `<select>` `✓` remain as text by design.
- **Predictions local draft**: edits persist to `localStorage` (per round) and restore on return; a
  sticky status bar shows remaining/all-filled + an unsaved badge; draft cleared on successful save.

**Design refresh (2026-11-29, #87–#90)**
- **Foundation:** one accent (brand green replaces the blue), flat surfaces, soft badges and alerts,
  a three-step radius scale and a seven-step type scale, `<app-brand-mark>` SVG instead of the emoji
  logo; new global `.list-card` / `.list-row`, `.stat-strip` and `.tab-strip` patterns.
- **Shell and menus:** light top bar, phone back arrow inside the bar, version in the account menu,
  `theme-color` following the theme; admin menu in four areas (Panel · Rounds · Participants ·
  Settings, the latter a new `/admin/settings` page) with requests and OCR aliases under
  Participants; breadcrumbs through `app-page-header` `crumbs`; translated browser tab titles.
- **Participant screens:** home without the gradient hero (round card, one summary strip, lists),
  rounds and standings as lists, predictions grouped by day with one notice block, results with a
  summary strip and outcome icons.
- **Admin screens:** round page in `?tab=` tabs (Summary · Matches · Predictions · Messages) backed
  by `round-detail.store.ts`, with a "more actions" menu; list-first seasons / participants /
  matches; per-participant actions menu.
- **Fixed along the way:** the score field accepted letters; a network error on the mirror read as
  "not released yet"; standings with exactly three players showed a "no match" message; a failed
  group load read as "no groups"; the audit filter used an unregistered icon; `round-message.e2e.ts`
  was flaky because it left two panels unmocked.

**OCR + admin flow smoothing (this session)**
- **OCR review**: image preview beside the candidates (sticky on desktop), client-side file guard
  (extension + 10 MB), debounced **autosave per candidate** (no per-card Save; Confirm blocked while
  saves are in flight), confidence % + missing-field reasons on each card, **discard candidate**
  (`DELETE admin/ocr-imports/{batchId}/candidates/{id}`) so noise no longer blocks the batch, and
  post-confirm navigation back to the round detail.
- **OCR backend guards**: confirm/cancel/update reject already-confirmed batches; confirm requires
  Processed/Reviewed and rejects duplicate participant+match candidates; `Confidence` recalculated on
  edit; per-admin **rate limit** on the upload endpoint (`RateLimiting:Ocr`, 20/min since the
  multi-image upload — was 5/min); request size limit derived from the shared 10 MB constant.
- **Results entry**: `round-results-editor` no longer prefills 0×0 — only complete score pairs are
  saved (pair validator + count on the button), so partial entry can't mark unplayed matches finished;
  typing a score auto-advances the focus.
- **Prediction coverage**: `GET admin/rounds/{id}/predictions/coverage` + a Published-step panel in the
  round detail showing who still hasn't predicted; manual predictions navigate back after saving.

**Stored OCR images**
- Uploads are now **persisted in Postgres** (`OcrImportImages`, `bytea`) instead of being discarded
  after Tesseract runs. It is a **1:1 side table**, never a column on `OcrImportBatch` — EF has no
  lazy scalars, so a blob on the batch would be pulled by every candidate autosave. The dead
  `StoredFilePath` column was dropped in the same migration.
- **Viewing**: `GET admin/rounds/{id}/ocr-imports` (summaries, no bytes) and
  `GET admin/ocr-imports/{id}/image` (bytes, `nosniff` + CSP `default-src 'none'; sandbox` +
  `private, immutable` cache + SHA-256 ETag → 304). Own rate-limit policy `RateLimiting:OcrImage`
  (60/min) — the upload throttle would reject a gallery. The frontend fetches images as blobs
  through `HttpClient` (so the bearer/group interceptors apply) and wraps them in object URLs
  (`OcrImageService`), shown in a root-level lightbox (`ImageViewer`, modelled on `ConfirmDialog`).
  New page `/admin/rounds/:id/import-history`; the review screen keeps its image across a reload via
  a `?batch=` query param.
- **Validation**: uploads are now sniffed by **magic bytes** (PNG/JPEG/WebP) and cross-checked against
  the claimed extension → `ocr.contentMismatch` (422) *before* any row is written. A fake `.png` no
  longer produces a junk `Failed` batch.
- **Storage footprint** (`OcrStorage` in appsettings): `StoreImages` kill switch,
  `MaxImagesPerRound` (30 — a round sent at once is up to 18 screenshots; was 10) pruned
  synchronously on upload, `RetentionDays` (180) swept daily by
  `OcrImageRetentionBackgroundService` (Postgres advisory lock, single-runner). Pruning removes
  **only the bytes** — batches, candidates and audit survive. Expect ~1 GB/season/group otherwise.

**Reading real WhatsApp screenshots (this session)**
- Diagnosed from production: no image had actually failed OCR. The two red "Falhou" cards were
  imports the admin had **discarded** (`CancelAsync` stored `Failed`), and the real problem was the
  parser losing the participant, so every card had to be fixed by hand.
- **Parser** (`OcrTextParser`): strips the screenshot clock before anything else (its colon read as
  `Name: content` and ate the last fixture of the block), makes the comma optional in
  `<Nome>, Rodada N` (while rejecting the season title in that same shape), reads `PALPITES <nome>`
  including ALL-CAPS, strips WhatsApp emphasis/quotes around a name, ignores the app's own
  vocabulary (`Hoje`, `Palpites`, …), accepts a letter-`O` score pair when it stands alone as its
  own token, and tries every score pair on a line rather than only the first.
- **Matcher**: the one-edit tier now also bridges through `FootballReference.Aliases`, so `Weolves`
  → `Wolves` → Wolverhampton Wanderers. Guarded by a catalogue-wide sweep.
- **`OcrBatchStatus.Cancelled`** split from `Failed`, so a discarded import no longer reads as a
  broken one (rows cancelled before this keep `Failed`; string column, no data migration).
- **Batch participant selector** on the review screen: files every candidate against one person
  through the existing per-candidate autosave — one screenshot is one person's predictions.
- **Learned aliases** (`OcrParticipantAliases`, group-scoped): a correction the admin makes on
  confirm is remembered and used on the next import (`Careca` → `TB`). Only names the matcher
  could not resolve itself, only when every row bearing that name agreed, and a later confirmation
  re-points a mapping learned from junk.
- **Truncation**: `MatchTextRaw`/`ParticipantNameRaw` are clamped to their column widths in
  `BuildCandidates`. An over-long line failed the insert *inside* the import's `try`, and the
  `catch` that records the failure re-saved the same tracked entities — so it failed again and the
  admin got an opaque 500 instead of "could not read this image".

**OCR import of rounds 4–9: file-named participants, approximate matches, doubtful scores, a round at once (2026-09-23)**
- Measured, not deduced: the real engine + import over the 51 screenshots of rounds 4–9
  (`OcrSamplesTests`, now a permanent env-gated harness — `OCR_SAMPLES_DIR`). Before: 557/575
  fixtures resolved, participant wrong or missing on 19 of 50 prints (11 of 19 in rounds 8–9),
  two scores silently wrong, a two-round screenshot left 11 rows to delete per import. After:
  **574/575** (the last one is an unreadable `1xP`), participant right on every print named after
  its person, both wrong scores flagged, other-round lines left out.
- **Participant from the file name** (`OcrTextParser.NameFromFileName`,
  `OcrTeamMatcher.ResolveParticipantFromFileName`): `Renato1.jpeg` → Renato Paiva, ahead of whatever
  OCR reads; generic names (`9.png`, `WhatsApp Image …`) fall back to the header. A header naming
  someone else keeps the file's participant but flags the rows.
- **Parser**: `Name: content` only when the content holds a fixture (the `REGRA FLÁVIO: … 24 horas`
  line named the participant of every row below it); initials in the round header (`CN Rodada 9`);
  the `Nome` placeholder dropped; headings recognised with up to two wrong characters; the round
  message's words never a name; phone numbers and glued digits across `:`/`-` never a score; a
  doubled zero against the separator (`OxO0`) read as one; `ScoreFromLetter` for any non-O letter.
- **Matcher**: an approximate tier (`OcrTeamMatcher.Resolve`) for the small WhatsApp Desktop prints —
  the clean side pins the fixture, the other side only has to be plausible (≤ 40%) and must not be
  another club; only with the catalogue at hand, always flagged. New club-pair sweep in
  `OcrShortNameRoundTripTests`. `Fuzzy` compares with and without the rn/m rewrite.
- **Three readings, chosen by the round**: `IOcrEngine.ReadVariants` returns every reading; the
  import keeps the one that resolves the most fixtures (confidence breaks ties) and flags a score
  the readings disagree on — not a vote: two of three readings once agreed on the wrong one.
- **Other round**: a line that is one of the season's other fixtures is left out and counted
  (`OcrBatchDto.IgnoredLineCount`/`IgnoredRoundLabels` — labels, so a part reads "10.1"; upload
  response only); a line that fits no round stays for review.
- **Alias learning**: learns only names that resolve to nobody, never the message's own words, and
  the file name instead of OCR text when the file names someone. `UpdateCandidateAsync` keeps a
  score/match doubt flagged when only the participant changes.
- **Multi-image upload**: pick a round's screenshots at once; a sequential queue (`OcrUploadQueue`,
  waits out a 429's `Retry-After`) and a pending list (`AdminOcrBatches`) with **Confirm ready
  ones**. `OcrBatchSummaryDto` gains `NeedsReviewCount` and `ParticipantUserId`. Review cards show
  the reason a complete row was flagged. `RateLimiting:Ocr` 5 → 20/min, `MaxImagesPerRound` 10 → 30.

**Admin screen for the learned aliases (this session)**
- New tab **Admin → Apelidos** (`/admin/ocr-aliases`): lists what the group has learned, re-points an
  alias at another participant, deletes one, and teaches one by hand before any screenshot needs it.
  Closes the loop opened by the alias learning — a wrong mapping no longer waits for the next import
  to be corrected.
- **`OcrAliasService` now owns `OcrParticipantAliases`** for both the import (`GetForGroupAsync`,
  `LearnAsync`, moved out of `PredictionImportService`) and the screen (list/create/update/delete),
  so the normalization and the one-meaning-per-group rule live in one place. `LearnAsync` still
  enqueues on the caller's unit of work — aliases and the predictions they describe land together.
- Rules: the alias **text is immutable** (it is the normalized lookup key — delete and create
  instead); a duplicate is rejected (`ocr.aliasAlreadyExists`) rather than silently re-pointed,
  since the existing row is already on screen; the target must be on the group's roster
  (eliminated members included, as an alias may predate the elimination).
- No migration — the table shipped with the learning itself.

**Public standings link (this session)**

- Every **season** carries an auto-generated **public key** (12 uppercase hex, shown as
  `A7C3-9F2E-4BD8`, stored unhyphenated) addressing an **account-free** standings and scoring
  audit at `/p/<key>` — also `/p?key=…`, `?rodada=N`, `?participante=<id>`. The point is to settle
  "why did Flávio get 6 on that match?" in the group chat without an admin narrating an audit
  screen: every match line prints the prediction, the category, `base × multiplier = points` and
  the rule context (classic pair, manual override, phase, absence, Flávio Rule).
- **Publishing is opt-in.** `Season.PublicStandingsEnabled` defaults to `false`, so the deploy
  exposed nothing on its own; the admin turns it on per season, can **preview** before sharing, and
  can **regenerate** the key (the old link dies immediately). Both actions are audited.
- **Two tabs.** *Geral* is the official standings with podium, name tiles, desktop columns, a name
  search and the gap to the leader; opening a row reveals the **round-by-round history**, each chip
  a deep link into that round. *Rodada* slices a round **by participant** or **by match** — the
  latter transposes the same payload client-side to show what everybody predicted on one fixture.
- **Only closed rounds** (`Locked`/`Scored`) are ever exposed, so a prediction is never readable
  while it could still be copied. A `Scored` round reports exactly what the scoring pass persisted;
  a `Locked` one is computed live and flagged `isPartial` (no absences/elimination/Flávio, per §25
  of the README). Unknown key, malformed key and unpublished season all return the **same 404**.
- **Anonymous read path, first of its kind here.** The endpoints carry a new `[IgnoreRequestGroup]`
  so `RequestGroupContext` reports no group even when a signed-in browser sends `X-Group-Id`
  (which would otherwise filter the season away and 404 a valid link). With no request group the EF
  global filter matches *every* group rather than none, so `PublicStandingsService` derives the
  tenant from the resolved season and scopes each query explicitly with `IgnoreQueryFilters()`.
  A **separate controller is mandatory**: `RequireGroup*` are action filters, so `[AllowAnonymous]`
  on an existing controller would switch off `[Authorize]` while the filter still returned 403.
  A reflection test locks that down.
- **Distribution.** The copy-ready WhatsApp **closing message** now ends with a deep link to the
  round that just closed, so the group gets the numbers and the way to check them in one paste.
  `index.html` gained Open Graph tags with a deliberately **generic** cover (`public/og-cover.jpg`):
  the crawler does not run JS and could never see a season, and a card naming the group would give
  away exactly what `noindex` protects.
- **Migration** `20260822165521_AddSeasonPublicKey` backfills a distinct key per existing season in
  SQL *before* creating the unique index (the EF-generated version would break on any database with
  two seasons), and `AppDbContext.SaveChanges` stamps one on insert, mirroring `StampCurrentGroup`.
  Applied to production on 2026-08-22 as part of v1.17.0.
- **Deduplication done in passing:** `initials()`/`avatarColor()` existed in both `standings.ts` and
  `dashboard.ts` with different lightness (the same person got a different colour per screen), and
  `.rank-avatar` was defined twice in different sizes. Now `shared/utils/avatar.util.ts` and one
  rule in `styles.scss`, alongside `.podium*`.

**Absence = nothing sent (this session).**

- **The rule changed, not the label.** `DetectAbsenteesAsync` used to flag anyone who had not
  predicted **every** match of the round, so 10 of 11 was an absence: round zeroed, a rung up the
  punishment ladder, −20 at the 3rd and elimination at the 5th. It now flags only participants who
  sent **nothing**; an incomplete set is present and scores 0 on what it skipped.
- **A real round in production triggered it** — a participant showing `Ausente` and `+11` at the
  same time in the temporary standings. Since every write path demands the full set
  (`prediction.allMatchesRequired`), a partial one is almost always what a **match added to an
  already published round** leaves behind: the participant was being punished for an admin edit.
- **The Flávio gate had to move with it** (`FlavioRuleService`): with an incomplete set no longer an
  absence, exempting it from the halving would leave the leader strictly better off omitting one
  match than sending everything late.
- **One definition across the three readers** — absence detection, the predictions mirror and the
  reactivation candidate list. The admin *coverage* list deliberately keeps the old test: "who has
  not finished" and "who will be marked absent" are now different questions, and it shows both.
- **The absence override finally has a screen.** `POST /admin/rounds/{id}/absences/override` had
  shipped with the absence module and no component ever called it, so a wrong call could not be
  corrected from the app. The coverage panel on **/admin/rounds/:id** now runs while `Published`
  **and** `Locked` and offers *Marcar presente* / *Marcar ausente* with a mandatory justification.
- **No history was rewritten** — deliberately; see §4.

**Late admin entry: import and adjust until the round is finalized (this session).**

- **The clock no longer stops the admin.** The board often imports the WhatsApp screenshots after
  the deadline. Manual entry refused anything past it unless the admin ticked *Substituir palpites
  existentes* (the only way to reveal the justification box, even for someone with no predictions)
  and justified it. OCR had the opposite problem: **no** gate at all, so it wrote into `Scored`
  and `Cancelled` rounds and left the scores silently stale.
- **One status window for both** (`Common/AdminPredictionWindow`): `Published`/`Locked` open, with
  no override; `Scored` refused until the round is reopened (then *Finalizar* re-scores it);
  `Draft`/`Cancelled` refused. OCR checks it at upload (no batch or image left behind) and at
  confirm (a round can be finalized mid-review). Candidate edit/discard/cancel stay open.
- **The override is now only for eliminated participants**; `allowAfterDeadline` keeps its name so
  the API contract does not move. `adminPrediction.roundNotOpenOverride` is gone.
- **Flávio stays honest**: what the admin enters is stamped with the entry time, so once a leader's
  special deadline has passed both screens say so and point at the exemption panel (PR #49).
- Participants still close at the deadline — unchanged.

## 4. Pending / not implemented (roadmap)

- **Server-side autosave** of predictions (current draft is client-side only; needs partial/incremental
  save on the backend).
- **Batch import** of predictions across participants (grid or CSV) — deferred by request.
- OCR: async processing queue if image volume ever grows (Tesseract still runs on the request
  thread). Storing the uploaded image is **done** — see "Stored OCR images" above.
- Public create-group requires a **new** email (existing user creating another group not supported).
- `AdminSentryController` (diagnostics) still uses the global role.
- Real secrets must be configured via env/user-secrets/GitHub Secrets; rotate the 3 once-public secrets.

**Public standings link — known limits (§3):**

- **`og:image` is root-relative** (`/og-cover.jpg`). No public domain is versioned anywhere in the
  repo, so an absolute URL would have to be invented; most crawlers resolve it, but if a paste
  preview ever shows no image, that one line is the place to look.
- **No per-season link preview.** The unfurl is generic by design *and* by constraint: the SPA is
  client-rendered, so a card naming the season would need SSR or a prerender endpoint.
- **The link is only as private as its holders.** There is no expiry and no per-viewer access —
  regenerating the key is the whole revocation story, and it revokes for everyone at once.

**Absence rule change — deliberately left alone (§3):**

- **Rounds already scored keep the absences the old rule recorded.** The new definition applies from
  the next scoring pass on. Revising them means `recalculate`, which also resets eliminations and
  re-scores the whole season (faithfully, now that §7a.1 is fixed). Worth deciding as its own
  change, with the numbers in hand — *Admin → Participantes → Revisar ausências* does it per
  participant and runs the recalculation itself.
- **An override can be flipped but never removed.** `ApplyOverrideAsync` upserts and there is no
  `DELETE`, so from the first click a participant stays on a manual decision for that round rather
  than returning to the automatic rule. A `DELETE /absences/override` would close it.
- **The match nobody could predict still scores 0.** The fix at the root is not letting a match into
  a published round without reopening submission for whoever already answered — a much bigger
  change than the absence rule, and it does not affect the punishment any more.

**Deferred from the security/performance hardening (intentional, with rationale):**

- **H5 — refresh token to HttpOnly cookie**: still in `localStorage`; the cookie migration depends on
  same-site vs cross-origin deployment topology (+ CSRF handling) and changes the auth flow + e2e.
- **Full RFC 7807 ProblemDetails**: error body keeps the `{ status, message, traceId }` shape; switching
  to `problem+json` would break the frontend `body.message` parser and e2e error mocks (marginal gain).
- **API versioning** (`/v1`): premature for a single first-party SPA (adds a dependency + routing).
- **`tessdata/*.traineddata` → Git LFS** (~38 MB): no history rewrite needed (they were never
  committed), but GitHub's free LFS tier gives 1 GB/month of bandwidth and every CI checkout would
  pull 38 MB — roughly 26 runs. The deploy workflows fetch them from a pinned `tessdata` commit
  with a SHA256 check instead, so only the deploy pays for them.
- **Temp-standings cache (M2)** and **list pagination (M4)**: optimizations, low urgency at current scale.

## 5. Key technical decisions

- **Certame type lives on `Season`** (`TournamentType`), not the group; immutable after creation
  (UI disables it on edit and the backend ignores changes on update).
- **Tenant isolation:** `GroupId` only on tenant roots (Season/Round/Standing/RoundParticipantResult/
  AuditLog/GroupUser); per-round entities derive the group from their parent. `Team` is a **global**
  catalogue (clubs + national teams). `CurrentGroupService` is the single access chokepoint.
- **Per-group `IsActive`/`IsEliminated`** on `GroupUser` (roster/scoring use these); `User.IsActive` is
  the account-level login gate only.
- **Defence-in-depth tenant isolation (hardening):** in addition to `CurrentGroupService`, an EF Core
  **global query filter** (driven by the DB-free `IRequestGroupContext`, via the `IGroupOwned` marker)
  scopes tenant roots to the request group, and `AppDbContext.SaveChanges` **stamps** the current group
  on inserts with an unset `GroupId`. Both are **inert** when there is no HTTP context (background
  results refresh, EF seeding, design-time, unit tests), preserving cross-group/system operations.
- **Auth abuse protection:** per-IP rate limiting on the unauthenticated auth endpoints
  (`Program.cs`, `RateLimiting:Auth`). **Scoring** runs in a DB transaction; the **background results
  refresh** is single-runner across instances via a Postgres advisory lock; external fixture/results
  HTTP clients use a **transient-retry** `DelegatingHandler` (`Common/TransientHttpRetryHandler`).
- **Scoring is idempotent:** re-scoring a round clears its `PredictionScores`/`RoundParticipantResults`
  and recomputes standings; reopening just flips status (no data wiped).
- **Club catalogue is season-versioned by hand:** the seed carries the **2026/2027** rosters (20 PL /
  24 Championship / 24 League One). A club's PK is an MD5 of its *name*, so promotion/relegation is a
  one-column `UpdateData`; clubs relegated out of the three divisions keep their row with a **null**
  `Division` (never deleted — `RoundMatch`/`ScoringClassicTeam` FKs are `Restrict`). `Division` is
  global and season-less, so the admin match editor keeps already-selected clubs in the dropdown even
  when their current division no longer matches. Provider name variants resolve through
  `FootballReference.Canonical` before import/results matching, so a spelling can't fork the catalogue.
- **Active season:** one per group; frontend resolves it via `GET /api/seasons/active` (not `rounds[0]`).
- **i18n:** runtime switching (ngx-translate); backend localizes via `Accept-Language` + `DomainMessages`.
  `en-US.json`/`pt-BR.json` kept at **key parity** (508 keys each).
- Dates/times stored in **UTC**, displayed in pt-BR locale.

## 6. Main business rules

- **Base points:** column-only 1; exact score Traditional 3 / Medium 5 / Uncommon 7 / Extra-uncommon 10;
  wrong = 0. `final = base × multiplier`.
- **Multipliers (England):** PL Big-Seven derby ×2; FA Cup semi ×2 / final ×3 (Big-Seven derby ×2);
  Championship playoffs ×2; League One every match ×2 (max 1 per round). Manual override needs justification.
- **Multipliers (World Cup):** group ×1; round of 32/16 ×2; QF/SF/3rd/final ×3; doubled for a knockout
  **classic** (both teams former world champions). Phase prevails, no stacking.
- **Absences:** absent = **sent no prediction at all**; an incomplete set counts as present and
  scores 0 on what it skipped. An admin override wins over both. 1st–2nd none; 3rd–4th −20 total;
  5th → eliminated (manual reactivate only). Per-group. The penalty, the eliminating ordinal and the
  first counting round are **per-season settings** (`SeasonScoringConfig`); those are the defaults.
- **Rounds played in parts** (`10.1` + `10.2`, a week with two lists): one round for absences —
  absent only when absent in every part; the last part not cancelled records it (one rung). The
  missed part of someone present scores 0. Flávio: every part targets the leader before the round.
  Standings count rounds (numbers), not parts. README §14.
- **Restore / delete:** restore goes back to Locked (`LockedAt` set), else Published (`PublishedAt`
  set), else Draft. Delete only Draft/Cancelled (cancel first; a Scored round is reopened and
  cancelled); it closes the gap like a grouping (a cancelled sibling part keeps the number) and
  replays when a scored round moves or shares the number, or the round still held results.
  README §14.
- **Flávio Rule:** leader gets a 24h (or 12h) special deadline; missing it = lose half the round,
  an incomplete set included; sending **nothing** = treated as absence; ties apply to all leaders.
  The starting round is a per-season setting (default 16); the World Cup variant goes by phase.
- **FA Cup per season:** `Season.FaCupEnabled` (default on, in **/admin/seasons**, England only).
  Off → FA Cup fixtures are dropped from the fixture search and rejected on manual add/import
  (`season.faCupDisabled`); matches already in a round keep working and stay editable.
- **Login/access:** account requires `Status=Approved` + `User.IsActive`; group access additionally
  requires an `Approved` + active `GroupUser`.

## 7. Commands

**Database (Postgres via Docker):**
```bash
cp .env.example .env
docker compose up -d
```
**Backend** (`backend/`):
```bash
dotnet ef database update --project src/Palpitao.Api   # apply migrations + seed
dotnet run   --project src/Palpitao.Api                 # https://localhost:7099, http://localhost:5146
dotnet build Palpitao.slnx
dotnet test  tests/Palpitao.Api.Tests/Palpitao.Api.Tests.csproj
```
**Frontend** (`frontend/`):
```bash
npm install
npm start                  # ng serve → http://localhost:4200
npm run build              # ng build (prod)
npm run lint               # ng lint
npm test -- --watch=false  # Vitest (run once)
npm run e2e                # Playwright (starts ng serve, mocks the API)
npm run format:check       # Prettier
```
**i18n parity check:**
```bash
node -e "const f=o=>Object.entries(o).flatMap(([k,v])=>v&&typeof v==='object'?f(v).map(s=>k+'.'+s):[k]);const en=require('./frontend/public/i18n/en-US.json'),pt=require('./frontend/public/i18n/pt-BR.json');const a=new Set(f(en)),b=new Set(f(pt));console.log('onlyEn',[...a].filter(k=>!b.has(k)),'onlyPt',[...b].filter(k=>!a.has(k)));"
```

Seed dev admin: `admin@palpitao.local` / `Admin@123`.

**Database reset — keep only the super-admin (go-live wipe):**
- **Production:** Actions → *Reset database (keep super-admin)*
  (`.github/workflows/reset-db.yml`) — manual dispatch; type the environment name to confirm. Keeps the chosen admin (by email) + the global `Teams` catalogue and wipes everything else
  (all groups too when `drop_all_groups` is on). The admin's password is preserved; only refresh
  tokens are cleared (re-login needed). Runs the SQL via `scripts/run-sql.cs` (a .NET 10 file-based
  app) using the environment's `BACKEND_CONNECTION_STRING` secret.
- **Local (Docker):** `./scripts/reset-db-keep-admin.ps1 -DropAllGroups` mirrors that wipe (omit the
  switch to keep the admin's own groups). Both paths run the same portable
  `scripts/reset-db-keep-admin.sql`.

**Scoped deletes (`scripts/delete-{group,season,rounds}.sql`)** — for removing one tenant, one
season or a season's rounds without wiping the database. There is **no delete endpoint in the app**
for any of the three, so this is the only route. Pick the narrowest one: `delete-rounds` empties a
season, `delete-season` drops a season inside a group, `delete-group` takes the whole tenant.

- Each runs **dry-run by default** (`v_dry_run := true`): every `DELETE` really executes, the true
  row counts print, then the block `RAISE`s and rolls back. Flip to `false` to commit. So the
  foreign-key order is proven against the target database before anything is lost.
- The order matters and is not obvious: five FKs into `"Groups"` are **`Restrict`**, so a plain
  `DELETE FROM "Groups"` fails; `PredictionScores.RoundMatchId` is `Restrict` while its `RoundId` is
  `Cascade`, so scores must precede matches; and `AuditLogs.GroupId` has **no FK at all**, so those
  rows orphan themselves unless deleted explicitly.
- `delete-rounds` takes every round of the season by default; `v_only_numbers` narrows it to
  specific round numbers (`'{1}'` = just Rodada 1) and `v_only_status` to one lifecycle state. A
  filter matching nothing aborts and lists the rounds that do exist.
- `delete-rounds` also resets `Standings` and `GroupUser.IsEliminated` by default — both are
  season-scoped, so deleting rounds otherwise leaves the standings screen showing points from rounds
  that no longer exist (`v_reset_standings := false` if you would rather hit *Recalcular* in the UI).
- Group/season names are matched ignoring case, padding and **dash style** (`-` vs `–` vs `—`): the
  names are typed in the UI and copied by eye, and an en dash is invisible on screen but never
  compares equal. A miss lists every existing group/season so the right name can be copied.

**Rehearsal season (`scripts/rehearsal/`), run by hand against a local / throwaway database:**
`seed-demo-season.cs` seeds a full, already-played English 2025/26 season (real fixtures + real
final scores from the frozen feeds in `scripts/rehearsal/fixtures/`), 12 test participants, and an
empty `Draft` round to run by hand; `score-season.ps1` then scores every round through the real API
and `verify.sql` asserts the result (`reset-scoring.sql` undoes the scoring).

- **Never against production.** It used to run as a workflow pinned to the staging environment;
  staging was removed in November 2026 together with that workflow, so nothing stops the scripts
  from hitting whatever `DB_CONNECTION` / base URL you give them.
- **The seeder writes raw rows only** (users, memberships, season, rounds, matches, predictions).
  `PredictionScores`, `RoundParticipantResults`, `Absences`, `Standings` and `GroupUsers.IsEliminated`
  come exclusively from `POST /rounds/{id}/score`, driven in ascending order by
  `scripts/rehearsal/score-season.ps1` — the Flávio rule reads live standings, so order is load-bearing.
- **Re-scoring:** use `phase: reset-scoring`; `POST /seasons/{id}/recalculate` is faithful too since
  the §7a fix (it rebuilds the standings round by round), but the reset phase keeps the rehearsal
  driving every score call itself.
- `SEED_DRY_RUN=true` runs the whole seed in a transaction and rolls it back.

## 7a. Known scoring bugs found while building the rehearsal tooling

1. **`RecalculateSeasonAsync` is not idempotent for `PalpitaoEngland`** — **fixed (September
   2026)**, when the absence review started triggering the recalculation automatically.
   `RoundScoringService.RecalculateSeasonCoreAsync` now also deletes `Standings` and re-scores
   with `updateStandings: true`, so `FlavioRuleService.GetLeadersBeforeRoundAsync` sees the
   leader *at that point* for every round ≥ 16 instead of the previous run's end-of-season
   champion (`Recalculating_reads_the_leader_at_each_round_not_the_final_standings`).
   Still open with the same root cause: re-scoring a **single middle round** reads the current
   standings, so `reopen` + re-score is only exact for the highest-numbered scored round — use the
   season recalculation for anything earlier.
2. **`AdminMatches.remove()` sends no justification** (`admin-matches.ts:446`) while
   `MatchesService.remove()` supports one — deleting a match on a closed round always 422s from the UI.

## 8. Recommended next steps

1. ~~**Fix `RecalculateSeasonCoreAsync` (§7a.1) before publicising any public link.**~~ Done
   (September 2026): the recalculation clears `Standings` and rebuilds them round by round, so the
   Flávio Rule targets the leader at each round; the public link can no longer expose a replay that
   disagrees with the original scoring.
2. **Smoke-test the public link in production**: turn publishing on for one season in *Admin → Seasons*,
   open `/p/<key>` in a private window (proves it works with no session), and check a `Scored` round
   against `/admin/rounds/:id/audit` — the numbers must match exactly. Then regenerate the key and
   confirm the old link 404s.
3. Decide the **deferred hardening items** (§4): H5 token-cookie migration (needs deployment
   topology), `tessdata` → Git LFS, then the optional perf items (temp-standings cache, pagination).
4. Resume the product roadmap (§4): **server-side autosave** of predictions (highest value).

## 9. Files changed this session (highlights)

**Period calendar and one match per season (branch `claude/calendar-rounds-selection-9c47fc`).**
Backend: `Fixtures/SeasonMatchIndex` (a season's held matches, by provider id or competition +
phase + canonical home/away, cancelled rounds excluded); the search flags `ExistingRoundNumber/Part`,
import/add/edit refuse a match held by another round (`match.alreadyInSeason`); test helpers use
`TestSeed.NeutralPairFor` / `BigSevenPairFor` so built seasons never repeat a pairing. Frontend:
`shared/components/period-calendar` (lanes per competition, tap snapping, suggested windows,
partial-round "Include", R-markers; pure logic + spec in `period-calendar.util.ts`), competition
palette `--comp-*` in `styles.scss`, `FixtureSearchStore` now a pool of fetched weeks filtered by
period (no search button), locked "Already in round N" fixtures, mixed-matchday notice +
confirmation on save/import (`mixedMatchdays`). No migration. The calendar sees only what the
provider returns: until OneFootball's `loadmore` paging ships (commit `efe48a9` on
`claude/busy-northcutt-b89c71`), months beyond the first 2–3 weeks stay sparse.

**Competition matchday on matches (branch `claude/rodada-numero-listagem-b2f1e6`).** Backend:
`RoundMatch.CompetitionMatchday` (`int?`, migration `20261209213739_AddRoundMatchCompetitionMatchday`),
pure `Fixtures/CompetitionMatchdayParser` ("Matchday 15", "Regular Season - 15", "Third round" → 3;
"Round of 16" → null), OneFootball `VisitCards` overload carrying the nearest `sectionHeader`, the
other providers read `RoundNumber` / `intRound` / `league.round`; carried through import, match
create/update, `MatchDto`, `RoundResultMatchDto` and the public link; the results refresh fills an
empty value (`??=`, never overwrites); new `PUT matches/{id}/competition-matchday` (any round status,
audited). Frontend: badge "Premier League · Rodada 15" in the picker, match list and participant
screens; picker matchday filter (`fixture-selection.util.ts`); `app-matchday-summary` on the Jogos tab;
form field + inline edit for locked/scored rounds; WhatsApp **notice** line "Rodadas: …" (the reply
template is unchanged for the OCR). i18n 926/926 keys.

**Restore and delete rounds (branch `claude/rodada-delete-cancel-f71491`).** Backend:
`RoundWeekPlanner.PlanDelete` (`Build` now takes the target explicitly), new
`Services/Rounds/RoundLifecycle.cs` (`RestoreTarget`, `HasScoringRowsAsync`),
`RoundWeekService.{RestoreAsync,DeleteAsync,PurgeAsync}` (set-based deletes, children first — the
`Prediction.RoundId` and `PredictionScore.RoundMatchId` FKs are RESTRICT), `RoundService.RestoreAsync`,
`RoundDto.RestoreStatus` + `RoundWeekDto.Delete` preview, `RoundsController`
(`POST {id}/restore`, `DELETE {id}`), two `DomainMessages`. Frontend: restore + delete buttons on
`admin-round-detail`, `RoundsService.{restore,delete}`, models, i18n (`roundDetail.*`), e2e
`round-delete-restore.e2e.ts`. Docs: README §1, §11, §14, §16.

**Rounds played in parts — 10.1 / 10.2 (branch `claude/grouped-rounds`).** Backend: `Round.Part`
(migration `20260923205101_AddRoundPart`, unique `(SeasonId, Number, Part)`); new
`Services/Rounds/{RoundWeek,RoundWeekPlanner,IRoundWeekService,RoundWeekService}.cs` and
`Common/RoundNames.cs`; the week rule in `AbsenceService` (`DetectWeekAbsenteesAsync`,
`ProcessRoundAbsencesAsync`), the guard + out-of-order replay in `RoundScoringService.ScoreRoundAsync`,
week-aware `StandingsService`, `AdminPredictionService` (`AbsentInPart`), `TemporaryStandingsService`,
`PublicStandingsService` (`?part=`, fallback), `RoundService` (`RoundDto.Week`, part number locked),
`RoundsController` (`join-previous-week`, `leave-week`, create/cancel via `RoundWeekService`), OCR
`IgnoredRoundLabels`. Frontend: `shared/pipes/round-label.pipe.ts`, `roundLabel`/`parseRoundLabel`/
`joinPreview` in `round-name.util.ts`; labels across dashboard, rounds, admin and the public page;
join/leave + parts panel on the round detail; "same week" on the round form; every open round on
both dashboards. Docs: README §11, §14, §15, §16, §24, §28.

**Public standings link (PR #45).** Backend: new `Services/Standings/{I,}PublicStandingsService.cs`,
`Controllers/PublicStandingsController.cs`, `DTOs/Public/PublicStandingsDtos.cs`,
`Common/PublicKeyGenerator.cs`, `Auth/IgnoreRequestGroupAttribute.cs`, migration
`20260822165521_AddSeasonPublicKey`; touched `Entities/Season.cs`, `Data/AppDbContext.cs`
(key stamping + unique index), `Services/Groups/RequestGroupContext.cs`,
`Services/Seasons/SeasonService.cs` (+ regenerate endpoint), `Program.cs` (`"public"` rate-limit
policy). Frontend: new `features/public/public-standings.ts`,
`core/services/public-standings.service.ts`, `shared/utils/{public-link,avatar}.util.ts`,
`public/{robots.txt,og-cover.jpg}`; touched `core/interceptors/{http-context,group,auth}` (the new
`SKIP_TENANT_HEADERS` opt-out), `features/admin/{admin-seasons,admin-round-detail}.ts`,
`shared/utils/closing-message.util.ts` (the link in the group message), `index.html` (Open Graph),
`styles.scss` (`.podium*`/`.rank-avatar` moved out of two component stylesheets), both i18n files.
Docs: README §24 and §28 (now `docs/features/`); the original plan file was retired once shipped.

### Earlier sessions

**Backend:** `Services/Rounds/RoundService.cs` (+`IRoundService`, `RoundsController` — reopen);
`Services/Groups/{CurrentGroupService,GroupService,IGroupService}.cs` + `DTOs/Groups/GroupDtos.cs`
(per-group access gate, pending memberships, `MyGroupDto.IsActive`); `Controllers/AuthController.cs`
(`my-groups/pending`); `Services/Seasons/SeasonService.cs` (immutable tournament type);
`Common/DomainMessages.cs` (`round.onlyScoredReopened`, `group.membershipInactive`); tests in
`tests/Palpitao.Api.Tests/{Rounds,Groups,Admin}`.
**Frontend:** new `shared/components/{error-state,round-results-editor}`, `features/admin/round-stepper.ts`,
`features/groups/awaiting-approval.ts`; rewritten `features/admin/admin-round-detail.ts` (stepper + inline
results); deleted `features/admin/admin-results.ts`; `core/{interceptors/error.interceptor,notifications/
http-error,services/{groups,rounds,group-context},models/models}.ts`; auth (`login/register/create-group`);
5 participant screens (error states); `app.routes.ts`; `layout/shell.html`; i18n JSONs.

**Frontend (UI modernization pack):** new `shared/components/{page-header,skeleton/skeleton,skeleton/skeleton-list,icon}`;
new `core/theme/theme.service.ts`; `@lucide/angular` dependency + `provideLucideIcons(...)` in `app.config.ts`;
`index.html` (no-FOUC theme script); `styles.scss` (dark tokens, skeleton/fade-in keyframes, icon-tile
accent colour, `.app-theme`); `layout/{shell.ts,shell.html,shell.scss}` (theme toggle + Lucide chrome);
`app.ts` (ThemeService init); migrated `features/{dashboard,admin/admin,rounds/{rounds,results,predictions},
standings/standings}` + admin list screens (headers + error states + skeletons + icons);
`features/rounds/predictions.{ts,html}` (local draft + status bar); shared `error-state`/`empty-state` (Lucide).
