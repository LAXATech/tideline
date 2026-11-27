import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Edit3,
  Eye,
  KeyRound,
  LogOut,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatTripDateTime, getPostStatus } from '../constants';
import { getAvatarColor, supabase } from '../lib/supabase';
import { FishingPost, UserProfile } from '../types';
import { Avatar } from './Avatar';
import { LocationAutocompleteInput } from './LocationAutocompleteInput';

interface ProfilePageProps {
  currentUser: UserProfile;
  refreshKey: number;
  onUserUpdated: (user: UserProfile) => void;
  onViewPost: (postId: string) => void;
  onEditPost: (post: FishingPost) => void;
  onDeletePost: (postId: string) => Promise<void>;
  onCreatePost: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export const ProfilePage: React.FC<ProfilePageProps> = ({
  currentUser,
  refreshKey,
  onUserUpdated,
  onViewPost,
  onEditPost,
  onDeletePost,
  onCreatePost,
  onLogout,
  onToast,
}) => {
  const [profile, setProfile] = useState<UserProfile>(currentUser);
  const [myPosts, setMyPosts] = useState<FishingPost[]>([]);
  const [totalPostsCount, setTotalPostsCount] = useState(0);
  const [hasMoreMyPosts, setHasMoreMyPosts] = useState(false);
  const [loadingMoreMyPosts, setLoadingMoreMyPosts] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Edit Profile modal
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [editName, setEditName] = useState(currentUser.name);
  const [editLocation, setEditLocation] = useState(currentUser.location || '');
  const [editBio, setEditBio] = useState(currentUser.bio || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileFormError, setProfileFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Change Password modal
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState('');

  // Delete confirmation modal
  const [deletingPost, setDeletingPost] = useState<FishingPost | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const MY_POSTS_PAGE_SIZE = 20;

  const mapMyPostRows = useCallback(
    (rows: any[], prof: UserProfile): FishingPost[] =>
      rows.map((row) => {
        const interests = Array.isArray(row.post_interests) ? row.post_interests : [];
        return {
          id: row.id,
          userId: row.user_id,
          author: {
            id: prof.id,
            name: prof.name,
            avatarColor: prof.avatarColor,
            avatarUrl: prof.avatarUrl,
          },
          title: row.title,
          location: row.location,
          fishingDate: row.fishing_date,
          fishingTime: row.fishing_time,
          description: row.description,
          interestedCount: interests.length,
          isInterested: false,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      }),
    []
  );

  const loadProfileData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [profRes, postsRes, countRes] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, name, avatar_url, bio, location, created_at')
          .eq('id', currentUser.id)
          .single(),
        supabase
          .from('posts')
          .select('id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, post_interests(user_id)')
          .eq('user_id', currentUser.id)
          .order('created_at', { ascending: false })
          .range(0, MY_POSTS_PAGE_SIZE),
        supabase
          .from('posts')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', currentUser.id),
      ]);

      if (profRes.error) throw profRes.error;
      if (postsRes.error) throw postsRes.error;

      const p = profRes.data;
      const mappedProfile: UserProfile = {
        id: p.id,
        name: p.name,
        email: currentUser.email,
        avatarUrl: p.avatar_url || '',
        bio: p.bio || '',
        location: p.location || '',
        avatarColor: getAvatarColor(p.id),
        createdAt: p.created_at,
      };
      setProfile(mappedProfile);

      const allRows = postsRes.data || [];
      setHasMoreMyPosts(allRows.length > MY_POSTS_PAGE_SIZE);
      setMyPosts(mapMyPostRows(allRows.slice(0, MY_POSTS_PAGE_SIZE), mappedProfile));
      setTotalPostsCount(countRes.count ?? allRows.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load profile');
    } finally {
      setLoading(false);
    }
  }, [currentUser.id, mapMyPostRows]);

  const loadMoreMyPosts = async () => {
    setLoadingMoreMyPosts(true);
    try {
      const offset = myPosts.length;
      const { data, error: moreErr } = await supabase
        .from('posts')
        .select('id, user_id, title, location, description, fishing_date, fishing_time, created_at, updated_at, post_interests(user_id)')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false })
        .range(offset, offset + MY_POSTS_PAGE_SIZE);

      if (moreErr) throw moreErr;
      const rows = data || [];
      setHasMoreMyPosts(rows.length > MY_POSTS_PAGE_SIZE);
      setMyPosts((prev) => [...prev, ...mapMyPostRows(rows.slice(0, MY_POSTS_PAGE_SIZE), profile)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load more posts');
    } finally {
      setLoadingMoreMyPosts(false);
    }
  };

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData, refreshKey]);

  const openEditProfile = () => {
    setEditName(profile.name);
    setEditLocation(profile.location || '');
    setEditBio(profile.bio || '');
    setProfileFormError('');
    setShowEditProfile(true);
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const extByMime: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/webp': 'webp',
    };
    const ext = extByMime[file.type];
    if (!ext) {
      setProfileFormError('Please select a PNG, JPG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProfileFormError('Profile picture must be smaller than 2 MB.');
      return;
    }

    setUploadingAvatar(true);
    setProfileFormError('');
    try {
      const filePath = `${currentUser.id}/avatar-${Date.now()}.${ext}`;

      const { error: uploadErr } = await supabase.storage
        .from('avatars')
        .upload(filePath, file, { upsert: true });

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage.from('avatars').getPublicUrl(filePath);
      const publicUrl = urlData.publicUrl;

      const { data: updatedRow, error: updateErr } = await supabase
        .from('profiles')
        .update({ avatar_url: publicUrl })
        .eq('id', currentUser.id)
        .select('id, name, avatar_url, bio, location, created_at')
        .single();

      if (updateErr) throw updateErr;

      const updatedUser: UserProfile = {
        id: updatedRow.id,
        name: updatedRow.name,
        email: currentUser.email,
        avatarUrl: updatedRow.avatar_url || '',
        bio: updatedRow.bio || '',
        location: updatedRow.location || '',
        avatarColor: getAvatarColor(updatedRow.id),
        createdAt: updatedRow.created_at,
      };
      setProfile(updatedUser);
      onUserUpdated(updatedUser);
      onToast('Profile picture updated');
    } catch (err) {
      setProfileFormError(err instanceof Error ? err.message : 'Could not upload profile picture');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileFormError('');
    try {
      const cleanName = editName.trim();
      if (!cleanName) throw new Error('Name cannot be empty.');

      const { data: updatedRow, error: updateErr } = await supabase
        .from('profiles')
        .update({
          name: cleanName,
          location: editLocation.trim(),
          bio: editBio.trim(),
        })
        .eq('id', currentUser.id)
        .select('id, name, avatar_url, bio, location, created_at')
        .single();

      if (updateErr) throw updateErr;

      const updatedUser: UserProfile = {
        id: updatedRow.id,
        name: updatedRow.name,
        email: currentUser.email,
        avatarUrl: updatedRow.avatar_url || '',
        bio: updatedRow.bio || '',
        location: updatedRow.location || '',
        avatarColor: getAvatarColor(updatedRow.id),
        createdAt: updatedRow.created_at,
      };

      setProfile(updatedUser);
      onUserUpdated(updatedUser);
      setShowEditProfile(false);
      await loadProfileData();
      onToast('Profile updated');
    } catch (err) {
      setProfileFormError(err instanceof Error ? err.message : 'Unable to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const { error: pwErr } = await supabase.auth.updateUser({ password: newPassword });
      if (pwErr) throw pwErr;
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswordModal(false);
      onToast('Password updated');
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'Could not change password');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingPost) return;
    setConfirmingDelete(true);
    try {
      await onDeletePost(deletingPost.id);
      setDeletingPost(null);
      await loadProfileData();
    } finally {
      setConfirmingDelete(false);
    }
  };

  return (
    <div className="feed-container">
      {/* Profile Info Card */}
      <section className="post-card profile-card" aria-label="Profile information">
        <div className="profile-header-row">
          <div className="profile-identity">
            <Avatar
              name={profile.name}
              color={profile.avatarColor}
              avatarUrl={profile.avatarUrl}
              size={64}
              fontSize={22}
            />
            <div style={{ minWidth: 0 }}>
              <h1 className="profile-name">{profile.name}</h1>
            </div>
          </div>

          <div className="profile-stat-pill">
            <span className="profile-stat-count">{totalPostsCount}</span>
            <span className="profile-stat-label">{totalPostsCount === 1 ? 'Post' : 'Posts'}</span>
          </div>
        </div>

        <div className="profile-details-stack">
          <div className="profile-meta-item">
            <MapPin size={14} />
            <span>{profile.location || 'Location not set'}</span>
          </div>
          {profile.bio && <p className="profile-bio">{profile.bio}</p>}
        </div>

        {/* Profile Settings Actions */}
        <div className="profile-settings-bar">
          <button type="button" className="btn btn-primary btn-sm" onClick={openEditProfile}>
            <Edit3 size={14} /> Edit Profile
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setNewPassword('');
              setConfirmPassword('');
              setPasswordError('');
              setShowPasswordModal(true);
            }}
          >
            <KeyRound size={14} /> Change Password
          </button>
          <button type="button" className="btn btn-secondary btn-sm profile-logout-btn" onClick={onLogout}>
            <LogOut size={14} /> Logout
          </button>
        </div>
      </section>

      {/* My Posts Section */}
      <section style={{ marginTop: 24 }} aria-label="My fishing posts">
        <div className="my-posts-header">
          <div>
            <h2 className="my-posts-heading">My Posts</h2>
            <p className="feed-subtitle">Manage the fishing trips you have created.</p>
          </div>
          <button type="button" className="btn btn-buoy btn-sm" onClick={onCreatePost}>
            <Plus size={14} /> Create Post
          </button>
        </div>

        {error && (
          <div className="error-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{error}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadProfileData}>
              Retry
            </button>
          </div>
        )}

        {loading && myPosts.length === 0 ? (
          <div className="empty-state">Loading your posts…</div>
        ) : myPosts.length === 0 ? (
          <div className="empty-state">
            <h3 style={{ fontFamily: 'var(--font-display)', margin: '0 0 6px' }}>
              You haven&apos;t created any posts yet
            </h3>
            <p style={{ margin: 0 }}>
              Share an upcoming fishing trip to connect with other anglers.
            </p>
          </div>
        ) : (
          <div className="posts-stack">
            {myPosts.map((post) => {
              const status = getPostStatus(post.fishingDate, post.fishingTime);
              return (
                <article key={post.id} className="post-card">
                  <div className="post-top">
                    <h3
                      className="post-title"
                      style={{ margin: 0, cursor: 'pointer' }}
                      onClick={() => onViewPost(post.id)}
                    >
                      {post.title}
                    </h3>
                    <span
                      className={`status-badge ${status === 'Upcoming' ? 'status-upcoming' : 'status-completed'}`}
                    >
                      {status}
                    </span>
                  </div>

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
                        onClick={() => onViewPost(post.id)}
                      >
                        <Eye size={14} /> View
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onEditPost(post)}
                      >
                        <Edit3 size={14} /> Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: '#a53a19' }}
                        onClick={() => setDeletingPost(post)}
                      >
                        <Trash2 size={14} /> Delete
                      </button>
                    </div>
                    {post.interestedCount > 0 && (
                      <span className="author-meta">{post.interestedCount} interested</span>
                    )}
                  </div>
                </article>
              );
            })}
            {hasMoreMyPosts && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ alignSelf: 'center', marginTop: 4 }}
                onClick={loadMoreMyPosts}
                disabled={loadingMoreMyPosts}
              >
                {loadingMoreMyPosts ? 'Loading…' : 'Load More Posts'}
              </button>
            )}
          </div>
        )}
      </section>

      {/* Edit Profile Modal */}
      {showEditProfile && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Edit Profile">
          <div className="modal-panel" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <div>
                <h2>Edit Profile</h2>
                <p className="form-hint" style={{ margin: '4px 0 0' }}>
                  Update your profile picture, name, location, and short bio.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowEditProfile(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {profileFormError && <div className="error-banner">{profileFormError}</div>}

            <form onSubmit={handleSaveProfile} className="form-grid">
              <div className="form-field full" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar
                  name={editName || profile.name}
                  color={profile.avatarColor}
                  avatarUrl={profile.avatarUrl}
                  size={48}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: 'none' }}
                  onChange={handleAvatarChange}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={uploadingAvatar}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Camera size={14} /> {uploadingAvatar ? 'Uploading…' : 'Change Photo'}
                </button>
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="profile-name">
                  User name
                </label>
                <input
                  id="profile-name"
                  className="input-field"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                />
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="profile-location">
                  Location
                </label>
                <LocationAutocompleteInput
                  id="profile-location"
                  placeholder="Search city, harbor, or beach…"
                  value={editLocation}
                  onChange={setEditLocation}
                />
              </div>

              <div className="form-field full">
                <label className="form-label" htmlFor="profile-bio">
                  Short bio (optional)
                </label>
                <textarea
                  id="profile-bio"
                  className="textarea-field"
                  rows={3}
                  placeholder="A quick note about your fishing interests…"
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                />
              </div>

              <div className="form-field full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEditProfile(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingProfile}>
                  {savingProfile ? 'Saving…' : 'Save Profile'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showPasswordModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Change Password">
          <div className="modal-panel" style={{ maxWidth: 440 }}>
            <div className="modal-header">
              <div>
                <h2>Change Password</h2>
                <p className="form-hint" style={{ margin: '4px 0 0' }}>
                  Choose a new password for your account.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowPasswordModal(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {passwordError && <div className="error-banner">{passwordError}</div>}

            <form onSubmit={handleChangePassword} className="form-grid">
              <div className="form-field full">
                <label className="form-label" htmlFor="new-password">
                  New Password
                </label>
                <input
                  id="new-password"
                  className="input-field"
                  type="password"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
              <div className="form-field full">
                <label className="form-label" htmlFor="confirm-password">
                  Confirm New Password
                </label>
                <input
                  id="confirm-password"
                  className="input-field"
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
              <div className="form-field full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowPasswordModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingPassword}>
                  {savingPassword ? 'Updating…' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deletingPost && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm delete post">
          <div className="modal-panel" style={{ maxWidth: 420 }}>
            <div className="modal-header">
              <h2>Delete Post</h2>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDeletingPost(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: '0 0 18px', color: 'var(--ink-driftwood)', fontSize: 14.5 }}>
              Are you sure you want to delete <strong>{deletingPost.title}</strong>? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setDeletingPost(null)}
                disabled={confirmingDelete}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-buoy"
                onClick={handleConfirmDelete}
                disabled={confirmingDelete}
              >
                {confirmingDelete ? 'Deleting…' : 'Delete Post'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
