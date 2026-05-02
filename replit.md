# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   └── api-server/         # Express API server
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts (single workspace package)
│   └── src/                # Individual .ts scripts, run via `pnpm --filter @workspace/scripts run <script>`
├── pnpm-workspace.yaml     # pnpm workspace (artifacts/*, lib/*, lib/integrations/*, scripts)
├── tsconfig.base.json      # Shared TS options (composite, bundler resolution, es2022)
├── tsconfig.json           # Root TS project references
└── package.json            # Root package with hoisted devDeps
```

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references. This means:

- **Always typecheck from the root** — run `pnpm run typecheck` (which runs `tsc --build --emitDeclarationOnly`). This builds the full dependency graph so that cross-package imports resolve correctly. Running `tsc` inside a single package will fail if its dependencies haven't been built yet.
- **`emitDeclarationOnly`** — we only emit `.d.ts` files during typecheck; actual JS bundling is handled by esbuild/tsx/vite...etc, not `tsc`.
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in its `references` array. `tsc --build` uses this to determine build order and skip up-to-date packages.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages that define it
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server. Routes live in `src/routes/` and use `@workspace/api-zod` for request and response validation and `@workspace/db` for persistence.

- Entry: `src/index.ts` — reads `PORT`, starts Express
- App setup: `src/app.ts` — mounts CORS, JSON/urlencoded parsing, routes at `/api`
- Routes: `src/routes/index.ts` mounts sub-routers; `src/routes/health.ts` exposes `GET /health` (full path: `/api/health`)
- Depends on: `@workspace/db`, `@workspace/api-zod`
- `pnpm --filter @workspace/api-server run dev` — run the dev server
- `pnpm --filter @workspace/api-server run build` — production esbuild bundle (`dist/index.cjs`)
- Build bundles an allowlist of deps (express, cors, pg, drizzle-orm, zod, etc.) and externalizes the rest

### `lib/db` (`@workspace/db`)

Database layer using Drizzle ORM with PostgreSQL. Exports a Drizzle client instance and schema models.

- `src/index.ts` — creates a `Pool` + Drizzle instance, exports schema
- `src/schema/index.ts` — barrel re-export of all models
- `src/schema/<modelname>.ts` — table definitions with `drizzle-zod` insert schemas (no models definitions exist right now)
- `drizzle.config.ts` — Drizzle Kit config (requires `DATABASE_URL`, automatically provided by Replit)
- Exports: `.` (pool, db, schema), `./schema` (schema only)

Production migrations are handled by Replit when publishing. In development, we just use `pnpm --filter @workspace/db run push`, and we fallback to `pnpm --filter @workspace/db run push-force`.

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec (`openapi.yaml`) and the Orval config (`orval.config.ts`). Running codegen produces output into two sibling packages:

1. `lib/api-client-react/src/generated/` — React Query hooks + fetch client
2. `lib/api-zod/src/generated/` — Zod schemas

Run codegen: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)

Generated Zod schemas from the OpenAPI spec (e.g. `HealthCheckResponse`). Used by `api-server` for response validation.

### `lib/api-client-react` (`@workspace/api-client-react`)

Generated React Query hooks and fetch client from the OpenAPI spec (e.g. `useHealthCheck`, `healthCheck`).

### `artifacts/bridge-app` (`@workspace/bridge-app`)

React + Vite frontend for the Bridge Tournament Manager. Key pages:
- `/` — Landing page (login/register)
- `/home` — Dashboard after login
- `/tournaments` — Tournament list + creation
- `/tournaments/:id` — Tournament detail with tabs: "Stoły" (tables setup) and "Plan rund" (round plan)
- `/stol` or `/stol/:code` — Table view for players (join by code)

Features implemented (Stage 1, 2 & 3):
- Authentication (register/login/logout)
- Player management (CRUD)
- Tournament management: create, start (Rozpocznij), finish (Zakończ)
- **Pairs format**: Mitchell movement (NS stays, EW rotates each round); odd table count uses bye pair
- **Individual format**: Auto-assignment of 4 players per table (N/S/E/W) with group rotation algorithm:
  - N group stays at home table; S shifts +1 table/round; E shifts +2 tables/round; W shifts -1 table/round
  - Organizer view shows "Pula graczy" (player pool) instead of NS/EW table cards
  - Start requires exactly tableCount × 4 players; seats are randomly auto-assigned at start
  - Round plan shows N/S/E/W individual positions instead of NS/EW pair columns
- Round plan view with deal info: dealer (N/E/S/W) and vulnerability (standard cycle 1-16)
- Table view for players: shows current round assignments and deal info; supports N/S/E/W display for individual format
- Player self-join flow: players join by code, get auto-assigned to player profile, see their table/seat
- **Score entry** (Task #2): Players enter contract/result per board; organizer and own-table-only restrictions; correct bridge scoring (game bonus, slam bonus, doubled, redoubled, vulnerable/non-vulnerable); unique constraint per board; validation of undertricks
- **IMP scoring + Live Rankings** (Task #3):
  - `calculateTableImps(nsScore, ewScore)` — IMPs from score difference (NS vs EW at same table) via WBF threshold table (25 bands: 0→0, 20→1, ..., 4000→24); complete table with no skipped values
  - `GET /tournaments/:id/standings` endpoint aggregates IMP totals per pair (pairs format) or per player (individual format), using round table assignments to track EW home table across rounds; only available for scoringMode="imp_table" (returns 422 otherwise)
  - All pairs pre-initialized at 0 IMPs so standings are visible from tournament start
  - "Ranking" tab in tournament detail (visible when active/finished + scoringMode="imp_table"): shows ranked standings table with medal icons for top 3, auto-refreshes every 15s when active, shows "Wyniki finalne" badge when finished
  - "Ranking" section in table view (/stol/:code) for players: same live table, highlights own pair/player
  - IMP values displayed alongside NS scores in the Results tab (organizer view) and in the Table view deal entries (blue for positive, orange for negative)
  - `GET /tournaments/:id/standings` auth: organizer or any tournament participant; standings invalidated immediately on result save

### API Routes (api-server)

- `GET /tournaments/:id/standings` — IMP standings for pairs or individual format; requires auth (organizer or participant)
- `POST /tournaments/:id/results` — Submit board result (own table or organizer)
- `GET /tournaments/:id/results` — Get all results (with optional ?roundNumber&tableNumber filters)
- `DELETE /tournaments/:id/results/:resultId` — Delete a result (organizer only)

### `scripts` (`@workspace/scripts`)

Utility scripts package. Each script is a `.ts` file in `src/` with a corresponding npm script in `package.json`. Run scripts via `pnpm --filter @workspace/scripts run <script>`. Scripts can import any workspace package (e.g., `@workspace/db`) by adding it as a dependency in `scripts/package.json`.

## Stage 6: Statistics, AI features, Export, Archive, i18n

### Backend (`artifacts/api-server/src/routes/analytics.ts`)
- `GET /tournaments/:id/analytics` — entity (pair/player) statistics: boardsPlayed, declarerBoards, defenseBoards, totalImps, avgImpPerBoard, slamsBid, slamsMade, doubledContracts, gamesBid, partScoreBoards, biggestWin/Loss, comebackScore (improvement second-half vs first-half), aggressionIndex (game+ contracts/board), stabilityIndex (1 − stdev/avgIMP), defenseIndex (avg IMP when defending), plus 5 fancy rankings (mostAggressive, mostStable, bestDefense, slamHunters, bestComeback).
- `GET /tournaments/:id/export?format=csv|json` — CSV: round/table/board/level/suit/doubled/declarer/result/ns_score/table_imps_ns. JSON: tournament + analytics snapshot. Auth: organizer or participant.
- `POST /tournaments/:id/ai/summary` — generates a 3–5 sentence narrative tournament summary in PL/EN via Anthropic claude-haiku-4-5.
- `POST /tournaments/:id/ai/suspicious` — heuristic prefilter (score outliers, repeated max scores per pair) feeds AI for plain-language flag report. Organizer-only.
- `POST /tournaments/:id/ai/coaching` — per-pair (or whole-tournament) coaching tips based on declarer/defense splits, slam attempts, aggression score.

### Frontend
- `lib/i18n.tsx` — minimal PL/EN provider (`I18nProvider`, `useI18n`). ~80 keys. Persisted in localStorage.
- `components/layout/lang-switcher.tsx` — PL/EN toggle in sidebar.
- `components/tournament-stats-tab.tsx` — entity-level table with sortable fancy stats columns + 5 fancy ranking cards.
- `components/tournament-ai-tab.tsx` — three on-demand AI cards (summary / suspicious for organizer / coaching with pair selector).
- `components/tournament-export-tab.tsx` — CSV/JSON download buttons + share-link copy (`/stol/:joinCode`).
- `pages/tournaments.tsx` — Active/Draft/Archive/All filter tabs with counts.
- `pages/tournament-detail.tsx` — added Stats/AI/Export tab buttons (Stats/AI shown when active or finished; Export always).
- `lib/api-client-react/src/index.ts` — exports `customFetch` (used by Stage 6 components for ad-hoc endpoints not in OpenAPI yet).

### Anthropic integration
- Env: `AI_INTEGRATIONS_ANTHROPIC_BASE_URL`, `AI_INTEGRATIONS_ANTHROPIC_API_KEY` (provisioned via Replit AI Integrations).
- Calls `${BASE_URL}/v1/messages` directly with `model: "claude-haiku-4-5"`, `max_tokens: 800`, system prompt enforces target language (PL or EN) and concise tone.
