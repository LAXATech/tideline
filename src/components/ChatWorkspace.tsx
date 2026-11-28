import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCheck, ChevronLeft, Contact, Mail, MapPin, MessageSquare, Phone, Send, X } from 'lucide-react';
import { formatRelativeTime } from '../constants';
import { toSafeErrorMessage } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { isValidEmail, isValidPhone } from '../lib/validation';
import { ChatMessage, ChatPeer, ConversationSummary, UserProfile } from '../types';
import { Avatar } from './Avatar';
import { LocationAutocompleteInput } from './LocationAutocompleteInput';

interface ChatWorkspaceProps {
  currentUser: UserProfile;
  conversations: ConversationSummary[];
  messages: ChatMessage[];
  activePeer: ChatPeer | null;
  activeRelatedPostTitle: string | null;
  activeRelatedPostId: string | null;
  mobileThreadOpen: boolean;
  onSelectPeer: (peer: ChatPeer, relatedPostTitle?: string | null) => void;
  onMobileBack: () => void;
  onMessageSent: (msg: ChatMessage) => void;
  onToast: (msg: string) => void;
  onViewProfile: (peerId: string) => void;
}

function StatusTicks({ status, mine }: { status: ChatMessage['status']; mine: boolean }) {
  if (!mine) return null;
  const label = status === 'seen' ? 'Seen' : status === 'delivered' ? 'Delivered' : 'Sent';
  const color = status === 'seen' ? '#176A6E' : 'var(--ink-mist)';
  return (
    <span title={label} aria-label={label} style={{ display: 'inline-flex', color }}>
      {status === 'sent' ? <Check size={13} /> : <CheckCheck size={13} />}
    </span>
  );
}

