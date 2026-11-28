import { supabase } from './supabase';

export interface PushPreferences {
  enabled: boolean;
  interests: boolean;
  messages: boolean;
  tripReminders: boolean;
}

export const DEFAULT_PUSH_PREFERENCES: PushPreferences = {
  enabled: false,
  interests: true,
  messages: true,
  tripReminders: true,
};

export function pushCapabilityError(): string | null {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'Push notifications are not supported by this browser.';
  }
  if (!window.isSecureContext) {
    return 'Push notifications require HTTPS (localhost is supported for development).';
  }
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isInstalledIOSApp = (navigator as Navigator & { standalone?: boolean }).standalone ||
    window.matchMedia('(display-mode: standalone)').matches;
  if (isIOS && !isInstalledIOSApp) {
    return 'On iPhone/iPad, first use Safari Share → Add to Home Screen, then enable notifications from the installed app.';
  }
  if (!import.meta.env.VITE_VAPID_PUBLIC_KEY) {
    return 'Push notifications are not configured for this deployment.';
  }
  return null;
}

function decodeBase64Url(value: string): ArrayBuffer {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0)).buffer as ArrayBuffer;
}

export async function readPushPreferences(userId: string): Promise<PushPreferences> {
  const { data, error } = await supabase
    .from('push_preferences')
    .select('enabled, interests, messages, trip_reminders')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return DEFAULT_PUSH_PREFERENCES;
  return {
    enabled: data.enabled,
    interests: data.interests,
    messages: data.messages,
    tripReminders: data.trip_reminders,
  };
}

export async function savePushPreferences(
  userId: string,
  preferences: PushPreferences
): Promise<void> {
  const { error } = await supabase.from('push_preferences').upsert(
    {
      user_id: userId,
      enabled: preferences.enabled,
      interests: preferences.interests,
      messages: preferences.messages,
      trip_reminders: preferences.tripReminders,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id' }
  );
  if (error) throw error;
}

export async function hasPushSubscription(userId: string): Promise<boolean> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  const browserSubscription = await registration?.pushManager.getSubscription();
  if (!browserSubscription) return false;
  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .eq('endpoint', browserSubscription.endpoint)
    .limit(1);
  if (error) throw error;
  return Boolean(data?.length);
}

export async function enablePushNotifications(userId: string): Promise<void> {
  const capabilityError = pushCapabilityError();
  if (capabilityError) throw new Error(capabilityError);

  // This call is intentionally made only in direct response to the user's click.
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked in browser settings. Allow them there, then try again.'
      : 'Notification permission was not granted.');
  }

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeBase64Url(import.meta.env.VITE_VAPID_PUBLIC_KEY),
    });
  }

  const serialized = subscription.toJSON();
  const endpoint = serialized.endpoint;
  const p256dh = serialized.keys?.p256dh;
  const auth = serialized.keys?.auth;
  if (!endpoint || !p256dh || !auth) {
    throw new Error('The browser returned an incomplete push subscription.');
  }

  const { data: existing, error: lookupError } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .eq('endpoint', endpoint)
    .maybeSingle();
  if (lookupError) throw lookupError;

  const values = {
    user_id: userId,
    endpoint,
    p256dh,
    auth,
    expiration_time: subscription.expirationTime
      ? new Date(subscription.expirationTime).toISOString()
      : null,
    updated_at: new Date().toISOString(),
  };
  const { error } = existing
    ? await supabase.from('push_subscriptions').update(values).eq('id', existing.id)
    : await supabase.from('push_subscriptions').insert(values);
  if (error) {
    if (error.code === '42501' || /row-level security|duplicate key/i.test(error.message)) {
      throw new Error('This browser subscription is linked to another account. Sign in to that account to disable it, or use a separate browser profile.');
    }
    throw error;
  }
}

export async function disablePushNotifications(userId: string): Promise<boolean> {
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    if (subscription) {
      const { error } = await supabase
        .from('push_subscriptions')
        .delete()
        .eq('user_id', userId)
        .eq('endpoint', subscription.endpoint);
      if (error) throw error;
      await subscription.unsubscribe();
    }
  }

  const { data, error } = await supabase
    .from('push_subscriptions')
    .select('id')
    .eq('user_id', userId)
    .limit(1);
  if (error) throw error;
  return Boolean(data?.length);
}
