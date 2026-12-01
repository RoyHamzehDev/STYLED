# STYLED: Smart Wardrobe Web App

STYLED is a smart wardrobe web app that helps you know what you own, wear more of it, and get dressed faster. Upload photos of your clothes, organise them by category, style, colour and season, mix and match outfits, and save your favourite combinations.

It is a full-stack rebuild of **Styld**, an Android app I originally built for a previous university project, redesigned for the web with React, TypeScript and NestJS for **CSIS 279: Advances in Computer Science** at the University of Balamand.

**Live demo:** [https://styled-client.onrender.com](https://styled-web.onrender.com)

> The demo runs on free hosting, so the server sleeps when idle. The first request may take up to a minute to wake it up.
> The demo runs on free hosting, so the server sleeps when idle. The first request may take up to a minute to wake it up.

**Demo account:** `TODO: email` / `TODO: password` (or register your own account)

| | URL |
|---|---|
| Web app | https://styled-web.onrender.com |
| API | https://styled-api.onrender.com |
| Swagger (REST docs) | https://styled-api.onrender.com/api/docs |
| GraphQL | https://styled-api.onrender.com/graphql (Apollo Sandbox locally at http://localhost:4000/graphql) |

---

## Contents

1. [Features](#features)
2. [Tech stack](#tech-stack)
3. [Project structure](#project-structure)
4. [Setup](#setup)
5. [How to test](#how-to-test)
6. [API endpoints](#api-endpoints)
7. [Database schema](#database-schema)
8. [Security](#security)
9. [Sign in with Google](#sign-in-with-google)
10. [Third-party libraries](#third-party-libraries)
11. [Walkthroughs](#walkthroughs)

---

## Features

- **Accounts:** register with email and password, or **Sign in with Google**. Sessions use our own JWT.
- **Digital wardrobe:** clothing items with photo, category, styles, colours and seasons. Items can also exist without a photo ("Needs photo").
- **Filters and search** by category, style, colour, season and name.
- **Outfit builder:** one item per category, a dress replaces top + bottom, several accessories allowed. The current selection works like a cart and survives a page refresh.
- **Surprise Me:** a random outfit computed by a PostgreSQL function, optionally for one season.
- **Saved outfits:** favourites (optimistic UI), private cover photos, wear history ("I wore this today").
- **AI Stylist (Claude):** auto-tagging of an item photo; Daily Look (find your wardrobe items in a selfie); create an outfit from a photo (person or flat-lay). Pieces the AI can't match become new photo-less items.
- **Insights:** wardrobe stats, items per category, recently worn, never-worn items (database views).
- **Responsive** on phones, tablets and desktops.

---

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router, **Redux Toolkit + RTK Query**, React Hook Form, lucide-react |
| Backend | **NestJS** (modules, controllers, services, guards, pipes, filters), REST + **GraphQL** (Apollo, code-first), TypeScript |
| Validation | **Zod 4** schemas in `@styled/shared`, used by the forms AND the server |
| Database | PostgreSQL (Neon) with **Prisma ORM 7** and hand-written SQL (constraints, triggers, views, functions) |
| AI | Anthropic Claude (vision) through the official SDK |
| Auth | JWT (jsonwebtoken), bcrypt, Google Identity Services + google-auth-library |
| Security | helmet, @nestjs/throttler, per-user AI rate limit, GraphQL depth limit |
| Files | Cloudinary (public item photos, private signed selfies and covers), sharp |
| Docs | Swagger (OpenAPI) at `/api/docs`, Apollo Sandbox at `/graphql`, TSDoc |
| Hosting | Render (API web service + static site), Neon (database) |

---

## Project structure

npm workspaces monorepo:

```
STYLED/
├── client/   React app (Vite). src/api (RTK Query), src/store (Redux slices), pages/, components/, hooks/
├── server/   NestJS API. src/<feature> modules, prisma/ (schema + migrations)
├── shared/   @styled/shared: Zod schemas, enums and types used by client and server
└── docs/     walkthroughs (database, GraphQL, AI Stylist, Redux)
```

NestJS modules (`server/src/`), each with its controller/resolver (HTTP or GraphQL), service (logic + Prisma) and module (wiring):

| Module | Responsibility |
|---|---|
| `prisma/` | PrismaService: one database client shared by every module |
| `config/` | Loads and validates the environment variables (fails fast if a required one is missing) |
| `common/` | ZodValidationPipe, ParseIdPipe, global AllExceptionsFilter, Swagger helpers, GraphQL-aware throttler guard |
| `graphql/` | Apollo setup, auth context, DataLoaders, depth limit, error mapping |
| `health/` | `GET /api/health` and `GET /api/db-check` |
| `auth/` | Register, login, Google sign-in, profile; JwtAuthGuard (REST) and GqlAuthGuard (GraphQL) |
| `items/` | Clothing items CRUD (REST) and the ClothingItem GraphQL type |
| `uploads/` | Image upload to Cloudinary (public item photos; private, signed selfies and covers) |
| `outfits/` | Outfits CRUD, Surprise Me, outfit from photo, cover photo (REST) + outfits/favourites (GraphQL) |
| `wears/` | Wear tracking: logWear, removeWear, wearHistory (GraphQL) |
| `insights/` | wardrobeStats and unwornItems from the database views (GraphQL) |
| `ai/` | Claude client, auto-tagging, photo analysis, per-user AI rate limit |
| `daily-looks/` | Daily Look upload (REST) and reading/editing/deleting looks (GraphQL) |

---

## Setup

### Prerequisites

- Node.js 20+ (developed on Node 24) and npm 10+
- A PostgreSQL database (a free [Neon](https://neon.tech) project works)
- A [Cloudinary](https://cloudinary.com) account
- Optional: an [Anthropic](https://console.anthropic.com) API key (AI features) and a Google OAuth client ID (Sign in with Google)

### Install

```bash
git clone https://github.com/RoyHamzehDev/STYLED.git
cd STYLED
npm install            # installs all three workspaces and runs prisma generate
```

### Environment variables

`server/.env`:

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | Secret used to sign our JWTs (long random string) |
| `CLOUDINARY_CLOUD_NAME` | yes | Cloudinary account |
| `CLOUDINARY_API_KEY` | yes | Cloudinary account |
| `CLOUDINARY_API_SECRET` | yes | Cloudinary account (server only) |
| `PORT` | no | API port, default `4000` |
| `CLIENT_URL` | no | Deployed frontend URL for CORS; unset = any origin (local dev) |
| `NODE_ENV` | no | `production` on the host (turns off the GraphQL playground unless enabled below) |
| `GRAPHQL_PLAYGROUND` | no | `true` = Apollo Sandbox and introspection in production too |
| `ANTHROPIC_API_KEY` | no | Enables the AI Stylist; without it the AI endpoints answer 503 |
| `AI_MODEL` | no | Claude model id, default `claude-sonnet-5-5` |
| `AI_RATE_LIMIT_PER_HOUR` | no | AI requests per user per hour, default `20` |
| `GOOGLE_CLIENT_ID` | no | OAuth client ID for Sign in with Google; without it `/api/auth/google` answers 503 |

`client/.env`:

| Variable | Required | Purpose |
|---|---|---|
| `VITE_API_URL` | yes | API base URL, e.g. `http://localhost:4000` |
| `VITE_GOOGLE_CLIENT_ID` | no | Same client ID as the server; without it the Google button is hidden |

Vite builds `VITE_*` variables into the page at build time: after changing them on the host, **redeploy the static site**.

### Database

```bash
cd server
npx prisma migrate deploy   # applies every migration (tables + constraints, triggers, views, functions)
npx prisma generate         # regenerates the Prisma client (also runs on npm install)
```

For new schema changes during development: `npx prisma migrate dev --name <change>`.

### Run in development

```bash
npm run dev --workspace server   # builds @styled/shared, then NestJS in watch mode on :4000
npm run dev --workspace client   # Vite on http://localhost:5173
```

### Build for production

```bash
npm run build --workspace server   # builds shared, then nest build → server/dist
npm start --workspace server       # node dist/src/main.js
npm run build --workspace client   # tsc + vite build → client/dist (static files)
```

---

## How to test

There is no automated test suite in the repository; the API is tested through its interactive docs and the example files below.

1. **Swagger** (REST): open http://localhost:4000/api/docs.
   1. `POST /api/auth/register`, then `POST /api/auth/login` → copy `token`.
   2. Click **Authorize**, paste the token, then try any endpoint ("Try it out").
   3. Uploads (`/api/uploads/image`, `/api/outfits/{id}/cover`, AI analysis) show a file picker.
2. **Apollo Sandbox** (GraphQL): open http://localhost:4000/graphql, add the header `Authorization: Bearer <token>`, and run the operations.
3. **[server/graphql-examples.md](server/graphql-examples.md):** ready-to-run queries and mutations with expected results and error cases.
4. **[server/ai-examples.md](server/ai-examples.md):** AI Stylist requests (curl), example answers and measured costs.
5. **Rate limits:** six fast `POST /api/auth/login` calls → the 6th returns `429` with a `Retry-After` header.
6. **Frontend:** `npm run dev` for both workspaces, register, add items, build outfits, try Surprise Me, a Daily Look and Insights.

---

## API endpoints

### REST (25 operations, documented in Swagger)

Auth: 🔒 = `Authorization: Bearer <token>` required.

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | | Liveness check |
| GET | `/api/db-check` | | Database connectivity |
| POST | `/api/auth/register` | | Create an account (5/min per IP) |
| POST | `/api/auth/login` | | Email + password → `{ token, user }` (5/min per IP) |
| POST | `/api/auth/google` | | Google ID token → our `{ token, user }` (5/min per IP) |
| GET | `/api/auth/me` | 🔒 | The logged-in user |
| PATCH | `/api/auth/me` | 🔒 | Update name, preferred styles, favourite colours |
| GET | `/api/items` | 🔒 | My items (`?category&style&color&season&search`) |
| GET | `/api/items/:id` | 🔒 | One item |
| POST | `/api/items` | 🔒 | Create an item (no `imageUrl` = item without photo) |
| PATCH | `/api/items/:id` | 🔒 | Update an item (send `imageUrl` to add a photo) |
| DELETE | `/api/items/:id` | 🔒 | Delete an item |
| POST | `/api/uploads/image` | 🔒 | Upload a clothing photo (multipart `image`) → `{ imageUrl }` |
| GET | `/api/outfits` | 🔒 | My outfits with items and signed cover link |
| GET | `/api/outfits/:id` | 🔒 | One outfit |
| POST | `/api/outfits` | 🔒 | Save an outfit (1–10 items) |
| POST | `/api/outfits/from-photo` | 🔒 | Outfit from a photo (photo becomes the private cover) |
| PATCH | `/api/outfits/:id` | 🔒 | Rename, change occasion/items, favourite |
| PUT | `/api/outfits/:id/cover` | 🔒 | Set or replace the cover photo |
| DELETE | `/api/outfits/:id` | 🔒 | Delete an outfit (items are kept) |
| GET | `/api/outfits/surprise` | 🔒 | Random outfit suggestion (`?season`) |
| POST | `/api/ai/tag-item` | 🔒 | AI auto-tagging of an uploaded image (AI limit) |
| POST | `/api/ai/outfit-photo/analyze` | 🔒 | AI: match a person/flat-lay photo to my wardrobe (AI limit) |
| POST | `/api/ai/daily-look/analyze` | 🔒 | AI: find my items in a selfie (AI limit) |
| POST | `/api/ai/daily-look` | 🔒 | Post a Daily Look (private selfie, logs a wear) |

### GraphQL (12 operations at `POST /graphql`, all 🔒)

| Type | Operation | Description |
|---|---|---|
| Query | `outfits(favoritesOnly)` | My outfits, optionally favourites only |
| Query | `outfit(id)` | One outfit with items and wears |
| Query | `wearHistory(limit)` | Most recent wears |
| Query | `wardrobeStats` | Counts from the `WardrobeStats` view |
| Query | `unwornItems` | Items from the `UnwornItems` view |
| Query | `myDailyLooks(limit)` | My Daily Looks (signed images) |
| Query | `dailyLook(id)` | One Daily Look |
| Mutation | `setFavorite(outfitId, isFavorite)` | Favourite / unfavourite |
| Mutation | `logWear(outfitId, wornOn?, note?)` | "I wore this" |
| Mutation | `removeWear(id)` | Remove a wear (and its Daily Look) |
| Mutation | `updateDailyLook(id, caption)` | Edit or clear the caption |
| Mutation | `deleteDailyLook(id)` | Delete a look and its wear |

**GraphQL share:** 12 of 37 operations = **32%** (requirement: at least 25%). The full schema is in [server/src/schema.gql](server/src/schema.gql).

---

## Database schema

PostgreSQL, managed by Prisma migrations in [server/prisma/migrations](server/prisma/migrations). All user data is deleted in cascade with its user.

| Table | Purpose | Key columns and relations |
|---|---|---|
| `User` | Accounts | `email` (unique), `passwordHash` (null = Google-only), `googleId` (unique), `avatarUrl`, `preferredStyles[]`, `favoriteColors[]` |
| `ClothingItem` | Wardrobe items | `userId` → User, `name`, `category` (enum), `styles[]`, `colors[]`, `seasons[]`, `imageUrl` (null = needs photo), `wearCount`, `lastWornAt` |
| `Outfit` | Saved outfits | `userId` → User, `name`, `occasion`, `isFavorite`, `coverImagePublicId` (private Cloudinary image) |
| `OutfitClothingItem` | Outfit ↔ item (many-to-many) | composite key (`outfitId`, `clothingItemId`) |
| `OutfitWear` | "I wore this outfit on day X" | `outfitId`, `userId`, `wornOn` (date), `note`; unique (`outfitId`, `wornOn`) |
| `OutfitPost` | Daily Look (private selfie) | `userId`, `outfitId`, `wearId` (unique), `imagePublicId`, `caption`, `postedOn`; unique (`userId`, `postedOn`) |
| `PostItem` | Items seen in a Daily Look | (`postId`, `clothingItemId`), `confidence` 0–1 |
| `Feedback` | Like/dislike of an outfit (reserved for recommendations) | unique (`userId`, `outfitId`) |

Enums: `Category`, `Style`, `Color`, `Season`, `PostVisibility`.

### Business logic in the database

**CHECK constraints**

| Constraint | Rule |
|---|---|
| `ClothingItem_name_not_blank`, `Outfit_name_not_blank` | Names contain a non-space character |
| `ClothingItem_colors_not_empty` | At least one colour |
| `ClothingItem_imageUrl_not_blank` | Photo URL is NULL or a real value |
| `OutfitWear_wornOn_not_future` | A wear can't be in the future (1 day tolerance for time zones) |
| `OutfitPost_caption_length` | Caption ≤ 300 characters |
| `OutfitPost_visibility_private_only` | Daily Looks are private (sharing not built yet) |
| `PostItem_confidence_range` | Confidence between 0 and 1 |
| `User_has_login_method` | Every user has a password or a Google account |
| `User_googleId_not_blank` | Google id is NULL or a real value |

**Triggers** (errors carry a custom SQLSTATE that the API turns into a friendly 400)

| Code | Trigger | Meaning |
|---|---|---|
| ST001 | `OutfitClothingItem_check_owner` | An outfit can only contain its owner's items |
| ST002 | `OutfitClothingItem_check_limit` | An outfit has at most 10 items |
| ST003 | `OutfitWear_check_owner` | You can only log wears for your own outfits |
| ST004 | `OutfitPost_check_owner`, `PostItem_check_owner` | A Daily Look's outfit, wear and items belong to its user |
| ST005 | `OutfitPost_check_owner` | A Daily Look's wear belongs to its outfit |

Other triggers: `OutfitWear_recalc_items` and `OutfitClothingItem_recalc_wears` keep `ClothingItem.wearCount` / `lastWornAt` up to date; `OutfitPost_delete_wear` removes the wear when its Daily Look is deleted; `*_set_updated_at` maintain `updatedAt`.

**Views:** `WardrobeStats` (per-user counts: items per category, outfits, favourites, wears, items without photo) and `UnwornItems` (items with `wearCount = 0`). Both feed the Insights page through GraphQL.

**Function:** `surprise_outfit(user_id, season?)` returns random item ids (outerwear?, top, bottom, footwear?) using `styled_random_item`; empty when the user lacks a top or a bottom. Used by `GET /api/outfits/surprise`.

**Indexes:** unique `User.email`, `User.googleId`, (`OutfitWear.outfitId`, `wornOn`), (`OutfitPost.userId`, `postedOn`), `OutfitPost.wearId`; B-tree on every `userId` and (`ClothingItem.userId`, `category`); **GIN** on `ClothingItem.styles`, `colors`, `seasons` (array filters).

---

## Security

- **JWT:** every private route uses `JwtAuthGuard` (REST) or `GqlAuthGuard` (GraphQL); tokens last 7 days. Every query is scoped to the logged-in user, and the database triggers enforce ownership again.
- **Passwords:** bcrypt hashes; never returned by the API.
- **Sign in with Google:** ID tokens verified on the server (see below).
- **helmet:** secure HTTP headers on every response (CSP, HSTS, nosniff, frame protection, no `X-Powered-By`). The CSP is relaxed only on the Swagger and Apollo Sandbox pages.
- **Rate limiting (@nestjs/throttler):** 100 requests/minute per IP everywhere (REST and GraphQL), 5/minute on login, register and Google sign-in. 429 responses carry `Retry-After`.
- **AI rate limit:** `AI_RATE_LIMIT_PER_HOUR` (default 20) AI requests per user per hour.
- **Photo privacy:** private photos are decoded and re-encoded with all EXIF metadata (including GPS) removed.
- **Validation:** every body, query and argument is validated with the shared Zod schemas (400 with field errors); NUL characters are rejected.
- **Private images:** Daily Look selfies and outfit covers are authenticated Cloudinary images, served only through **signed links that expire after 15 minutes**.
- **GraphQL depth limit:** queries nested deeper than 6 levels are rejected before any resolver runs.
- **Errors:** one global exception filter returns clean JSON; internal errors, provider errors and secrets never reach the client.
- **CORS:** limited to `CLIENT_URL` in production.

---

## Sign in with Google

OpenID Connect with Google Identity Services, keeping our own JWT:

1. The client shows Google's official button (`VITE_GOOGLE_CLIENT_ID`). The user picks an account and Google gives the browser an **ID token** (a JWT signed by Google).
2. The client sends it to `POST /api/auth/google { credential }`.
3. The server verifies it with `google-auth-library` (`GOOGLE_CLIENT_ID`): **signature** (Google's public keys), **audience** (our client ID), **issuer** (`accounts.google.com`), **expiry**, and requires `email_verified`.
4. It finds or creates the user and returns **our own JWT** `{ token, user }`, exactly like `/api/auth/login`, so guards, GraphQL and AI work unchanged.

**Account linking:**
- Known Google account (`googleId`) → log in.
- Unknown Google account but an existing user with the same email → linked **only when Google is the authority for the address** (`@gmail.com` or a Google Workspace domain); otherwise 409 "log in with your password".
- Otherwise a new user without a password is created.
- Password login on a Google-only account answers 401 "This account uses Google sign-in".

---

## Third-party libraries

### Server

| Library | Why |
|---|---|
| `@nestjs/*` (core, common, platform-express) | Modular framework: modules, DI, controllers, guards, pipes, filters |
| `@nestjs/graphql`, `@nestjs/apollo`, `@apollo/server`, `graphql` | Code-first GraphQL API and Apollo Sandbox |
| `dataloader` | Batches GraphQL lookups (avoids N+1 queries) |
| `@nestjs/swagger` | OpenAPI docs and Swagger UI at `/api/docs` |
| `@nestjs/throttler` | Rate limiting |
| `helmet` | Secure HTTP headers |
| `prisma`, `@prisma/client`, `@prisma/adapter-pg`, `pg` | ORM, migrations and the PostgreSQL driver |
| `zod`, `@styled/shared` | Request validation with the shared schemas |
| `jsonwebtoken` | Sign and verify our JWTs |
| `bcryptjs` | Password hashing |
| `google-auth-library` | Verify Google ID tokens |
| `@anthropic-ai/sdk` | Claude API (AI Stylist) |
| `cloudinary` | Image storage, private images and signed URLs |
| `multer` | Multipart file uploads |
| `sharp` | Checks private photos are real images, strips EXIF metadata (GPS), resizes to 1568 px before Claude/Cloudinary |
| `dotenv` | Loads `.env` |

### Client

| Library | Why |
|---|---|
| `react`, `react-dom` | UI |
| `react-router` | Routing, protected routes, lazy pages |
| `@reduxjs/toolkit`, `react-redux` | Global state (auth, outfit cart, UI) and RTK Query for all server data |
| `react-hook-form`, `@hookform/resolvers` | Forms validated with the shared Zod schemas |
| `zod`, `@styled/shared` | Form validation and response validation |
| `tailwindcss`, `@tailwindcss/vite` | Styling with design tokens |
| `lucide-react` | Icons |
| Google Identity Services (script) | Official "Sign in with Google" button (loaded only on login/register) |

Tooling: TypeScript, Vite, ESLint, Nest CLI, npm workspaces.

---

## Walkthroughs

Detailed explanations of each part, with the real code:

- [docs/database-walkthrough.md](docs/database-walkthrough.md): schema, constraints, triggers, views, functions
- [docs/graphql-walkthrough.md](docs/graphql-walkthrough.md): the GraphQL API (code-first, auth, DataLoaders, errors)
- [docs/ai-stylist-walkthrough.md](docs/ai-stylist-walkthrough.md): the AI features and their costs
- [docs/redux-walkthrough.md](docs/redux-walkthrough.md): Redux Toolkit, RTK Query, error boundaries
