# Tideline

A minimal beach-inspired fishing community web app built with React, TypeScript, Vite, and Supabase.

## Features

- **Authentication:** Simple registration (name, email, password) and login via Supabase Auth with persistent sessions.
- **Fishing Community Feed:** Browse trip posts prioritized by your location and recency, mark interest, view interested anglers, and search with nearby-location fallback via OpenStreetMap Photon.
- **Create, Edit & Delete Posts:** Share fishing trips with title, place autocomplete location, date, time, and description.
- **1-to-1 Private Chat:** Real-time messaging powered by Supabase Realtime, with location sharing and contact info sharing.
- **Profile & My Posts:** Manage profile picture (Supabase Storage), location, bio, password, and your own posts (`Upcoming` / `Completed` status).

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Create a `.env` file from `.env.example` and add your Supabase project credentials:
   ```bash
   cp .env.example .env
   ```

3. Run [`supabase/schema.sql`](supabase/schema.sql) in your Supabase Dashboard **SQL Editor** to create tables, triggers, indexes, RLS policies, storage bucket, and Realtime publication.

4. Start the development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Vite dev server (accessible on localhost and local Wi-Fi)
- `npm run typecheck` — Run TypeScript type checking (`tsc --noEmit`)
- `npm run build` — Build production bundle into `dist/`
- `npm run preview` — Preview production build locally