export const ChatWorkspace: React.FC<ChatWorkspaceProps> = ({
  currentUser,
  conversations,
  messages,
  activePeer,
  activeRelatedPostTitle,
  activeRelatedPostId,
  mobileThreadOpen,
  onSelectPeer,
  onMobileBack,
  onMessageSent,
  onToast,
  onViewProfile,
}) => {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sheet, setSheet] = useState<'none' | 'location' | 'contact'>('none');
  const [error, setError] = useState('');

  // Simple location share state
  const [locationText, setLocationText] = useState('');
  const [locationNote, setLocationNote] = useState('');

  // Simple contact share state
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState(currentUser.email || '');
  const [contactNote, setContactNote] = useState('');

  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setContactEmail(currentUser.email || '');
  }, [currentUser.email]);

  const threadMessages = useMemo(() => {
    if (!activePeer) return [];
    return messages.filter(
      (m) =>
        (m.senderId === currentUser.id && m.receiverId === activePeer.id) ||
        (m.senderId === activePeer.id && m.receiverId === currentUser.id)
    );
  }, [messages, activePeer, currentUser.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadMessages.length, activePeer?.id]);

  const sendMessage = async (
    kind: 'text' | 'location_share' | 'contact_share',
    messageText: string,
    extra: { locationText?: string | null; contactInfo?: string | null } = {}
  ) => {
    if (!activePeer) return;
    setSending(true);
    setError('');
    try {
      const { data: insertedRow, error: insertErr } = await supabase
        .from('messages')
        .insert({
          sender_id: currentUser.id,
          receiver_id: activePeer.id,
          post_id: activeRelatedPostId,
          kind,
          message: messageText,
          location_text: extra.locationText || null,
          contact_info: extra.contactInfo || null,
        })
        .select('id, sender_id, receiver_id, post_id, kind, message, location_text, contact_info, status, read_at, created_at')
        .single();
      if (insertErr || !insertedRow) throw insertErr || new Error('Message not saved');

      onMessageSent({
        id: insertedRow.id,
        senderId: insertedRow.sender_id,
        receiverId: insertedRow.receiver_id,
        postId: insertedRow.post_id,
        kind: (insertedRow.kind as ChatMessage['kind']) || 'text',
        message: insertedRow.message,
        locationText: insertedRow.location_text,
        contactInfo: insertedRow.contact_info,
        status: (insertedRow.status as ChatMessage['status']) || 'sent',
        readAt: insertedRow.read_at,
        createdAt: insertedRow.created_at,
      });
      if (kind === 'text') setDraft('');
      if (kind === 'location_share') {
        setLocationText('');
        setLocationNote('');
        onToast('Fishing location shared');
      }
      if (kind === 'contact_share') {
        setContactPhone('');
        setContactNote('');
        onToast('Contact info shared');
      }
      setSheet('none');
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Unable to send message'));
    } finally {
      setSending(false);
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    if (clean.length > 2000) {
      setError('Message must be at most 2000 characters.');
      return;
    }
    sendMessage('text', clean);
  };

  const handleShareLocation = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLoc = locationText.trim();
    const cleanNote = locationNote.trim();
    if (!cleanLoc) return;
    if (cleanLoc.length > 200) {
      setError('Shared location must be at most 200 characters.');
      return;
    }
    const notePart = cleanNote ? ` — ${cleanNote.slice(0, 150)}` : '';
    const fullMsg = `Shared fishing location: ${cleanLoc}${notePart}`.slice(0, 2000);
    sendMessage('location_share', fullMsg, {
      locationText: cleanLoc,
    });
  };

  const handleShareContact = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = contactPhone.trim();
    const cleanEmail = contactEmail.trim();
    const cleanNote = contactNote.trim();

    if (cleanPhone && !isValidPhone(cleanPhone)) {
      setError('Please enter a valid phone number.');
      return;
    }
    if (cleanEmail && !isValidEmail(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    const parts = [
      cleanPhone ? `Phone: ${cleanPhone}` : '',
      cleanEmail ? `Email: ${cleanEmail}` : '',
      cleanNote ? `Note: ${cleanNote}` : '',
    ].filter(Boolean);
    if (parts.length === 0) return;

    const combined = parts.join(' | ');
    if (combined.length > 500) {
      setError('Shared contact information must be at most 500 characters.');
      return;
    }
    sendMessage('contact_share', `${currentUser.name} shared contact info`, {
      contactInfo: combined,
    });
  };

  return (
    <div className={`chat-shell ${mobileThreadOpen && activePeer ? 'mobile-thread-open' : ''}`}>
      <aside className="chat-sidebar">
        <div className="chat-sidebar-head">
          <strong style={{ fontSize: 15 }}>Messages</strong>
        </div>

        <div className="chat-thread-list">
          {conversations.length === 0 ? (
            <div style={{ padding: 20, fontSize: 13.5, color: 'var(--ink-driftwood)' }}>
              No conversations yet. Click Chat on any post in the feed to start messaging.
            </div>
          ) : (
            conversations.map((conv) => (
              <button
                key={conv.peer.id}
                type="button"
                className={`chat-thread-item ${conv.peer.id === activePeer?.id ? 'active' : ''}`}
                onClick={(e) => {
                  const target = e.target as HTMLElement;
                  if (target.className.includes('nav-badge')) return;
                  if (target.tagName === 'IMG' || target.tagName === 'SVG' || target.tagName === 'STRONG') {
                    onViewProfile(conv.peer.id);
                    return;
                  }
                  onSelectPeer(conv.peer, conv.relatedPostTitle);
                }}
              >
                <Avatar
                  name={conv.peer.name}
                  color={conv.peer.avatarColor}
                  avatarUrl={conv.peer.avatarUrl}
                  size={38}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong
                      style={{
                        fontSize: 14,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        fontWeight: conv.unreadCount > 0 ? 800 : 700,
                      }}
                    >
                      {conv.peer.name}
                    </strong>
                    {conv.unreadCount > 0 && (
                      <span className="nav-badge" style={{ flexShrink: 0 }}>
                        {conv.unreadCount > 99 ? '99+' : conv.unreadCount}
                      </span>
                    )}
                  </div>
                  {conv.lastMessage && (
                    <div
                      style={{
                        fontSize: 12.5,
                        color: 'var(--ink-driftwood)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        marginTop: 2,
                      }}
                    >
                      {conv.lastMessage.kind === 'location_share'
                        ? 'Shared fishing location'
                        : conv.lastMessage.kind === 'contact_share'
                          ? 'Shared contact info'
                          : conv.lastMessage.message}
                    </div>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      <section className="chat-main">
        {!activePeer ? (
          <div className="empty-state" style={{ margin: 'auto', border: 'none', background: 'transparent' }}>
            <MessageSquare size={28} color="#176A6E" style={{ marginBottom: 8 }} />
            <h3 style={{ fontFamily: 'var(--font-display)', margin: '0 0 6px' }}>Select a conversation</h3>
            <p style={{ margin: 0, fontSize: 14 }}>
              Send messages, share your fishing location, or share your contact info to plan a trip.
            </p>
          </div>
        ) : (
          <>
            <header className="chat-main-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm mobile-chat-back"
                  onClick={onMobileBack}
                  aria-label="Back to conversations"
                >
                  <ChevronLeft size={18} />
                </button>
                <Avatar
                  name={activePeer.name}
                  color={activePeer.avatarColor}
                  avatarUrl={activePeer.avatarUrl}
                  size={38}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {activePeer.name}
                  </div>
                  {activeRelatedPostTitle && (
                    <div className="author-meta" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      Re: {activeRelatedPostTitle}
                    </div>
                  )}
                </div>
              </div>
            </header>

            <div className="chat-messages">
              {threadMessages.length === 0 ? (
                <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--ink-driftwood)', fontSize: 13.5 }}>
                  Say hello to {activePeer.name} and start planning your fishing trip.
                </div>
              ) : null}

              {threadMessages.map((m) => {
                const mine = m.senderId === currentUser.id;
                return (
                  <div key={m.id} className={`msg-row ${mine ? 'mine' : 'theirs'}`}>
                    {m.kind === 'text' && <div className="msg-bubble">{m.message}</div>}

                    {m.kind === 'location_share' && (
                      <div className="msg-card">
                        <div className="msg-card-head" style={{ color: 'var(--accent-buoy)' }}>
                          <MapPin size={15} />
                          Fishing Location
                        </div>
                        <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                          {m.locationText || m.message}
                        </div>
                        {m.locationText && m.message.includes(' — ') && (
                          <div style={{ fontSize: 13, color: 'var(--ink-driftwood)', marginTop: 4 }}>
                            {m.message.split(' — ').slice(1).join(' — ')}
                          </div>
                        )}
                      </div>
                    )}

                    {m.kind === 'contact_share' && (
                      <div className="msg-card" style={{ borderColor: 'var(--accent-seaglass)' }}>
                        <div className="msg-card-head" style={{ color: 'var(--accent-seaglass)' }}>
                          <Contact size={15} />
                          Contact Info
                        </div>
                        {(m.contactInfo || m.message)
                          .split(' | ')
                          .map((part, idx) => (
                            <div
                              key={idx}
                              style={{
                                fontSize: 13.5,
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                marginBottom: 3,
                              }}
                            >
                              {part.startsWith('Phone:') && <Phone size={13} color="#176A6E" />}
                              {part.startsWith('Email:') && <Mail size={13} color="#176A6E" />}
                              <span>{part}</span>
                            </div>
                          ))}
                      </div>
                    )}

                    <span className="msg-time">
                      {formatRelativeTime(m.createdAt)}
                      <StatusTicks status={m.status} mine={mine} />
                    </span>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {error && (
              <div className="error-banner" style={{ margin: '0 16px 8px' }}>
                {error}
              </div>
            )}

            {sheet === 'location' && (
              <form className="chat-sheet" onSubmit={handleShareLocation}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={15} color="#C65830" /> Share Fishing Location
                  </strong>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSheet('none')} aria-label="Close">
                    <X size={15} />
                  </button>
                </div>
                <div className="form-grid" style={{ gap: 10 }}>
                  <div className="form-field full">
                    <label className="form-label" htmlFor="chat-location-input">
                      Fishing location
                    </label>
                    <LocationAutocompleteInput
                      id="chat-location-input"
                      required
                      dropdownDirection="up"
                      placeholder="Search beach, pier, harbor, or city…"
                      value={locationText}
                      onChange={setLocationText}
                    />
                  </div>
                  <div className="form-field full">
                    <label className="form-label" htmlFor="chat-location-note">
                      Meetup note (optional)
                    </label>
                    <input
                      id="chat-location-note"
                      className="input-field"
                      maxLength={150}
                      placeholder="e.g. Meet by the parking lot at 6:15 AM"
                      value={locationNote}
                      onChange={(e) => setLocationNote(e.target.value)}
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheet('none')}>
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-buoy btn-sm" disabled={sending || !locationText.trim()}>
                    Send Location
                  </button>
                </div>
              </form>
            )}

            {sheet === 'contact' && (
              <form className="chat-sheet" onSubmit={handleShareContact}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <strong style={{ fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Contact size={15} color="#176A6E" /> Share Contact Info
                  </strong>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSheet('none')} aria-label="Close">
                    <X size={15} />
                  </button>
                </div>
                <div className="form-grid" style={{ gap: 10 }}>
                  <div className="form-field">
                    <label className="form-label" htmlFor="chat-contact-phone">
                      Phone / WhatsApp
                    </label>
                    <input
                      id="chat-contact-phone"
                      className="input-field"
                      maxLength={30}
                      placeholder="e.g. (831) 555-0142"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label className="form-label" htmlFor="chat-contact-email">
                      Email
                    </label>
                    <input
                      id="chat-contact-email"
                      className="input-field"
                      type="email"
                      maxLength={254}
                      placeholder="you@example.com"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                    />
                  </div>
                  <div className="form-field full">
                    <label className="form-label" htmlFor="chat-contact-note">
                      Note (optional)
                    </label>
                    <input
                      id="chat-contact-note"
                      className="input-field"
                      maxLength={150}
                      placeholder="e.g. Text me when you arrive"
                      value={contactNote}
                      onChange={(e) => setContactNote(e.target.value)}
                    />
                    <span className="form-hint">
                      Shared voluntarily — only visible to {activePeer.name} in this private chat.
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSheet('none')}>
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={sending || (!contactPhone.trim() && !contactEmail.trim())}
                  >
                    Send Contact Info
                  </button>
                </div>
              </form>
            )}

            <div className="chat-action-bar">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSheet(sheet === 'location' ? 'none' : 'location')}
              >
                <MapPin size={14} color="#C65830" /> Share Location
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSheet(sheet === 'contact' ? 'none' : 'contact')}
              >
                <Contact size={14} color="#176A6E" /> Share Contact Info
              </button>
            </div>

            <form className="chat-composer" onSubmit={handleSendText}>
              <input
                className="input-field"
                style={{ flex: 1, borderRadius: 'var(--radius-pill)' }}
                maxLength={2000}
                placeholder={`Message ${activePeer.name}…`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={sending || !draft.trim()}>
                <Send size={15} /> Send
              </button>
            </form>
          </>
        )}
      </section>
    </div>
  );
};
