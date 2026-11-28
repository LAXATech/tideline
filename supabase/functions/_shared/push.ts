import webpush from 'npm:web-push@3.6.7';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.2';

export interface DeliveryEvent {
  id: string;
  event_key: string;
  user_id: string;
  kind: 'interest' | 'message' | 'trip_reminder' | 'announcement';
  title: string;
  body: string;
  target_url: string;
  attempts: number;
  processed_at: string | null;
  locked_at: string | null;
}

export const adminClient = (): SupabaseClient => {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Push delivery service is not configured.');
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
};

function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || (url.port && url.port !== '443') || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    const knownProvider = host === 'fcm.googleapis.com' ||
      host === 'web.push.apple.com' ||
      host === 'api.push.apple.com' ||
      host === 'push.services.mozilla.com' ||
      host.endsWith('.push.services.mozilla.com') ||
      host.endsWith('.notify.windows.com');
    if (!knownProvider) return false;
    if (host === 'fcm.googleapis.com' && !url.pathname.startsWith('/fcm/send/')) return false;
    return true;
  } catch {
    return false;
  }
}

function validSubscriptionKeys(p256dh: string, auth: string): boolean {
  try {
    const decode = (value: string) => {
      if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
      const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
      const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
      return Uint8Array.from(binary, (char) => char.charCodeAt(0));
    };
    return decode(p256dh)?.length === 65 && decode(auth)?.length === 16;
  } catch {
    return false;
  }
}

function publicNotificationUrl(target: string): string {
  if (!target.startsWith('/') || target.startsWith('//') || target.includes('\\')) return '/';
  return target.slice(0, 1000);
}

function statusCodeFrom(error: unknown): number | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const value = (error as { statusCode?: unknown }).statusCode;
  return typeof value === 'number' ? value : undefined;
}

export async function deliverEvent(client: SupabaseClient, eventId: string): Promise<void> {
  const { data: claimed, error: claimError } = await client.rpc('claim_push_delivery_event', {
    p_event_id: eventId,
  });
  const event = Array.isArray(claimed) ? claimed[0] as DeliveryEvent | undefined : undefined;
  if (claimError) throw claimError;
  if (!event) return;

  if (Number(event.attempts || 0) > 10) {
    await client.from('push_delivery_events').update({
      processed_at: new Date().toISOString(),
      locked_at: null,
      last_error: 'Delivery retry limit reached.',
    }).eq('id', event.id);
    return;
  }

  const { data: subscriptions, error: subscriptionError } = await client
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth, expiration_time')
    .eq('user_id', event.user_id);
  if (subscriptionError) throw subscriptionError;

  if (!subscriptions?.length) {
    await client.from('push_delivery_events').update({ processed_at: new Date().toISOString(), locked_at: null })
      .eq('id', event.id);
    return;
  }

  const { data: priorAttempts, error: priorAttemptsError } = await client
    .from('push_delivery_attempts')
    .select('subscription_id, attempts, delivered_at')
    .eq('event_id', event.id);
  if (priorAttemptsError) throw priorAttemptsError;
  const attemptsBySubscription = new Map(
    (priorAttempts || []).map((row) => [row.subscription_id, row])
  );

  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT') || 'mailto:security@tideline.app';
  if (!publicKey || !privateKey) throw new Error('VAPID keys are not configured.');
  webpush.setVapidDetails(subject, publicKey, privateKey);

  const payload = JSON.stringify({
    title: event.title,
    body: event.body,
    url: publicNotificationUrl(event.target_url),
    tag: `tideline-${event.event_key}`,
  });

  let retryableFailure = false;
  const errors: string[] = [];
  for (const subscription of subscriptions) {
    const prior = attemptsBySubscription.get(subscription.id);
    if (prior?.delivered_at) {
      continue;
    }
    if (!isAllowedPushEndpoint(subscription.endpoint)) {
      errors.push('Rejected an unsupported push endpoint.');
      await client.from('push_subscriptions').delete().eq('id', subscription.id);
      continue;
    }
    if (!validSubscriptionKeys(subscription.p256dh, subscription.auth)) {
      errors.push('Rejected an invalid push subscription key.');
      await client.from('push_subscriptions').delete().eq('id', subscription.id);
      continue;
    }
    if (subscription.expiration_time && new Date(subscription.expiration_time).getTime() <= Date.now()) {
      await client.from('push_subscriptions').delete().eq('id', subscription.id);
      continue;
    }

    try {
      await webpush.sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          expirationTime: subscription.expiration_time
            ? new Date(subscription.expiration_time).getTime()
            : null,
        },
        payload,
        { TTL: 60 * 60 * 24 }
      );
      const { error: receiptError } = await client.from('push_delivery_attempts').upsert({
        event_id: event.id,
        subscription_id: subscription.id,
        attempts: Number(prior?.attempts || 0) + 1,
        delivered_at: new Date().toISOString(),
        last_error: null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'event_id,subscription_id' });
      if (receiptError) throw receiptError;
    } catch (error) {
      const status = statusCodeFrom(error);
      if (status === 404 || status === 410) {
        await client.from('push_subscriptions').delete().eq('id', subscription.id);
      } else {
        const nextAttempts = Number(prior?.attempts || 0) + 1;
        retryableFailure ||= nextAttempts < 10;
        errors.push(status ? `Push provider returned HTTP ${status}.` : 'Push provider request failed.');
        const { error: receiptError } = await client.from('push_delivery_attempts').upsert({
          event_id: event.id,
          subscription_id: subscription.id,
          attempts: nextAttempts,
          delivered_at: null,
          last_error: status ? `HTTP ${status}` : 'Provider request failed',
          updated_at: new Date().toISOString(),
        }, { onConflict: 'event_id,subscription_id' });
        if (receiptError) throw receiptError;
      }
    }
  }

  const attempts = Number(event.attempts || 0);
  const shouldRetry = retryableFailure && attempts < 10;
  await client.from('push_delivery_events').update({
    processed_at: shouldRetry ? null : new Date().toISOString(),
    locked_at: null,
    last_error: errors.length ? errors.slice(0, 3).join(' ') : null,
  }).eq('id', event.id);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    diff |= (left[i % Math.max(left.length, 1)] || 0) ^ (right[i % Math.max(right.length, 1)] || 0);
  }
  return diff === 0;
}

