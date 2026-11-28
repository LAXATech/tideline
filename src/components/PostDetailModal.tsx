import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Edit3, MapPin, MessageSquare, Trash2, Users, X } from 'lucide-react';
import { formatRelativeTime, formatTripDateTime } from '../constants';
import { toSafeErrorMessage } from '../lib/errors';
import { getAvatarColor, supabase } from '../lib/supabase';
import { FishingPost, InterestedUserItem, UserProfile } from '../types';
import { Avatar } from './Avatar';

interface PostDetailModalProps {
  postId: string;
  currentUser: UserProfile;
  onClose: () => void;
  onToggleInterest: (post: FishingPost) => Promise<void>;
  onStartChat: (peerId: string, post: FishingPost) => void;
  onEdit: (post: FishingPost) => void;
  onDelete: (postId: string) => Promise<void>;
}

export const PostDetailModal: React.FC<PostDetailModalProps> = ({
  postId,
  currentUser,
  onClose,
  onToggleInterest,
  onStartChat,
  onEdit,
  onDelete,
}) => {
  const [post, setPost] = useState<FishingPost | null>(null);
  const [interestedUsers, setInterestedUsers] = useState<InterestedUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: postRow, error: postErr } = await supabase
        .from('posts')
        .select('id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, profiles:user_id(id, name, avatar_url)')
        .eq('id', postId)
        .single();

      if (postErr || !postRow) {
        throw new Error('Post not found');
      }

      const { data: interestRows, error: intErr } = await supabase
        .from('post_interests')
        .select('user_id, created_at, profiles:user_id(id, name, avatar_url)')
        .eq('post_id', postId)
        .order('created_at', { ascending: false });

      if (intErr) throw intErr;

      const mappedInterests: InterestedUserItem[] = (interestRows || []).map((row) => {
        const prof = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
        const uid = prof?.id || row.user_id;
        return {
          id: uid,
          name: prof?.name || 'Angler',
          avatarColor: getAvatarColor(uid),
          avatarUrl: prof?.avatar_url || '',
          createdAt: row.created_at,
        };
      });

      const authorProf = Array.isArray(postRow.profiles) ? postRow.profiles[0] : postRow.profiles;
      const authorId = authorProf?.id || postRow.user_id;

      setInterestedUsers(mappedInterests);
      setPost({
        id: postRow.id,
        userId: postRow.user_id,
        author: {
          id: authorId,
          name: authorProf?.name || 'Angler',
          avatarColor: getAvatarColor(authorId),
          avatarUrl: authorProf?.avatar_url || '',
        },
        title: postRow.title,
        location: postRow.location,
        fishingDate: postRow.fishing_date,
        fishingTime: postRow.fishing_time,
        description: postRow.description,
        interestedCount: mappedInterests.length,
        isInterested: mappedInterests.some((u) => u.id === currentUser.id),
        createdAt: postRow.created_at,
        updatedAt: postRow.updated_at,
      });
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Unable to load post details'));
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, postId]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const handleInterestClick = async () => {
    if (!post) return;
    await onToggleInterest(post);
    await loadDetail();
  };

  const isOwn = post ? currentUser.id === post.userId : false;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Fishing post details">
      <div className="modal-panel" style={{ maxWidth: 560 }}>
        <div className="modal-header">
          <div>
            <h2>{post ? post.title : 'Trip Details'}</h2>
            {post && (
              <p className="form-hint" style={{ margin: '4px 0 0' }}>
                Posted by {post.author.name} · {formatRelativeTime(post.createdAt)}
              </p>
            )}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        {loading ? (
          <div style={{ padding: '20px 0', color: 'var(--ink-driftwood)' }}>Loading details…</div>
        ) : (
          post && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="trip-logistics" style={{ marginBottom: 0 }}>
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

              <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6 }}>{post.description}</p>

              <div>
                <h4 style={{ margin: '0 0 8px', fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Users size={15} color="#176A6E" />
                  Interested People ({interestedUsers.length})
                </h4>
                {interestedUsers.length === 0 ? (
                  <p className="form-hint" style={{ margin: 0 }}>
                    No one has marked interested yet.
                  </p>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {interestedUsers.map((u) => (
                      <div key={u.id} className="privacy-note-pill" style={{ padding: '5px 10px', gap: 8 }}>
                        <Avatar name={u.name} color={u.avatarColor} avatarUrl={u.avatarUrl} size={22} />
                        <strong>{u.name}</strong>
                        {currentUser.id !== u.id && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: '2px 8px' }}
                            onClick={() => {
                              onStartChat(u.id, post);
                              onClose();
                            }}
                          >
                            Chat
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="post-footer" style={{ paddingTop: 14 }}>
                {isOwn ? (
                  confirmDelete ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
                      <span className="form-hint">Delete this post?</span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmDelete(false)}>
                        Cancel
                      </button>
                      <button
                        type="button"
                        className="btn btn-buoy btn-sm"
                        onClick={async () => {
                          await onDelete(post.id);
                          onClose();
                        }}
                      >
                        Confirm Delete
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          onEdit(post);
                          onClose();
                        }}
                      >
                        <Edit3 size={14} /> Edit Post
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: '#a53a19' }}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </div>
                  )
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`btn btn-sm ${post.isInterested ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={handleInterestClick}
                    >
                      {post.isInterested ? 'Interested ✓' : "I'm Interested"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-buoy btn-sm"
                      onClick={() => {
                        onStartChat(post.userId, post);
                        onClose();
                      }}
                    >
                      <MessageSquare size={14} /> Chat with {post.author.name.split(' ')[0]}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
};
