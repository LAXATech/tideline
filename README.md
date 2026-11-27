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
- Each notification carries a `type` (currently `interest`) so future kinds can be styled differently.

### 1-to-1 Private Chat
- Conversation list derived from messages, grouped by peer, with last message, related post title, and sorting by recency.
- Unread badges: per-conversation count in the sidebar plus a total badge on the Chat tab (desktop and mobile).
- Read receipts on your own messages: `sent` (✓) → `delivered` (✓✓, the receiver's client picked it up) → `seen` (colored ✓✓, the receiver opened the chat), synced live via Realtime.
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
- **Security**: Row Level Security on all tables, column-level privileges that keep email addresses private, server-side notification creation (clients cannot forge or spam notifications), image-only and 2 MB-limited avatar uploads, quoted search filters, and messages readable only by sender/receiver. Message receipts are write-once from the receiver's side: only `status`/`read_at` are grantable, only the receiver's role passes RLS, and a status check constraint plus a trigger keep `read_at` consistent. Production builds also inject a Content-Security-Policy.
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
   - Row Level Security policies and column-level privileges for every table
   - The public `avatars` storage bucket (PNG/JPEG/WebP, max 2 MB) and its policies
   - Server-side notification generation and Realtime publication for posts, interests, notifications, and messages
   - Message delivery receipts (`messages.status`, `messages.read_at`) with the receiver-only update policy
   - A profile backfill for users created before the schema was applied

   > Already have a project? Re-run the latest `supabase/schema.sql`. It is idempotent and will apply the security fixes (email privacy, notification lockdown, storage limits) and any newer columns such as the message receipt fields.
   >
   > **Order matters:** the frontend reads `messages.status`/`read_at` and `notifications.type`, so run `supabase/schema.sql` in the SQL Editor **before** deploying a build that expects those columns.

4. **Start the app**
   ```bash
   npm run dev
   ```
   The Vite config sets `host: true`, so the dev server is reachable on localhost and your local Wi-Fi at `http://localhost:5173`.

5. **Optional auth note**

   By default Supabase requires email confirmation. Either confirm the signup email, or disable **Confirm email** under Supabase Dashboard → Authentication → Providers → Email for quicker local testing.

## Deploy on Vercel

1. Import the repo in Vercel. The Vite preset is detected automatically (build `npm run build`, output `dist`).
2. Open **Project Settings → Environment Variables** and add:
   - `VITE_SUPABASE_URL` — your project URL, e.g. `https://abcdefghijkl.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` — your publishable/anon key from Supabase → Project Settings → API
   - Enable both for **Production** and **Preview**.
3. **Redeploy** after adding or changing the variables. Vite inlines `VITE_*` values at build time, so saving them in Vercel is not enough — you must trigger a new deployment.
4. In Supabase → **Authentication → URL Configuration**, set **Site URL** to your Vercel domain and add the same domain to **Redirect URLs** (needed for confirmation emails and password recovery links).

If the deployed app says **"Configuration required"**, the build still contains the example placeholder or the variables were not available to the build. Correct the values in Vercel and redeploy. Builds also fail intentionally when these variables are missing or contain the example placeholders, so a broken deployment cannot be published.

> `your-project-ref.supabase.co` / `ERR_NAME_NOT_RESOLVED` in the browser console means `VITE_SUPABASE_URL` is still the example value, not your real project URL.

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

## Security

- **Email privacy:** `profiles` uses column-level grants, so authenticated users can read `id`, `name`, `avatar_url`, `bio`, `location`, and `created_at` but never another user's email. Users can only update safe fields; `email`, `id`, and `created_at` are protected.
- **Notification integrity:** clients have no `INSERT` privilege on `notifications`; interest notifications are created by a `SECURITY DEFINER` trigger, with a one-per-day dedupe.
- **Storage limits:** the `avatars` bucket enforces PNG/JPEG/WebP and a 2 MB cap at the storage layer, in addition to client checks.
- **Search safety:** user search input is length-capped, stripped of filter metacharacters, and quoted before being used in PostgREST `or` filters.
- **Content-Security-Policy:** production builds (`npm run build`) inject a CSP meta tag that only allows the configured Supabase project, Photon, and Google Fonts. The dev server is left unrestricted so Vite HMR still works.
- **RLS:** all tables have Row Level Security; messages are readable only by their sender/receiver, posts/interests are readable by authenticated users, and profile/notification writes are scoped to the owner.

Recommended additional hardening for a public deployment:

- Set a stronger password policy in Supabase Dashboard → Authentication → Policies (for example, minimum 8 characters and leaked-password protection).
- Add rate limiting for chat/notification-adjacent actions at the edge if abuse becomes a concern.
- Keep `VITE_SUPABASE_ANON_KEY` public (it is designed to be), but never ship a `service_role` key to the client.

## Notes

- The app expects the environment variables above at build time (Vite exposes `VITE_*` variables to the client).
- `.env` is gitignored; do not commit real keys.
- Geocoding uses the free public Photon API and results are cached client-side to reduce requests.