function localWallClockToUtc(dateValue: string, timeValue: string, timeZone: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
  const time = /^(\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeValue);
  if (!match || !time) return null;
  const desired = Date.UTC(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Number(time[1]), Number(time[2]), Number(time[3] || 0)
  );
  let guess = desired;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
      const observed = Date.UTC(
        Number(parts.year), Number(parts.month) - 1, Number(parts.day),
        Number(parts.hour), Number(parts.minute), Number(parts.second)
      );
      const adjustment = desired - observed;
      if (!adjustment) return guess;
      guess += adjustment;
    }
  } catch {
    return null;
  }
  return null;
}

export async function enqueueDueTripReminders(client: SupabaseClient): Promise<number> {
  const now = Date.now();
  const reminderWindowStart = now - 5 * 60_000;
  const reminderWindowEnd = now + 5 * 60_000;
  const lowerDate = new Date(now - 24 * 60 * 60_000).toISOString().slice(0, 10);
  const upperDate = new Date(now + 3 * 24 * 60 * 60_000).toISOString().slice(0, 10);

  const preferences: Array<{ user_id: string; timezone: string }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client
      .from('push_preferences')
      .select('user_id, timezone')
      .eq('enabled', true)
      .eq('trip_reminders', true)
      .range(offset, offset + 999);
    if (error) throw error;
    preferences.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  if (!preferences.length) return 0;

  const posts: Array<{
    id: string; user_id: string; title: string; location: string;
    fishing_date: string; fishing_time: string; fishing_timezone: string;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client
      .from('posts')
      .select('id, user_id, title, location, fishing_date, fishing_time, fishing_timezone')
      .gte('fishing_date', lowerDate)
      .lte('fishing_date', upperDate)
      .range(offset, offset + 999);
    if (error) throw error;
    posts.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  if (!posts.length) return 0;

  const interestedPostIdsByUser = new Map<string, Set<string>>();
  for (let index = 0; index < posts.length; index += 250) {
    const batch = posts.slice(index, index + 250);
    for (let offset = 0; ; offset += 1000) {
      const { data: interests, error: interestError } = await client
        .from('post_interests')
        .select('post_id, user_id')
        .in('post_id', batch.map((post) => post.id))
        .range(offset, offset + 999);
      if (interestError) throw interestError;

      for (const interest of interests || []) {
        const ids = interestedPostIdsByUser.get(interest.user_id) || new Set<string>();
        ids.add(interest.post_id);
        interestedPostIdsByUser.set(interest.user_id, ids);
      }
      if (!interests || interests.length < 1000) break;
    }
  }

  const dueEvents: Array<Record<string, unknown>> = [];
  for (const preference of preferences) {
    const interestedIds = interestedPostIdsByUser.get(preference.user_id) || new Set<string>();
    for (const post of posts) {
      if (post.user_id !== preference.user_id && !interestedIds.has(post.id)) continue;
      const tripTime = localWallClockToUtc(
        post.fishing_date,
        post.fishing_time,
        post.fishing_timezone || preference.timezone || 'UTC'
      );
      const reminderTime = tripTime === null ? null : tripTime - 24 * 60 * 60_000;
      if (reminderTime === null || reminderTime < reminderWindowStart || reminderTime > reminderWindowEnd) continue;
      dueEvents.push({
        event_key: `trip-reminder:${preference.user_id}:${post.id}:${post.fishing_date}:24h`,
        user_id: preference.user_id,
        kind: 'trip_reminder',
        title: 'Fishing trip reminder',
        body: 'One of your fishing trips is about 24 hours away.',
        target_url: `/?push=post&id=${post.id}`,
      });
    }
  }

  let inserted = 0;
  for (let index = 0; index < dueEvents.length; index += 100) {
    const { error } = await client.from('push_delivery_events').upsert(
      dueEvents.slice(index, index + 100),
      { onConflict: 'event_key', ignoreDuplicates: true }
    );
    if (error) throw error;
    inserted += Math.min(100, dueEvents.length - index);
  }
  return inserted;
}
