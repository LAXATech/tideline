import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Session } from '@supabase/supabase-js';
import {
  Anchor,
  Bell,
  Calendar,
  Edit3,
  Eye,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  Waves,
  X,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { Avatar } from './components/Avatar';
import { NotificationsModal } from './components/NotificationsModal';
import { formatRelativeTime, formatTripDateTime } from './constants';
import { toSafeErrorMessage } from './lib/errors';
import {
  GeoPoint,
  RankedFeedItem,
  clearGeoCache,
  computeTokenSimilarityScore,
  extractLocationParts,
  geocodePlace,
  getCachedGeoPoint,
  haversineKm,
  rankFeedPosts,
} from './lib/feedRanking';
import { getAvatarColor, supabase } from './lib/supabase';
import { validatePasswordStrength } from './lib/validation';
import {
  AppNotification,
  ChatMessage,
  ChatPeer,
  ConversationSummary,
  FishingPost,
  UserProfile,
} from './types';

const ChatWorkspace = lazy(() =>
  import('./components/ChatWorkspace').then((m) => ({ default: m.ChatWorkspace }))
);
const PostComposerModal = lazy(() =>
  import('./components/PostComposerModal').then((m) => ({ default: m.PostComposerModal }))
);
const PostDetailModal = lazy(() =>
  import('./components/PostDetailModal').then((m) => ({ default: m.PostDetailModal }))
);
const ProfilePage = lazy(() =>
  import('./components/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);

const FEED_PAGE_SIZE = 15;
const FEED_RANK_WINDOW = 45;
const INITIAL_MESSAGES_LIMIT = 150;
const MAX_SEARCH_LENGTH = 80;

type Tab = 'feed' | 'chat' | 'profile';

interface NavHistoryState {
  tidelineNav: true;
  tab: Tab;
  viewingProfileId: string | null;
  mobileChatThreadOpen: boolean;
  peerId: string | null;
}

// PostgREST `or` filters are a mini-language, so user input must be normalized
// and quoted before interpolation to avoid injecting extra filter clauses.
function sanitizeSearchTerm(value: string): string {
  return value
    .replace(/[%_,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_SEARCH_LENGTH);
}

function quotePostgrestValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [mobileChatThreadOpen, setMobileChatThreadOpen] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [posts, setPosts] = useState<FishingPost[]>([]);
  const [searchRankedPosts, setSearchRankedPosts] = useState<RankedFeedItem[] | null>(null);
  const [searchNotice, setSearchNotice] = useState('');
  const [coordsByLocation, setCoordsByLocation] = useState<Record<string, GeoPoint>>({});
  const [visibleLimit, setVisibleLimit] = useState(FEED_PAGE_SIZE);
  const [hasMoreServerPosts, setHasMoreServerPosts] = useState(false);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [hasNewPosts, setHasNewPosts] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [peerProfiles, setPeerProfiles] = useState<Record<string, ChatPeer>>({});
  const peerProfilesRef = useRef<Record<string, ChatPeer>>({});
  const [activePeer, setActivePeer] = useState<ChatPeer | null>(null);
  const [activeRelatedPostTitle, setActiveRelatedPostTitle] = useState<string | null>(null);
  const [activeRelatedPostId, setActiveRelatedPostId] = useState<string | null>(null);
  const [viewingProfileId, setViewingProfileId] = useState<string | null>(null);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryError, setRecoveryError] = useState('');
  const [savingRecovery, setSavingRecovery] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [feedError, setFeedError] = useState('');

  const [showPostModal, setShowPostModal] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [editingPost, setEditingPost] = useState<FishingPost | null>(null);
  const [detailPostId, setDetailPostId] = useState<string | null>(null);
  const [deletingFeedPost, setDeletingFeedPost] = useState<FishingPost | null>(null);
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [toast, setToast] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? '' : prev));
    }, 3200);
  }, []);

  const navigateTo = useCallback(
    (next: Omit<NavHistoryState, 'tidelineNav'>, options?: { replace?: boolean }) => {
      const current = window.history.state as NavHistoryState | null;
      const isSame =
        current?.tidelineNav === true &&
        current.tab === next.tab &&
        current.viewingProfileId === next.viewingProfileId &&
        current.mobileChatThreadOpen === next.mobileChatThreadOpen &&
        current.peerId === next.peerId;

      setActiveTab(next.tab);
      setViewingProfileId(next.viewingProfileId);
      setMobileChatThreadOpen(next.mobileChatThreadOpen);

      if (!isSame) {
        const nextState: NavHistoryState = { tidelineNav: true, ...next };
        if (options?.replace) {
          window.history.replaceState(nextState, '');
        } else {
          window.history.pushState(nextState, '');
        }
      }
    },
    []
  );

  useEffect(() => {
    const current = window.history.state as NavHistoryState | null;
    if (!current?.tidelineNav) {
      window.history.replaceState(
        {
          tidelineNav: true,
          tab: 'feed',
          viewingProfileId: null,
          mobileChatThreadOpen: false,
          peerId: null,
        } satisfies NavHistoryState,
        ''
      );
    }

    const handlePopState = (event: PopStateEvent) => {
      const state = event.state as NavHistoryState | null;
      if (state?.tidelineNav) {
        setActiveTab(state.tab);
        setViewingProfileId(state.viewingProfileId);
        setMobileChatThreadOpen(state.mobileChatThreadOpen);
        if (state.peerId) {
          const peer = peerProfilesRef.current[state.peerId];
          if (peer) setActivePeer(peer);
        }
      } else {
        setActiveTab('feed');
        setViewingProfileId(null);
        setMobileChatThreadOpen(false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const applySession = useCallback((session: Session | null) => {
    if (!session?.user) {
      setCurrentUser(null);
      setAuthChecked(true);
      return;
    }

    const authUser = session.user;
    const fallbackName =
      (typeof authUser.user_metadata?.name === 'string' && authUser.user_metadata.name.trim()) ||
      authUser.email?.split('@')[0] ||
      'Angler';

    setCurrentUser((prev) =>
      prev && prev.id === authUser.id
        ? prev
        : {
            id: authUser.id,
            name: fallbackName,
            email: authUser.email || '',
            avatarUrl: '',
            bio: '',
            location: '',
            avatarColor: getAvatarColor(authUser.id),
            createdAt: authUser.created_at || new Date().toISOString(),
          }
    );
    setAuthChecked(true);
  }, []);

  useEffect(() => {
    let active = true;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setShowRecoveryModal(true);
      }
      applySession(session);
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active) return;
      applySession(session);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [applySession]);

  const userId = currentUser?.id ?? null;

  const loadProfile = useCallback(async () => {
    if (!userId) return;
    const { data: prof } = await supabase
      .from('profiles')
      .select('id, name, avatar_url, bio, location, created_at')
      .eq('id', userId)
      .maybeSingle();

    if (prof) {
      setCurrentUser((prev) =>
        prev && prev.id === prof.id
          ? {
              id: prof.id,
              name: prof.name,
              email: prev.email,
              avatarUrl: prof.avatar_url || '',
              bio: prof.bio || '',
              location: prof.location || '',
              avatarColor: getAvatarColor(prof.id),
              createdAt: prof.created_at,
            }
          : prev
      );
    }
  }, [userId]);

  useEffect(() => {
    peerProfilesRef.current = peerProfiles;
  }, [peerProfiles]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const mapPostRows = useCallback(
    (rows: any[], uid: string): FishingPost[] =>
      rows.map((row) => {
        const authorProf = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        const authorId = authorProf?.id || row.user_id;
        const interests = Array.isArray(row.post_interests) ? row.post_interests : [];
        return {
          id: row.id,
          userId: row.user_id,
          author: {
            id: authorId,
            name: authorProf?.name || 'Angler',
            avatarColor: getAvatarColor(authorId),
            avatarUrl: authorProf?.avatar_url || '',
          },
          title: row.title,
          location: row.location,
          fishingDate: row.fishing_date,
          fishingTime: row.fishing_time,
          description: row.description,
          interestedCount: interests.length,
          isInterested: interests.some((i: { user_id: string }) => i.user_id === uid),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      }),
    []
  );

  const hydrateLocationCoords = useCallback(async (locations: string[], maxRemoteLookups = 6) => {
    const unique = Array.from(
      new Set(locations.map((l) => l.trim().toLowerCase()).filter((l) => l.length >= 2))
    );
    if (unique.length === 0) return;

    const cachedHits: Record<string, GeoPoint> = {};
    const toFetch: string[] = [];

    for (const loc of unique) {
      const cached = getCachedGeoPoint(loc);
      if (cached) {
        cachedHits[loc] = cached;
      } else if (toFetch.length < maxRemoteLookups) {
        toFetch.push(loc);
      }
    }

    if (Object.keys(cachedHits).length > 0) {
      setCoordsByLocation((prev) => ({ ...prev, ...cachedHits }));
    }

    if (toFetch.length === 0) return;

    const results = await Promise.all(
      toFetch.map(async (loc) => ({ loc, pt: await geocodePlace(loc) }))
    );
    const fetchedMap: Record<string, GeoPoint> = {};
    for (const { loc, pt } of results) {
      if (pt) fetchedMap[loc] = pt;
    }
    if (Object.keys(fetchedMap).length > 0) {
      setCoordsByLocation((prev) => ({ ...prev, ...fetchedMap }));
    }
  }, []);

  const loadPosts = useCallback(async () => {
    if (!userId) return;
    setLoadingPosts(true);
    setFeedError('');
    setHasNewPosts(false);
    setSearchNotice('');

    try {
      if (!debouncedSearch) {
        setSearchRankedPosts(null);
        setVisibleLimit(FEED_PAGE_SIZE);

        const { data, error } = await supabase
          .from('posts')
          .select(
            'id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, profiles:user_id(id, name, avatar_url), post_interests(user_id)'
          )
          .order('created_at', { ascending: false })
          .range(0, FEED_RANK_WINDOW);

        if (error) throw error;

        const rows = data || [];
        setHasMoreServerPosts(rows.length > FEED_RANK_WINDOW);
        const mapped = mapPostRows(rows.slice(0, FEED_RANK_WINDOW), userId);
        setPosts(mapped);

        const locsToResolve = [
          ...(currentUser?.location ? [currentUser.location] : []),
          ...mapped.slice(0, 12).map((p) => p.location),
        ];
        void hydrateLocationCoords(locsToResolve, 6);
        return;
      }

      // Smart Search: 1) Text / token matches on Supabase, 2) Closest nearby locations if needed
      setHasMoreServerPosts(false);
      const safeTerm = sanitizeSearchTerm(debouncedSearch);
      if (!safeTerm) {
        setSearchRankedPosts([]);
        return;
      }

      const quotedTerm = quotePostgrestValue(safeTerm);
      const tokens = safeTerm
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2);

      const orClauses = [
        `title.ilike."%${quotedTerm}%"`,
        `location.ilike."%${quotedTerm}%"`,
        `description.ilike."%${quotedTerm}%"`,
        ...tokens
          .slice(0, 3)
          .map((t) => `location.ilike."%${quotePostgrestValue(t)}%"`),
        ...tokens.slice(0, 3).map((t) => `title.ilike."%${quotePostgrestValue(t)}%"`),
      ];

      const { data: textRows, error: textErr } = await supabase
        .from('posts')
        .select(
          'id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, profiles:user_id(id, name, avatar_url), post_interests(user_id)'
        )
        .or(orClauses.join(','))
        .order('created_at', { ascending: false })
        .limit(30);

      if (textErr) throw textErr;

      const exactMatches = mapPostRows(textRows || [], userId)
        .map((post) => ({
          post,
          score: computeTokenSimilarityScore(debouncedSearch, post),
        }))
        .sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          return new Date(b.post.createdAt).getTime() - new Date(a.post.createdAt).getTime();
        })
        .map((x) => x.post);

      if (exactMatches.length >= 3) {
        setSearchRankedPosts(
          exactMatches.map((post) => ({ post, isLocal: false, distanceKm: null }))
        );
        return;
      }

      // Few or zero exact matches: geocode searched place and find closest nearby fishing posts
      const [searchPoint, candidatesRes] = await Promise.all([
        geocodePlace(debouncedSearch),
        supabase
          .from('posts')
          .select(
            'id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, profiles:user_id(id, name, avatar_url), post_interests(user_id)'
          )
          .order('created_at', { ascending: false })
          .limit(50),
      ]);

      if (candidatesRes.error) throw candidatesRes.error;
      const allCandidates = mapPostRows(candidatesRes.data || [], userId);
      const exactIds = new Set(exactMatches.map((p) => p.id));

      const nearbyResults: RankedFeedItem[] = exactMatches.map((post) => ({
        post,
        isLocal: false,
        distanceKm: null,
      }));

      const remaining = allCandidates.filter((p) => !exactIds.has(p.id));

      if (searchPoint && remaining.length > 0) {
        const uniqueLocs = Array.from(
          new Set(remaining.map((p) => p.location.trim().toLowerCase()).filter(Boolean))
        ).slice(0, 15);

        const resolvedPairs = await Promise.all(
          uniqueLocs.map(async (loc) => ({ loc, pt: await geocodePlace(loc) }))
        );
        const localMap: Record<string, GeoPoint> = {};
        for (const { loc, pt } of resolvedPairs) {
          if (pt) localMap[loc] = pt;
        }
        if (Object.keys(localMap).length > 0) {
          setCoordsByLocation((prev) => ({ ...prev, ...localMap }));
        }

        const withDistances = remaining
          .map((post) => {
            const pt = localMap[post.location.trim().toLowerCase()];
            const distanceKm = pt ? Math.round(haversineKm(searchPoint, pt) * 10) / 10 : null;
            return { post, distanceKm };
          })
          .filter((item): item is { post: FishingPost; distanceKm: number } => item.distanceKm !== null)
          .sort((a, b) => {
            if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
            return new Date(b.post.createdAt).getTime() - new Date(a.post.createdAt).getTime();
          });

        const nearbyWithinRadius = withDistances.filter((item) => item.distanceKm <= 300);
        const chosenNearby = (nearbyWithinRadius.length > 0 ? nearbyWithinRadius : withDistances).slice(
          0,
          12
        );

        for (const item of chosenNearby) {
          nearbyResults.push({
            post: item.post,
            isLocal: false,
            distanceKm: item.distanceKm,
          });
        }
      } else if (remaining.length > 0) {
        // Fallback token/region matching if searched place could not be geocoded
        const queryParts = extractLocationParts(debouncedSearch);
        const fuzzy = remaining
          .map((post) => {
            const locLower = post.location.toLowerCase();
            const overlap = [...queryParts.localTokens, ...queryParts.regionTokens].filter((t) =>
              locLower.includes(t)
            ).length;
            return { post, overlap };
          })
          .filter((x) => x.overlap > 0)
          .sort((a, b) => b.overlap - a.overlap)
          .slice(0, 10);

        for (const item of fuzzy) {
          nearbyResults.push({ post: item.post, isLocal: false, distanceKm: null });
        }
      }

      if (exactMatches.length === 0 && nearbyResults.length > 0) {
        setSearchNotice(`No exact posts for "${debouncedSearch}" — showing closest nearby fishing locations.`);
      } else if (exactMatches.length > 0 && nearbyResults.length > exactMatches.length) {
        setSearchNotice(`Showing exact matches and closest nearby fishing locations for "${debouncedSearch}".`);
      }

      setSearchRankedPosts(nearbyResults);
    } catch (err) {
      setFeedError(toSafeErrorMessage(err, 'Unable to load posts'));
    } finally {
      setLoadingPosts(false);
    }
  }, [currentUser?.location, debouncedSearch, hydrateLocationCoords, mapPostRows, userId]);

  const loadMorePosts = async () => {
    if (!userId || debouncedSearch) return;
    if (visibleLimit < posts.length) {
      setVisibleLimit((v) => v + FEED_PAGE_SIZE);
      return;
    }
    if (loadingMorePosts || !hasMoreServerPosts) return;

    setLoadingMorePosts(true);
    try {
      const offset = posts.length;
      const { data, error } = await supabase
        .from('posts')
        .select(
          'id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, profiles:user_id(id, name, avatar_url), post_interests(user_id)'
        )
        .order('created_at', { ascending: false })
        .range(offset, offset + FEED_PAGE_SIZE);

      if (error) throw error;
      const rows = data || [];
      setHasMoreServerPosts(rows.length > FEED_PAGE_SIZE);
      const nextItems = mapPostRows(rows.slice(0, FEED_PAGE_SIZE), userId);
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...nextItems.filter((p) => !seen.has(p.id))];
      });
      setVisibleLimit((v) => v + FEED_PAGE_SIZE);
      void hydrateLocationCoords(nextItems.map((p) => p.location), 6);
    } catch (err) {
      showToast(toSafeErrorMessage(err, 'Unable to load more posts'));
    } finally {
      setLoadingMorePosts(false);
    }
  };

  const ensurePeerProfile = useCallback(async (peerId: string) => {
    if (peerProfilesRef.current[peerId]) return;
    const { data } = await supabase
      .from('profiles')
      .select('id, name, avatar_url')
      .eq('id', peerId)
      .maybeSingle();
    if (data) {
      const peer: ChatPeer = {
        id: data.id,
        name: data.name,
        avatarColor: getAvatarColor(data.id),
        avatarUrl: data.avatar_url || '',
      };
      setPeerProfiles((prev) => ({ ...prev, [data.id]: peer }));
    }
  }, []);

  // Receiver's client confirms pickup: 'sent' -> 'delivered'. Never downgrades 'seen'.
  const markMessagesDelivered = useCallback(
    async (ids: string[]) => {
      if (!userId || ids.length === 0) return;
      const { data, error } = await supabase
        .from('messages')
        .update({ status: 'delivered' })
        .in('id', ids)
        .eq('receiver_id', userId)
        .eq('status', 'sent')
        .select('id');
      if (error || !data) return;
      const ok = new Set(data.map((r: { id: string }) => r.id));
      if (ok.size === 0) return;
      setMessages((prev) =>
        prev.map((m) => (ok.has(m.id) && m.status === 'sent' ? { ...m, status: 'delivered' } : m))
      );
    },
    [userId]
  );

  // Mark all unread messages from a given peer as 'seen' in the database and update local state.
  const markConversationRead = useCallback(async (peerId: string) => {
    if (!userId) return;
    const unreadIds = messages
      .filter((m) => m.receiverId === userId && m.senderId === peerId && m.status !== 'seen')
      .map((m) => m.id);
    if (unreadIds.length === 0) return;
    const { error } = await supabase
      .from('messages')
      .update({ status: 'seen' })
      .in('id', unreadIds)
      .eq('receiver_id', userId);
    if (error) return;
    setMessages((prev) =>
      prev.map((m) =>
        unreadIds.includes(m.id) ? { ...m, status: 'seen' } : m
      )
    );
  }, [userId, messages]);

  const loadMessages = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('messages')
      .select(
        'id, sender_id, receiver_id, post_id, kind, message, location_text, contact_info, status, read_at, created_at'
      )
      .or(`sender_id.eq.${userId},receiver_id.eq.${userId}`)
      .order('created_at', { ascending: false })
      .limit(INITIAL_MESSAGES_LIMIT);

    if (error || !data) return;

    const mapped: ChatMessage[] = data
      .slice()
      .reverse()
      .map((m) => ({
        id: m.id,
        senderId: m.sender_id,
        receiverId: m.receiver_id,
        postId: m.post_id,
        kind: (m.kind as ChatMessage['kind']) || 'text',
        message: m.message,
        locationText: m.location_text,
        contactInfo: m.contact_info,
        status: (m.status as ChatMessage['status']) || 'sent',
        readAt: m.read_at,
        createdAt: m.created_at,
      }));
    setMessages(mapped);

    const justArrived = mapped
      .filter((m) => m.receiverId === userId && m.status === 'sent')
      .map((m) => m.id);
    if (justArrived.length > 0) {
      void markMessagesDelivered(justArrived);
    }

    const missingPeerIds = Array.from(
      new Set(mapped.map((m) => (m.senderId === userId ? m.receiverId : m.senderId)))
    ).filter((pid) => !peerProfilesRef.current[pid]);

    if (missingPeerIds.length > 0) {
      const { data: profs } = await supabase
        .from('profiles')
        .select('id, name, avatar_url')
        .in('id', missingPeerIds);
      if (profs) {
        const nextMap: Record<string, ChatPeer> = {};
        for (const p of profs) {
          nextMap[p.id] = {
            id: p.id,
            name: p.name,
            avatarColor: getAvatarColor(p.id),
            avatarUrl: p.avatar_url || '',
          };
        }
        setPeerProfiles((prev) => ({ ...prev, ...nextMap }));
      }
    }
  }, [markMessagesDelivered, userId]);

  const appendMessage = useCallback(
    (msg: ChatMessage) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      if (userId) {
        const peerId = msg.senderId === userId ? msg.receiverId : msg.senderId;
        void ensurePeerProfile(peerId);
      }
    },
    [ensurePeerProfile, userId]
  );

  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await supabase
      .from('notifications')
      .select('id, user_id, actor_id, post_id, title, body, type, is_read, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(25);

    if (error || !data) return;
    setNotifications(
      data.map((n) => ({
        id: n.id,
        userId: n.user_id,
        actorId: n.actor_id,
        postId: n.post_id,
        title: n.title,
        body: n.body,
        type: n.type || 'interest',
        isRead: n.is_read,
        createdAt: n.created_at,
      }))
    );
  }, [userId]);

  useEffect(() => {
    if (userId) {
      void Promise.all([loadProfile(), loadMessages(), loadNotifications()]);
    } else {
      setPosts([]);
      setSearchRankedPosts(null);
      setSearchNotice('');
      setCoordsByLocation({});
      setHasMoreServerPosts(false);
      setHasNewPosts(false);
      setMessages([]);
      setPeerProfiles({});
      setNotifications([]);
      setActivePeer(null);
      setActiveRelatedPostTitle(null);
      setActiveRelatedPostId(null);
      setViewingProfileId(null);
      setDetailPostId(null);
      setShowPostModal(false);
      setShowNotifications(false);
      setEditingPost(null);
      setActiveTab('feed');
    }
  }, [userId, loadProfile, loadMessages, loadNotifications]);

  useEffect(() => {
    if (userId) {
      void loadPosts();
    }
  }, [userId, loadPosts]);

  // Merge a receipt UPDATE (delivered/seen) for a message already in local state.
  const applyReceiptUpdate = useCallback((raw: unknown) => {
    const row = raw as { id?: string; status?: string; read_at?: string | null };
    if (!row.id || !row.status) return;
    const status = row.status as ChatMessage['status'];
    const readAt = row.read_at ?? null;
    setMessages((prev) =>
      prev.map((m) => (m.id === row.id ? { ...m, status, readAt } : m))
    );
  }, []);

  // Scoped Supabase Realtime subscriptions (filtered per user to avoid 5,000-client broadcast storms)
  useEffect(() => {
    if (!userId) return;

    const channel = supabase
      .channel(`tideline-user-${userId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'posts' },
        (payload) => {
          const newPost = payload.new as { user_id?: string };
          if (newPost.user_id && newPost.user_id !== userId) {
            setHasNewPosts(true);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const row = payload.new as {
            id: string;
            user_id: string;
            actor_id: string;
            post_id: string | null;
            title: string;
            body: string;
            type: string | null;
            is_read: boolean;
            created_at: string;
          };
          const notif: AppNotification = {
            id: row.id,
            userId: row.user_id,
            actorId: row.actor_id,
            postId: row.post_id,
            title: row.title,
            body: row.body,
            type: row.type || 'interest',
            isRead: row.is_read,
            createdAt: row.created_at,
          };
          setNotifications((prev) => [notif, ...prev.filter((n) => n.id !== notif.id)]);
          showToast(notif.title);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${userId}`,
        },
        (payload) => {
          const m = payload.new as {
            id: string;
            sender_id: string;
            receiver_id: string;
            post_id: string | null;
            kind: string;
            message: string;
            location_text: string | null;
            contact_info: string | null;
            status: string;
            read_at: string | null;
            created_at: string;
          };
          appendMessage({
            id: m.id,
            senderId: m.sender_id,
            receiverId: m.receiver_id,
            postId: m.post_id,
            kind: (m.kind as ChatMessage['kind']) || 'text',
            message: m.message,
            locationText: m.location_text,
            contactInfo: m.contact_info,
            status: (m.status as ChatMessage['status']) || 'sent',
            readAt: m.read_at,
            createdAt: m.created_at,
          });
          // This client is the receiver, so the message is in hand: confirm delivery.
          void markMessagesDelivered([m.id]);
        }
      )
      // Receipt changes on rows I sent (peer marked delivered/seen) and on rows I
      // received (my own updates echoed, e.g. other tab), so ticks stay live.
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `sender_id=eq.${userId}`,
        },
        (payload) => applyReceiptUpdate(payload.new)
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter: `receiver_id=eq.${userId}`,
        },
        (payload) => applyReceiptUpdate(payload.new)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, appendMessage, applyReceiptUpdate, markMessagesDelivered, showToast]);

  // While a conversation is open, incoming messages in it flip to 'seen'.
  useEffect(() => {
    if (!userId || activeTab !== 'chat' || !activePeer || !mobileChatThreadOpen) return;
    const unseenIds = messages
      .filter(
        (m) => m.receiverId === userId && m.senderId === activePeer.id && m.status !== 'seen'
      )
      .map((m) => m.id);
    if (unseenIds.length === 0) return;

    const seenAt = new Date().toISOString();
    setMessages((prev) =>
      prev.map((m) => (unseenIds.includes(m.id) ? { ...m, status: 'seen', readAt: seenAt } : m))
    );
    void supabase
      .from('messages')
      .update({ status: 'seen', read_at: seenAt })
      .in('id', unseenIds)
      .eq('receiver_id', userId)
      .select('id');
  }, [userId, activeTab, activePeer, mobileChatThreadOpen, messages]);

  const conversations: ConversationSummary[] = useMemo(() => {
    if (!currentUser) return [];
    const byPeer = new Map<string, ConversationSummary>();
    const unreadByPeer = new Map<string, number>();

    for (const m of messages) {
      const peerId = m.senderId === currentUser.id ? m.receiverId : m.senderId;
      if (m.receiverId === currentUser.id && m.status !== 'seen') {
        unreadByPeer.set(peerId, (unreadByPeer.get(peerId) || 0) + 1);
      }
      const peer = peerProfiles[peerId] || {
        id: peerId,
        name: 'Angler',
        avatarColor: getAvatarColor(peerId),
        avatarUrl: '',
      };
      byPeer.set(peerId, {
        peer,
        lastMessage: m,
        relatedPostTitle: null,
        unreadCount: unreadByPeer.get(peerId) || 0,
        updatedAt: m.createdAt,
      });
    }

    if (activePeer && !byPeer.has(activePeer.id)) {
      byPeer.set(activePeer.id, {
        peer: activePeer,
        lastMessage: null,
        relatedPostTitle: activeRelatedPostTitle,
        unreadCount: unreadByPeer.get(activePeer.id) || 0,
        updatedAt: new Date().toISOString(),
      });
    }

    return Array.from(byPeer.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [activePeer, activeRelatedPostTitle, currentUser, messages, peerProfiles]);

  const unreadNotificationsCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const totalUnreadMessages = useMemo(
    () =>
      currentUser
        ? messages.filter((m) => m.receiverId === currentUser.id && m.status !== 'seen').length
        : 0,
    [currentUser, messages]
  );

  const displayedFeedItems: RankedFeedItem[] = useMemo(() => {
    if (searchRankedPosts !== null) {
      return searchRankedPosts;
    }
    return rankFeedPosts(posts, currentUser?.location || '', coordsByLocation).slice(0, visibleLimit);
  }, [coordsByLocation, currentUser?.location, posts, searchRankedPosts, visibleLimit]);

  const canLoadMoreFeed =
    searchRankedPosts === null && (visibleLimit < posts.length || hasMoreServerPosts);

  const handleToggleInterest = async (post: FishingPost) => {
    if (!currentUser) return;
    const nextInterested = !post.isInterested;
    const nextCount = Math.max(0, post.interestedCount + (nextInterested ? 1 : -1));

    // Optimistic update so UI feels instant without re-querying the feed
    setPosts((prev) =>
      prev.map((p) =>
        p.id === post.id ? { ...p, isInterested: nextInterested, interestedCount: nextCount } : p
      )
    );
    setSearchRankedPosts((prev) =>
      prev
        ? prev.map((item) =>
            item.post.id === post.id
              ? { ...item, post: { ...item.post, isInterested: nextInterested, interestedCount: nextCount } }
              : item
          )
        : prev
    );

    try {
      if (!nextInterested) {
        const { error } = await supabase
          .from('post_interests')
          .delete()
          .eq('post_id', post.id)
          .eq('user_id', currentUser.id);
        if (error) throw error;
        showToast('Removed interest');
      } else {
        const { error } = await supabase.from('post_interests').insert({
          post_id: post.id,
          user_id: currentUser.id,
        });
        if (error) throw error;

        showToast('Marked interested');
      }
    } catch (err) {
      // Revert optimistic update on failure
      setPosts((prev) =>
        prev.map((p) =>
          p.id === post.id
            ? { ...p, isInterested: post.isInterested, interestedCount: post.interestedCount }
            : p
        )
      );
      setSearchRankedPosts((prev) =>
        prev
          ? prev.map((item) =>
              item.post.id === post.id
                ? {
                    ...item,
                    post: {
                      ...item.post,
                      isInterested: post.isInterested,
                      interestedCount: post.interestedCount,
                    },
                  }
                : item
            )
          : prev
      );
      showToast(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!currentUser) return;
    try {
      const { error } = await supabase
        .from('posts')
        .delete()
        .eq('id', postId)
        .eq('user_id', currentUser.id);
      if (error) throw error;

      setPosts((prev) => prev.filter((p) => p.id !== postId));
      setSearchRankedPosts((prev) =>
        prev ? prev.filter((item) => item.post.id !== postId) : prev
      );
      setProfileRefreshKey((k) => k + 1);
      showToast('Post deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to delete post');
    }
  };

  const handleStartChat = async (peerId: string, relatedPost?: FishingPost) => {
    if (!currentUser || peerId === currentUser.id) return;

    let peer: ChatPeer | undefined = peerProfiles[peerId];
    if (!peer && relatedPost && relatedPost.author.id === peerId) {
      peer = relatedPost.author;
    }
    if (!peer) {
      const { data } = await supabase
        .from('profiles')
        .select('id, name, avatar_url')
        .eq('id', peerId)
        .single();
      if (data) {
        peer = {
          id: data.id,
          name: data.name,
          avatarColor: getAvatarColor(data.id),
          avatarUrl: data.avatar_url || '',
        };
      }
    }
    if (!peer) {
      showToast('Could not open chat');
      return;
    }

    setPeerProfiles((prev) => ({ ...prev, [peer.id]: peer }));
    setActivePeer(peer);
    setActiveRelatedPostTitle(relatedPost?.title || null);
    setActiveRelatedPostId(relatedPost?.id || null);
    navigateTo({
      tab: 'chat',
      viewingProfileId: null,
      mobileChatThreadOpen: true,
      peerId: peer.id,
    });
  };

  const handleLogout = async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Clear local session state even if server signOut fails (e.g., after account deletion).
    } finally {
      clearGeoCache();
      setCurrentUser(null);
      navigateTo(
        { tab: 'feed', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null },
        { replace: true }
      );
      showToast('Signed out');
    }
  };

  const handleSelectNotification = async (notif: AppNotification) => {
    if (!currentUser) return;
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notif.id)
      .eq('user_id', currentUser.id);
    if (!error) {
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n)));
    }
    setShowNotifications(false);
    if (notif.postId) {
      navigateTo({ tab: 'feed', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null });
      setDetailPostId(notif.postId);
    }
  };

  const handleMarkAllRead = async () => {
    if (!currentUser) return;
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', currentUser.id)
      .eq('is_read', false);
    if (error) {
      showToast('Could not update notifications');
      return;
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleSaveRecoveryPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError('');
    const strengthError = validatePasswordStrength(recoveryPassword);
    if (strengthError) {
      setRecoveryError(strengthError);
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setRecoveryError('Passwords do not match.');
      return;
    }
    setSavingRecovery(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: recoveryPassword });
      if (error) throw error;
      setRecoveryPassword('');
      setRecoveryConfirm('');
      setShowRecoveryModal(false);
      showToast('Password updated');
    } catch (err) {
      setRecoveryError(toSafeErrorMessage(err, 'Could not update password'));
    } finally {
      setSavingRecovery(false);
    }
  };

  if (!authChecked) {
    return (
      <div className="auth-page">
        <div style={{ color: 'var(--ink-driftwood)', fontSize: 14 }}>Loading…</div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <AuthModal
          onAuthSuccess={(session) => {
            applySession(session);
            setActiveTab('feed');
          }}
        />
        {showRecoveryModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Set new password">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <div>
                <h2>Set New Password</h2>
                <p className="form-hint" style={{ margin: '4px 0 0' }}>
                  Choose a strong new password for your account.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowRecoveryModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            {recoveryError && <div className="error-banner">{recoveryError}</div>}
            <form onSubmit={handleSaveRecoveryPassword} className="form-grid">
              <div className="form-field full">
                <label className="form-label" htmlFor="recovery-password">
                  New Password
                </label>
                <input
                  id="recovery-password"
                  className="input-field"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label className="form-label" htmlFor="recovery-confirm">
                  Confirm New Password
                </label>
                <input
                  id="recovery-confirm"
                  className="input-field"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={recoveryConfirm}
                  onChange={(e) => setRecoveryConfirm(e.target.value)}
                />
              </div>
              <div className="form-field full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowRecoveryModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingRecovery}>
                  {savingRecovery ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
          <div className="toast-bar" role="status" aria-live="polite">
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div>
      {/* Minimal Top Navigation */}
      <header className="harbor-header">
        <div className="harbor-header-inner">
          <button
            type="button"
            className="mobile-create-btn"
            aria-label="Create post"
            title="Create post"
            onClick={() => {
              setEditingPost(null);
              setShowPostModal(true);
            }}
          >
            <Plus size={19} />
          </button>

          <div className="brand-lockup">
            <div className="brand-mark" aria-hidden="true">
              <Anchor size={19} />
            </div>
            <div className="brand-title">Tideline</div>
          </div>

          <nav className="nav-tabs" aria-label="Main navigation">
            <button
              type="button"
              className={`nav-tab ${activeTab === 'feed' ? 'active' : ''}`}
              onClick={() =>
                navigateTo({ tab: 'feed', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null })
              }
            >
              <Waves size={15} /> Feed
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'chat' ? 'active' : ''}`}
              onClick={() =>
                navigateTo({
                  tab: 'chat',
                  viewingProfileId: null,
                  mobileChatThreadOpen: false,
                  peerId: null,
                })
              }
            >
              <MessageSquare size={15} /> Chat
              {totalUnreadMessages > 0 && (
                <span className="nav-badge">
                  {totalUnreadMessages > 99 ? '99+' : totalUnreadMessages}
                </span>
              )}
            </button>
            <button
              type="button"
              className={`nav-tab ${activeTab === 'profile' ? 'active' : ''}`}
              onClick={() =>
                navigateTo({ tab: 'profile', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null })
              }
            >
              <User size={15} /> Profile
            </button>
          </nav>

          <div className="header-actions">
            <button
              type="button"
              className="btn btn-buoy btn-sm desktop-post-btn"
              onClick={() => {
                setEditingPost(null);
                setShowPostModal(true);
              }}
            >
              <Plus size={15} /> Create Post
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-label="Notifications"
              title="Notifications"
              onClick={() => setShowNotifications(true)}
              style={{ position: 'relative', padding: '6px 10px' }}
            >
              <Bell size={15} />
              {unreadNotificationsCount > 0 && (
                <span className="nav-badge">{unreadNotificationsCount}</span>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="page-shell">
        {activeTab === 'feed' && (
          <div className="feed-container">
            <div className="feed-header">
              <div>
                <h1 className="feed-title">Fishing Community Feed</h1>
                <p className="feed-subtitle">Browse upcoming trips or post your own to find fishing partners.</p>
              </div>
              <div className="search-input-wrap feed-search">
                <Search size={15} />
                <input
                  className="input-field search-input"
                  placeholder="Search location or trip…"
                  value={searchQuery}
                  maxLength={MAX_SEARCH_LENGTH}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>

            {hasNewPosts && (
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 14 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={loadPosts}
                >
                  <RefreshCw size={14} /> New fishing posts available · Refresh
                </button>
              </div>
            )}

            {searchNotice && (
              <div className="privacy-note-pill" style={{ width: '100%', marginBottom: 14 }}>
                <MapPin size={14} color="#176A6E" />
                <span>{searchNotice}</span>
              </div>
            )}

            {feedError && (
              <div className="error-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{feedError}</span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={loadPosts}>
                  Retry
                </button>
              </div>
            )}

            <div className="posts-stack">
              {loadingPosts && displayedFeedItems.length === 0 ? (
                <div className="empty-state">Loading fishing posts…</div>
              ) : displayedFeedItems.length === 0 ? (
                <div className="empty-state">
                  <h3 style={{ fontFamily: 'var(--font-display)', margin: '0 0 6px' }}>
                    No fishing posts yet
                  </h3>
                  <p style={{ margin: '0 0 14px' }}>
                    {debouncedSearch
                      ? 'No posts or nearby locations matched your search. Try a different keyword.'
                      : 'Be the first to share a fishing trip and connect with others.'}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      setEditingPost(null);
                      setShowPostModal(true);
                    }}
                  >
                    <Plus size={14} /> Create Post
                  </button>
                </div>
              ) : (
                <>
                  {displayedFeedItems.map(({ post, isLocal, distanceKm }) => {
                  const isOwn = currentUser.id === post.userId;
                  return (
                    <article key={post.id} className="post-card">
                      <div className="post-top">
                        <div className="author-row">
                          <Avatar
                            name={post.author.name}
                            color={post.author.avatarColor}
                            avatarUrl={post.author.avatarUrl}
                            size={38}
                          />
                          <div>
                            <div className="author-name">{post.author.name}</div>
                            <div className="author-meta">{formatRelativeTime(post.createdAt)}</div>
                          </div>
                        </div>
                        {(isLocal || distanceKm !== null) && (
                          <span className="location-match-badge">
                            {isLocal && distanceKm === null
                              ? 'Near your location'
                              : distanceKm !== null
                                ? `${distanceKm} km away`
                                : ''}
                          </span>
                        )}
                      </div>

                      <h2
                        className="post-title"
                        style={{ cursor: 'pointer' }}
                        onClick={() => setDetailPostId(post.id)}
                      >
                        {post.title}
                      </h2>

                      <div className="trip-logistics">
                        <div className="logistic-item">
                          <MapPin size={15} />
                          <div>
                            <span className="logistic-label">Location</span>
                            <span className="logistic-value">{post.location}</span>
                          </div>
                        </div>
                        <div className="logistic-item">
                          <Calendar size={15} />
                          <div>
                            <span className="logistic-label">Date & Time</span>
                            <span className="logistic-value">
                              {formatTripDateTime(post.fishingDate, post.fishingTime)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <p className="post-body">{post.description}</p>

                      <div className="post-footer">
                        <div className="post-actions-left">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setDetailPostId(post.id)}
                          >
                            <Eye size={14} /> View Details
                          </button>

                          {!isOwn && (
                            <>
                              <button
                                type="button"
                                className={`btn btn-sm ${post.isInterested ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => handleToggleInterest(post)}
                              >
                                {post.isInterested ? 'Interested ✓' : 'Interested'}
                                {post.interestedCount > 0 ? ` (${post.interestedCount})` : ''}
                              </button>
                              <button
                                type="button"
                                className="btn btn-buoy btn-sm"
                                onClick={() => handleStartChat(post.userId, post)}
                              >
                                <MessageSquare size={14} /> Chat
                              </button>
                            </>
                          )}
                        </div>

                        {isOwn && (
                          <div className="post-actions-right">
                            {post.interestedCount > 0 && (
                              <span className="author-meta" style={{ marginRight: 4 }}>
                                {post.interestedCount} interested
                              </span>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                setEditingPost(post);
                                setShowPostModal(true);
                              }}
                              title="Edit post"
                              aria-label="Edit post"
                            >
                              <Edit3 size={14} /> Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ color: '#a53a19' }}
                              onClick={() => setDeletingFeedPost(post)}
                              title="Delete post"
                              aria-label="Delete post"
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
                  {canLoadMoreFeed && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ alignSelf: 'center', marginTop: 4 }}
                      onClick={loadMorePosts}
                      disabled={loadingMorePosts}
                    >
                      {loadingMorePosts ? 'Loading…' : 'Load More Posts'}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {activeTab === 'chat' && (
          <Suspense fallback={<div className="empty-state">Loading chat…</div>}>
            <ChatWorkspace
              currentUser={currentUser}
              conversations={conversations}
              messages={messages}
              activePeer={activePeer}
              activeRelatedPostTitle={activeRelatedPostTitle}
              activeRelatedPostId={activeRelatedPostId}
              mobileThreadOpen={mobileChatThreadOpen}
              onSelectPeer={(peer, relatedTitle) => {
                setActivePeer(peer);
                setActiveRelatedPostTitle(relatedTitle || null);
                setActiveRelatedPostId(null);
                navigateTo({
                  tab: 'chat',
                  viewingProfileId: null,
                  mobileChatThreadOpen: true,
                  peerId: peer.id,
                });
                void markConversationRead(peer.id);
              }}
              onMobileBack={() => {
                const state = window.history.state as NavHistoryState | null;
                if (state?.tidelineNav && state.mobileChatThreadOpen) {
                  window.history.back();
                } else {
                  setMobileChatThreadOpen(false);
                }
              }}
              onMessageSent={appendMessage}
              onToast={showToast}
              onViewProfile={(peerId) => {
                navigateTo({
                  tab: 'profile',
                  viewingProfileId: peerId,
                  mobileChatThreadOpen: false,
                  peerId: null,
                });
              }}
            />
          </Suspense>
        )}

        {activeTab === 'profile' && (
          <Suspense fallback={<div className="empty-state">Loading profile…</div>}>
            <ProfilePage
              currentUser={currentUser}
              currentUserProfileId={viewingProfileId}
              refreshKey={profileRefreshKey}
              onUserUpdated={(updatedUser) => {
                setCurrentUser(updatedUser);
                loadPosts();
              }}
              onViewPost={(postId) => setDetailPostId(postId)}
              onEditPost={(post) => {
                setEditingPost(post);
                setShowPostModal(true);
              }}
              onDeletePost={handleDeletePost}
              onCreatePost={() => {
                setEditingPost(null);
                setShowPostModal(true);
              }}
              onLogout={handleLogout}
              onToast={showToast}
              onSendMessage={(peerId) => {
                void handleStartChat(peerId);
              }}
            />
          </Suspense>
        )}
      </main>

      {/* Minimal Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'feed' ? 'active' : ''}`}
          onClick={() =>
            navigateTo({ tab: 'feed', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null })
          }
        >
          <Waves size={20} />
          <span>Feed</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'chat' ? 'active' : ''}`}
          onClick={() =>
            navigateTo({ tab: 'chat', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null })
          }
        >
          <span style={{ position: 'relative', display: 'inline-flex' }}>
            <MessageSquare size={20} />
            {totalUnreadMessages > 0 && (
              <span className="mobile-nav-badge">
                {totalUnreadMessages > 99 ? '99+' : totalUnreadMessages}
              </span>
            )}
          </span>
          <span>Chat</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() =>
            navigateTo({ tab: 'profile', viewingProfileId: null, mobileChatThreadOpen: false, peerId: null })
          }
        >
          <User size={20} />
          <span>Profile</span>
        </button>
      </nav>

      {detailPostId && (
        <Suspense fallback={null}>
          <PostDetailModal
            postId={detailPostId}
            currentUser={currentUser}
            onClose={() => setDetailPostId(null)}
            onToggleInterest={handleToggleInterest}
            onStartChat={(uid, p) => handleStartChat(uid, p)}
            onEdit={(p) => {
              setEditingPost(p);
              setShowPostModal(true);
            }}
            onDelete={handleDeletePost}
          />
        </Suspense>
      )}

      {showPostModal && (
        <Suspense fallback={null}>
          <PostComposerModal
            currentUser={currentUser}
            editingPost={editingPost}
            onClose={() => {
              setShowPostModal(false);
              setEditingPost(null);
            }}
            onSaved={(wasEdit) => {
              loadPosts();
              setProfileRefreshKey((k) => k + 1);
              showToast(wasEdit ? 'Post updated' : 'Post published');
            }}
          />
        </Suspense>
      )}

      {deletingFeedPost && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm delete post">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2>Delete Post</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDeletingFeedPost(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: '0 0 18px', color: 'var(--ink-driftwood)', fontSize: 14.5 }}>
              Are you sure you want to delete <strong>{deletingFeedPost.title}</strong>? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDeletingFeedPost(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-buoy"
                onClick={async () => {
                  const id = deletingFeedPost.id;
                  setDeletingFeedPost(null);
                  await handleDeletePost(id);
                }}
              >
                Delete Post
              </button>
            </div>
          </div>
        </div>
      )}

      {showNotifications && (
        <NotificationsModal
          currentUserId={currentUser.id}
          notifications={notifications}
          unreadNotificationsCount={unreadNotificationsCount}
          onClose={() => setShowNotifications(false)}
          onMarkAllRead={handleMarkAllRead}
          onSelectNotification={handleSelectNotification}
          onToast={showToast}
        />
      )}

      {showRecoveryModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Set new password">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <div>
                <h2>Set New Password</h2>
                <p className="form-hint" style={{ margin: '4px 0 0' }}>
                  Choose a strong new password for your account.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowRecoveryModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            {recoveryError && <div className="error-banner">{recoveryError}</div>}
            <form onSubmit={handleSaveRecoveryPassword} className="form-grid">
              <div className="form-field full">
                <label className="form-label" htmlFor="recovery-password">
                  New Password
                </label>
                <input
                  id="recovery-password"
                  className="input-field"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label className="form-label" htmlFor="recovery-confirm">
                  Confirm New Password
                </label>
                <input
                  id="recovery-confirm"
                  className="input-field"
                  type="password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={recoveryConfirm}
                  onChange={(e) => setRecoveryConfirm(e.target.value)}
                />
              </div>
              <div className="form-field full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowRecoveryModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingRecovery}>
                  {savingRecovery ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && (
        <div className="toast-bar" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
