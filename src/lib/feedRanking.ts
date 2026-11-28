import type { FishingPost } from '../types';

export interface GeoPoint {
  lat: number;
  lng: number;
}

const GEO_CACHE_KEY = 'tideline_geo_cache_v1';
const MAX_GEO_CACHE = 200;
const memoryGeoCache = new Map<string, GeoPoint | null>();
const inflightGeocode = new Map<string, Promise<GeoPoint | null>>();

function readStoredGeoCache(): Record<string, GeoPoint> {
  try {
    const raw = localStorage.getItem(GEO_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, GeoPoint>) : {};
  } catch {
    return {};
  }
}

function writeStoredGeoCache(key: string, point: GeoPoint) {
  try {
    const current = readStoredGeoCache();
    const keys = Object.keys(current);
    if (keys.length >= MAX_GEO_CACHE) {
      delete current[keys[0]];
    }
    current[key] = point;
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
}

export function clearGeoCache(): void {
  memoryGeoCache.clear();
  try {
    localStorage.removeItem(GEO_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getCachedGeoPoint(place: string): GeoPoint | undefined {
  const key = place.trim().toLowerCase();
  if (!key) return undefined;
  if (memoryGeoCache.has(key)) {
    const val = memoryGeoCache.get(key);
    return val ?? undefined;
  }
  const stored = readStoredGeoCache();
  if (stored[key]) {
    memoryGeoCache.set(key, stored[key]);
    return stored[key];
  }
  return undefined;
}

export async function geocodePlace(place: string): Promise<GeoPoint | null> {
  const clean = place.trim();
  if (clean.length < 2) return null;

  const key = clean.toLowerCase();
  if (memoryGeoCache.has(key)) {
    return memoryGeoCache.get(key) ?? null;
  }

  const stored = readStoredGeoCache();
  if (stored[key]) {
    memoryGeoCache.set(key, stored[key]);
    return stored[key];
  }

  const existing = inflightGeocode.get(key);
  if (existing) return existing;

  const req = (async () => {
    try {
      const res = await fetch(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(clean)}&limit=1`
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        features?: Array<{ geometry?: { coordinates?: [number, number] } }>;
      };
      const coords = json.features?.[0]?.geometry?.coordinates;
      if (!coords || coords.length < 2) {
        memoryGeoCache.set(key, null);
        return null;
      }
      const point: GeoPoint = {
        lng: Number(coords[0]),
        lat: Number(coords[1]),
      };
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) {
        memoryGeoCache.set(key, null);
        return null;
      }
      memoryGeoCache.set(key, point);
      writeStoredGeoCache(key, point);
      return point;
    } catch {
      return null;
    } finally {
      inflightGeocode.delete(key);
    }
  })();

  inflightGeocode.set(key, req);
  return req;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const GENERIC_TOKENS = new Set([
  'road',
  'rd',
  'street',
  'st',
  'ave',
  'avenue',
  'beach',
  'pier',
  'wharf',
  'harbor',
  'lake',
  'river',
  'bay',
  'india',
  'united',
  'states',
  'usa',
  'uk',
  'ca',
  'the',
  'and',
  'near',
]);

export function extractLocationParts(place: string): {
  localTokens: string[];
  regionTokens: string[];
} {
  const segments = place
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const localSource = segments.slice(0, Math.max(1, segments.length - 2)).join(' ');
  const regionSource = segments.slice(Math.max(1, segments.length - 2)).join(' ');

  const tokenize = (str: string) =>
    Array.from(
      new Set(
        str
          .split(/[\s\-/]+/)
          .map((t) => t.replace(/[^a-z0-9]/g, ''))
          .filter((t) => t.length >= 3 && !GENERIC_TOKENS.has(t))
      )
    );

  return {
    localTokens: tokenize(localSource),
    regionTokens: tokenize(regionSource),
  };
}

export interface RankedFeedItem {
  post: FishingPost;
  isLocal: boolean;
  distanceKm: number | null;
}

/**
 * Ranks feed posts by:
 * 1) Preference for posts matching or near the user's location (Tier 0 local, Tier 1 regional, Tier 2 other)
 * 2) Most recently uploaded posts (created_at descending) within each tier
 */
export function rankFeedPosts(
  posts: FishingPost[],
  userLocation: string,
  coordsMap: Record<string, GeoPoint>
): RankedFeedItem[] {
  const cleanUserLoc = userLocation.trim().toLowerCase();
  const userParts = cleanUserLoc ? extractLocationParts(cleanUserLoc) : { localTokens: [], regionTokens: [] };
  const userPoint = cleanUserLoc ? coordsMap[cleanUserLoc] : undefined;

  const scored = posts.map((post) => {
    const postLoc = post.location.trim().toLowerCase();
    const postPoint = postLoc ? coordsMap[postLoc] : undefined;
    const distanceKm =
      userPoint && postPoint ? Math.round(haversineKm(userPoint, postPoint) * 10) / 10 : null;

    let tier = 2;
    let isLocal = false;

    if (cleanUserLoc) {
      const postParts = extractLocationParts(postLoc);
      const hasLocalTokenMatch =
        userParts.localTokens.some(
          (tok) => postLoc.includes(tok) || postParts.localTokens.includes(tok)
        ) ||
        (cleanUserLoc.length >= 4 && (postLoc.includes(cleanUserLoc) || cleanUserLoc.includes(postLoc)));

      const hasRegionMatch = userParts.regionTokens.some(
        (tok) => postLoc.includes(tok) || postParts.regionTokens.includes(tok)
      );

      if (hasLocalTokenMatch || (distanceKm !== null && distanceKm <= 35)) {
        tier = 0;
        isLocal = true;
      } else if (hasRegionMatch || (distanceKm !== null && distanceKm <= 150)) {
        tier = 1;
      }
    }

    return {
      post,
      tier,
      isLocal,
      distanceKm,
      createdAtMs: new Date(post.createdAt).getTime(),
    };
  });

  scored.sort((a, b) => {
    if (a.tier !== b.tier) return a.tier - b.tier;
    return b.createdAtMs - a.createdAtMs;
  });

  return scored.map(({ post, isLocal, distanceKm }) => ({
    post,
    isLocal,
    distanceKm,
  }));
}

export function computeTokenSimilarityScore(query: string, post: FishingPost): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;

  const title = post.title.toLowerCase();
  const loc = post.location.toLowerCase();
  const desc = post.description.toLowerCase();

  let score = 0;
  if (loc.includes(q)) score += 100;
  if (title.includes(q)) score += 70;
  if (desc.includes(q)) score += 30;

  const tokens = q
    .split(/[\s,\-/]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);

  for (const tok of tokens) {
    if (loc.includes(tok)) score += 30;
    if (title.includes(tok)) score += 20;
    if (desc.includes(tok)) score += 10;
  }

  return score;
}
