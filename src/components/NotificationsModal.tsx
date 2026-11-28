import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, X } from 'lucide-react';
import { formatRelativeTime } from '../constants';
import {
  DEFAULT_PUSH_PREFERENCES,
  PushPreferences,
  disablePushNotifications,
  enablePushNotifications,
  hasPushSubscription,
  pushCapabilityError,
  readPushPreferences,
  savePushPreferences,
} from '../lib/pushNotifications';
import { AppNotification } from '../types';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface NotificationsModalProps {
  currentUserId: string;
  notifications: AppNotification[];
  unreadNotificationsCount: number;
  onClose: () => void;
  onMarkAllRead: () => void;
  onSelectNotification: (notification: AppNotification) => void;
  onToast: (msg: string) => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  currentUserId,
  notifications,
  unreadNotificationsCount,
  onClose,
  onMarkAllRead,
  onSelectNotification,
  onToast,
}) => {
  const [pushPreferences, setPushPreferences] = useState<PushPreferences>(DEFAULT_PUSH_PREFERENCES);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState('');
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [isAppInstalled, setIsAppInstalled] = useState(false);

  useEffect(() => {
    const standaloneQuery = window.matchMedia('(display-mode: standalone)');
    const updateInstalledState = () => {
      const isIOSStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsAppInstalled(standaloneQuery.matches || isIOSStandalone);
    };
    const handleAppInstalled = () => {
      setIsAppInstalled(true);
      setInstallPrompt(null);
      window.__tidelineInstallPrompt = undefined;
    };
    const handleInstallPrompt = (event: Event) => {
      const promptEvent = window.__tidelineInstallPrompt || (event as InstallPromptEvent);
      setInstallPrompt(promptEvent as InstallPromptEvent);
    };

    updateInstalledState();
    standaloneQuery.addEventListener('change', updateInstalledState);
    window.addEventListener('appinstalled', handleAppInstalled);
    if (window.__tidelineInstallPrompt) {
      setInstallPrompt(window.__tidelineInstallPrompt as InstallPromptEvent);
    }
    window.addEventListener('tideline-install-available', handleInstallPrompt);
    return () => {
      standaloneQuery.removeEventListener('change', updateInstalledState);
      window.removeEventListener('appinstalled', handleAppInstalled);
      window.removeEventListener('tideline-install-available', handleInstallPrompt);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setPushError('');
    const unsupportedReason = pushCapabilityError();
    if (unsupportedReason) {
      setPushSubscribed(false);
      setPushPreferences(DEFAULT_PUSH_PREFERENCES);
      return;
    }

    Promise.all([readPushPreferences(currentUserId), hasPushSubscription(currentUserId)])
      .then(([preferences, subscribed]) => {
        if (!active) return;
        setPushPreferences(preferences);
        setPushSubscribed(subscribed);
      })
      .catch(() => {
        if (active) setPushError('Could not load notification settings.');
      });
    return () => {
      active = false;
    };
  }, [currentUserId]);

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushError('');
    try {
      await enablePushNotifications(currentUserId);
      const next = { ...pushPreferences, enabled: true };
      await savePushPreferences(currentUserId, next);
      setPushPreferences(next);
      setPushSubscribed(true);
      onToast('Push notifications enabled');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Could not enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setPushError('');
    try {
      const enabledOnOtherDevices = await disablePushNotifications(currentUserId);
      const next = { ...pushPreferences, enabled: enabledOnOtherDevices };
      await savePushPreferences(currentUserId, next);
      setPushPreferences(next);
      setPushSubscribed(false);
      onToast(enabledOnOtherDevices ? 'Push notifications disabled on this device' : 'Push notifications disabled');
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Could not update push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const updatePushPreference = async (key: 'interests' | 'messages' | 'tripReminders', value: boolean) => {
    const next = { ...pushPreferences, [key]: value };
    setPushPreferences(next);
    setPushError('');
    try {
      await savePushPreferences(currentUserId, next);
    } catch {
      setPushPreferences(pushPreferences);
      setPushError('Could not save your notification preference.');
    }
  };

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setIsAppInstalled(true);
    window.__tidelineInstallPrompt = undefined;
    setInstallPrompt(null);
  };

  const capabilityError = pushCapabilityError();

  const deviceNotificationsCard = (
    <section
      className="post-card"
      style={{
        marginTop: 16,
        padding: 18,
      }}
      aria-label="Notification settings"
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Bell size={17} color="#176A6E" />
        <h3 style={{ margin: 0, fontSize: 16 }}>Notifications on this device</h3>
      </div>
      <p className="form-hint" style={{ margin: '0 0 12px' }}>
        Push alerts can arrive when Tideline is closed. Your browser will ask permission only when you enable them.
      </p>

      {capabilityError ? (
        <div className="form-hint">{capabilityError}</div>
      ) : pushSubscribed && pushPreferences.enabled ? (
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleDisablePush} disabled={pushBusy}>
          {pushBusy ? 'Updating…' : 'Disable on this device'}
        </button>
      ) : (
        <button type="button" className="btn btn-primary btn-sm" onClick={handleEnablePush} disabled={pushBusy}>
          <Bell size={14} /> {pushBusy ? 'Enabling…' : 'Enable Notifications'}
        </button>
      )}

      {pushSubscribed && pushPreferences.enabled && (
        <div style={{ display: 'grid', gap: 8, marginTop: 14 }}>
          <label className="form-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={pushPreferences.interests}
              disabled={pushBusy}
              onChange={(event) => updatePushPreference('interests', event.target.checked)}
            />
            Interest on my fishing posts
          </label>
          <label className="form-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={pushPreferences.messages}
              disabled={pushBusy}
              onChange={(event) => updatePushPreference('messages', event.target.checked)}
            />
            Private messages
          </label>
          <label className="form-hint" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={pushPreferences.tripReminders}
              disabled={pushBusy}
              onChange={(event) => updatePushPreference('tripReminders', event.target.checked)}
            />
            Fishing trip reminders (about 24 hours before)
          </label>
        </div>
      )}

      {pushError && <div className="error-banner" style={{ marginTop: 10 }}>{pushError}</div>}

      {!isAppInstalled && (
        <div style={{ borderTop: '1px solid var(--border-hairline)', marginTop: 14, paddingTop: 12 }}>
          {installPrompt ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleInstallApp}>
              Install Tideline
            </button>
          ) : (
            <p className="form-hint" style={{ margin: 0 }}>
              To install, use your browser&apos;s “Install app” option. On iPhone/iPad, open Tideline in Safari and choose Share → Add to Home Screen.
            </p>
          )}
        </div>
      )}
    </section>
  );

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Notifications">
      <div className="modal-panel" style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <div>
            <h2>Notifications</h2>
            <p className="form-hint" style={{ margin: '4px 0 0' }}>
              Updates when someone shows interest in your posts.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {unreadNotificationsCount > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={onMarkAllRead}>
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={onClose}
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {notifications.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 18px' }}>
            <Bell size={22} color="#176A6E" style={{ marginBottom: 6 }} />
            <div style={{ fontWeight: 600 }}>No notifications yet</div>
            <div className="form-hint">
              You will be notified here when someone clicks Interested on your trip post.
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelectNotification(n)}
                className="post-card"
                style={{
                  textAlign: 'left',
                  padding: '12px 14px',
                  borderColor: n.isRead ? 'var(--border-hairline)' : 'var(--accent-seaglass)',
                  background: n.isRead ? 'var(--bg-card)' : '#F0F7F7',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>{n.title}</strong>
                  <span className="author-meta" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                    {formatRelativeTime(n.createdAt)}
                  </span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--ink-driftwood)', marginTop: 3 }}>{n.body}</div>
              </button>
            ))}
          </div>
        )}

        {deviceNotificationsCard}

        <section className="post-card" style={{ marginTop: 12, padding: 18 }} aria-label="Privacy and data rights">
          <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>Privacy &amp; Your Data</h3>
          <p className="form-hint" style={{ margin: 0, lineHeight: 1.55 }}>
            Your email address is private and never shown to other users. Contact information is only shared when you choose to send it in a private chat. You can permanently erase your account, posts, messages, notifications, and avatar files anytime using Delete Account on your Profile page.
          </p>
        </section>
      </div>
    </div>
  );
};
