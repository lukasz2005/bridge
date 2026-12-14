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

In development use `pnpm --filter @workspace/db run push` for additive schema changes. Never use a forced push to bypass destructive-change warnings without explicit consent. The API applies its additive startup migrations on deployment as well; preserve historical rows.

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

Current tournament mode:
- New tournaments are individual **Average Cross-IMP**, with shared stored boards.
- Verified eight-player Whist movement: two tables, 1–7 rounds; distinct partners every round. This is not classic fixed-pair Mitchell.
- `@workspace/bridge-core` is the common raw-score / WBF / comparison implementation for browser previews and server saves.
- Boards (52 unique cards, dealer, and tournament-selected vulnerability) are prepared and reviewed before start. New tournaments use the standard duplicate cycle by default, or can disable vulnerability for every board. Cards are hidden during play.
- Passed-out results always give 0 IMP at that table, count as evaluated, and remain a zero reference for other tables. Interrupted boards are excluded; unscored comparisons are null, never fabricated zeros.
- Automatic synchronized round transitions, actual-round seat permissions, audited corrections/deletions and frozen finished tournaments.
- Rankings track each player's sum, evaluated-board average, NS/EW contributions and ordinary non-AI statistics. CSV/JSON exports contain authorized state only.
- Older formats remain visibly historical and are never silently converted into duplicate tournaments.
- Detailed rules and sources: `docs/duplicate-tournaments.md`.

### API Routes (api-server, all under `/api`)

- `GET /tournaments/:id/duplicate` — role-filtered boards, movement, results, rankings and audit.
- `POST /tournaments/:id/duplicate/boards` — idempotent preparation, draft only.
- `PUT /tournaments/:id/duplicate/boards/:boardId` — validated pre-start deal editing.
- `POST /tournaments/:id/duplicate/results` — atomic entry/correction and round readiness.
- `DELETE /tournaments/:id/duplicate/results/:resultId` — organizer deletion, mandatory reason.
- `PATCH /tournaments/:id/status` — start/finish; early finish marks missing boards interrupted.
- Legacy `/results`, `/rounds`, `/standings`, `/analytics`, `/export` routes are only for historical modes, never for `cross_imp`.
- Additive startup migrations create new tables without changing old results and fail explicitly on error.
- Contracts live in OpenAPI; always regenerate rather than hand-edit generated hooks or models.

### `scripts` (`@workspace/scripts`)

Utility scripts package. Each script is a `.ts` file in `src/` with a corresponding npm script in `package.json`. Run scripts via `pnpm --filter @workspace/scripts run <script>`. Scripts can import any workspace package (e.g., `@workspace/db`) by adding it as a dependency in `scripts/package.json`.

## Verification

- `pnpm run typecheck`
- `pnpm --filter @workspace/api-server exec tsx --test src/tests/duplicate.test.ts`
- Database tests roll back fixtures or remove their own UUID-scoped temporary data; existing users and results are preserved.
- The application has no AI endpoints, prompts, coaching or model calls.
