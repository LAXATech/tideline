# Tideline

Tideline is a beach-inspired fishing community web app. Anglers can share fishing trips, discover nearby trips ranked by location and recency, mark interest, and chat privately with other anglers in real time.

It is a single-page app built with **React 19**, **TypeScript**, **Vite**, and **Supabase** (Auth, Postgres, Storage, Realtime). Styling is plain CSS with design tokens and Google Fonts; there is no UI framework or router, the app uses tab state for Feed, Chat, and Profile.

## What's Inside

| Layer | Technology |
| --- | --- |
| UI | React 19, TypeScript, Lucide icons |
| Build | Vite 6 (`@vitejs/plugin-react`) |
| Backend | Supabase (Postgres, Auth, Storage, Realtime) |
| Geocoding | OpenStreetMap Photon (`photon.komoot.io`) |
| Styling | `src/styles/tokens.css`, `src/styles/app.css` |

## Features Implemented

### Authentication
- Register with name, email, and password (minimum 6 characters).
- Login/logout with persistent sessions via Supabase Auth.
- Friendly errors for unconfirmed email and invalid credentials.
- Change password from the Profile page.

### Fishing Community Feed
- Browse trip posts with author, relative posted time, trip date/time, and description.
- **Location-aware ranking**: posts are grouped into local, regional, and other tiers, then sorted newest-first within each tier (`src/lib/feedRanking.ts`).
- **Nearby matching**: geocodes user and post locations (with in-memory + `localStorage` cache and request deduplication) and uses haversine distance (local within 35 km, regional within 150 km). Shows a "Local" badge and distance where available.
- **Search** by title, location, or description, with a nearby-location fallback: if there are few exact matches, it geocodes the query and returns posts within 300 km, then falls back to token/region matching. Debounced input and a search result notice.
- Pagination ("load more" with a visible limit and server-side `range`) and a realtime "New fishing posts available" refresh button.
- Mark/unmark interest on a post, see the interested count, and open a post detail modal listing interested anglers.
- Empty, loading, and error states with retry.

### Posts (Create, Read, Update, Delete)
- Create a post with title, autocomplete location, fishing date, time, and description.
- Autocomplete locations using OpenStreetMap Photon (`LocationAutocompleteInput`).
- Edit or delete your own posts (ownership enforced in the UI and by RLS).
- Automatic trip status: `Upcoming` or `Completed` based on date and time.
- Human-friendly date/time formatting and relative timestamps (`src/constants.ts`).

### Notifications
- In-app notification bell with unread badge.
- Realtime inserts for your own notifications (`notifications` table filtered by `user_id`).
- Mark a single notification read (and jump to its post) or mark all as read.

### 1-to-1 Private Chat
- Conversation list derived from messages, grouped by peer, with last message, related post title, and sorting by recency.
- Realtime incoming messages via Supabase Realtime (filtered per user).
- Send text messages, share a location, or share contact info (typed message kinds: `text`, `location_share`, `contact_share`).
- Optional relation to a post, so a chat can be started from a trip.
- Mobile-friendly thread view with a back button.

### Profile & My Posts
- Profile card with avatar, bio, location, and join date.
- Upload/change profile picture to the public `avatars` Supabase Storage bucket (per-user folder).
- Edit name, bio, and location (with location autocomplete).
- Change password with confirmation.
- "My Posts" list with `Upcoming` / `Completed` status and delete action.

### UX & Engineering
- Responsive layout with desktop and mobile navigation, mobile create button, and safe-area viewport support.
- Lazy-loaded heavy components (`Suspense` + `lazy`) and Vite manual vendor chunks (`react`, `supabase`, `lucide`).
- Accessible dialogs (`role="dialog"`, `aria-modal`, labels) and ARIA labels on icon buttons.
- **Security**: Row Level Security on all tables, users can only read/modify their own rows where appropriate, avatar storage policies scoped to the user's folder, and messages are readable only by sender/receiver.
- Realtime subscriptions are scoped per user to avoid broadcast storms.

## Prerequisites

- Node.js 18+ and npm
- A free [Supabase](https://supabase.com) project

## Setup

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**

   Create `.env` from the example and fill in your Supabase project values (Dashboard → Project Settings → API):
   ```bash
   cp .env.example .env
   ```
   ```env
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-supabase-publishable-or-anon-key
   ```

3. **Create the database schema**

   Open your Supabase Dashboard → **SQL Editor**, paste the contents of [`supabase/schema.sql`](supabase/schema.sql), and run it. This creates:
   - `profiles`, `posts`, `post_interests`, `notifications`, and `messages` tables
   - Triggers (auto-create profile on signup, `updated_at` maintenance)
   - Indexes (including `pg_trgm` indexes for search)
   - Row Level Security policies for every table
   - The public `avatars` storage bucket and its policies
   - Realtime publication for posts, interests, notifications, and messages

4. **Start the app**
   ```bash
   npm run dev
   ```
   The Vite config sets `host: true`, so the dev server is reachable on localhost and your local Wi-Fi at `http://localhost:5173`.

5. **Optional auth note**

   By default Supabase requires email confirmation. Either confirm the signup email, or disable **Confirm email** under Supabase Dashboard → Authentication → Providers → Email for quicker local testing.

## Scripts

- `npm run dev` — start the Vite dev server
- `npm run typecheck` — run TypeScript type checking (`tsc --noEmit`)
- `npm run build` — build the production bundle into `dist/`
- `npm run preview` — preview the production build locally

## Project Structure

```
.
├── index.html
├── supabase/
│   └── schema.sql              # Tables, triggers, indexes, RLS, storage, realtime
├── src/
│   ├── App.tsx                 # App shell, auth gate, feed, notifications, realtime
│   ├── main.tsx
│   ├── types.ts                # Shared domain types
│   ├── constants.ts            # Date/time/status/initials helpers
│   ├── components/
│   │   ├── AuthModal.tsx
│   │   ├── Avatar.tsx
│   │   ├── ChatWorkspace.tsx
│   │   ├── LocationAutocompleteInput.tsx
│   │   ├── PostComposerModal.tsx
│   │   ├── PostDetailModal.tsx
│   │   └── ProfilePage.tsx
│   ├── lib/
│   │   ├── feedRanking.ts      # Geocoding, haversine, feed ranking, search scoring
│   │   └── supabase.ts         # Supabase client
│   └── styles/
│       ├── app.css
│       └── tokens.css
└── vite.config.ts
```

## Notes

- The app expects the environment variables above at build time (Vite exposes `VITE_*` variables to the client).
- `.env` is gitignored; do not commit real keys.
- Geocoding uses the free public Photon API and results are cached client-side to reduce requests.
