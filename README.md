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
- Register with name, email, and password (minimum 8 characters).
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
- Installable PWA with a service worker; opt-in Web Push for post interest, private messages/post-related responses, and a one-day fishing-trip reminder.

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
   VITE_VAPID_PUBLIC_KEY=your-public-vapid-key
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
   - A `fishing_timezone` on posts so scheduled reminders use the post author's local trip time
   - Database-enforced content bounds, per-sender message throttles, monotonic read receipts, and an authenticated self-delete function
   - Owner-scoped push subscriptions/preferences, a private push-delivery outbox, database event triggers, and a five-minute scheduled Edge Function invocation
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

   6. **Configure Web Push delivery**

      Web Push needs a VAPID key pair and a deployed Supabase Edge Function. Generate a key pair on a trusted local machine (never in browser code):

      ```sh
      npx web-push generate-vapid-keys
      ```

      - Put **only** the public key in `VITE_VAPID_PUBLIC_KEY` for the Vite build.
      - Store `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (for example `mailto:admin@example.com`), and a random `PUSH_HOOK_SECRET` as Supabase Edge Function secrets. Do not prefix private secrets with `VITE_` or commit them.
       - Deploy `supabase/functions/push-dispatch` with the Supabase CLI. The function config intentionally disables platform JWT verification and instead checks the separate random hook secret on every request. Set the function secrets using the CLI secret store, not source files:

          ```sh
          supabase functions deploy push-dispatch --project-ref <project-ref>
          supabase secrets set --project-ref <project-ref> VAPID_PUBLIC_KEY=<public-key> VAPID_PRIVATE_KEY=<private-key> VAPID_SUBJECT=mailto:admin@example.com PUSH_HOOK_SECRET=<random-secret>
          ```

       - In Supabase Vault, create secrets named `tideline_push_function_url` with value `https://<project-ref>.supabase.co/functions/v1/push-dispatch`, and `tideline_push_hook_secret` with the same random hook secret. The database invokes this function through `pg_net`; a five-minute `pg_cron` job retries queued events and creates reminders. Store the public VAPID key as `VITE_VAPID_PUBLIC_KEY` in the frontend build environment only.
      - Apply `supabase/schema.sql` after Vault and Edge Function secrets are set. It creates private subscription/preferences tables, RLS, event triggers, the outbox, and the schedule. Back up the database first and verify on staging.
      - Rebuild/redeploy the frontend with the public VAPID key. In Profile → Notification settings, each user must explicitly choose **Enable Notifications** on each device. Browser permission is not requested before that click.

      Database-triggered events use the existing deduplicated interest notification, generic private-message previews, and a 24-hour trip reminder for the post owner or users who marked interest. New posts capture the author's timezone when date/time is saved; legacy posts without a timezone use the subscriber's saved browser timezone. Push payloads avoid message text and precise fishing locations. Expired (404/410) subscriptions are removed; transient failures are retried per device without resending to devices that already received the event.

      iOS/iPadOS Web Push is supported only for web apps added to the Home Screen and opened as installed apps (iOS/iPadOS 16.4+). Use Safari Share → Add to Home Screen first. Android and desktop support depends on browser/platform settings and HTTPS. Push delivery cannot be tested from this repository alone: configure real VAPID keys and a staging Supabase project, then test on physical Android, desktop Chrome/Firefox/Edge, and an installed iOS app where available.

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
- **Push privacy:** subscriptions and preferences are RLS-scoped to their authenticated owner. VAPID private keys and the service-role key remain server-side; the database outbox has no client access. Edge Function calls require a separate Vault-backed secret.
- **Storage limits:** the `avatars` bucket enforces PNG/JPEG/WebP and a 2 MB cap at the storage layer, in addition to client checks.
- **Search safety:** user search input is length-capped, stripped of filter metacharacters, and quoted before being used in PostgREST `or` filters.
- **Content-Security-Policy:** production builds (`npm run build`) inject a CSP meta tag that only allows the configured Supabase project, Photon, and Google Fonts. The dev server is left unrestricted so Vite HMR still works.
- **RLS:** all tables have Row Level Security; messages are readable only by their sender/receiver, posts/interests are readable by authenticated users, and profile/notification writes are scoped to the owner.
- **Account deletion:** the Profile page can remove the signed-in user's avatar objects, then calls a database function that deletes only that user's Auth record; foreign-key cascades remove associated profile, post, interest, notification, and message rows. Apply the latest schema before deploying this UI.
- **Location privacy:** profile locations and fishing-post locations are visible to signed-in community members. The GPS control requires browser permission, sends coordinates to Photon for reverse geocoding, and no longer falls back to saving raw coordinates if geocoding fails.
- **Rate/size safeguards:** message inserts are limited to 20 per minute and 200 per day per sender by a database trigger; post/profile/message content sizes are checked in the database, not just in React.
- **Production transport:** production builds require an HTTPS Supabase URL. Vercel responses add HSTS, frame restrictions, and other security headers. The development server remains LAN-accessible for existing local testing; do not expose it on untrusted networks.
- **PWA:** `/manifest.webmanifest` and `/sw.js` provide install metadata and background notification handling. The service worker only accepts same-origin notification click targets.

Required deployment checks before treating production as verified:

- Apply and verify `supabase/schema.sql` in the intended Supabase project; this repository cannot confirm the live project's effective policies.
- Set a minimum 8-character password policy and enable leaked-password protection in Supabase Dashboard → Authentication → Policies. Client checks alone are not authoritative.
- Configure Supabase Auth rate limits, email confirmation, allowed redirect URLs, and production site URL in the Dashboard.
- Review retention/legal obligations and any required record retention before enabling deletion in production; deletion removes the user's app content and chat rows.
- Keep `VITE_SUPABASE_ANON_KEY` public (it is designed to be), but never ship a `service_role` key to the client.

## Notes

- The app expects the environment variables above at build time (Vite exposes `VITE_*` variables to the client).
- `.env` is gitignored; do not commit real keys.
- Geocoding uses the free public Photon API and results are cached client-side to reduce requests.
