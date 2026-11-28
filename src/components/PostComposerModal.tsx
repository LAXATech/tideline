import React, { useState } from 'react';
import { X } from 'lucide-react';
import { normalizeTimeInput } from '../constants';
import { toSafeErrorMessage } from '../lib/errors';
import { supabase } from '../lib/supabase';
import { FishingPost, UserProfile } from '../types';
import { LocationAutocompleteInput } from './LocationAutocompleteInput';

interface PostComposerModalProps {
  currentUser: UserProfile;
  editingPost?: FishingPost | null;
  onClose: () => void;
  onSaved: (wasEdit: boolean) => void;
}

export const PostComposerModal: React.FC<PostComposerModalProps> = ({
  currentUser,
  editingPost,
  onClose,
  onSaved,
}) => {
  const today = new Date();
  const defaultDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const [title, setTitle] = useState(editingPost?.title || '');
  const [location, setLocation] = useState(editingPost?.location || '');
  const [fishingDate, setFishingDate] = useState(editingPost?.fishingDate || defaultDate);
  const [fishingTime, setFishingTime] = useState(
    editingPost?.fishingTime ? normalizeTimeInput(editingPost.fishingTime) : '06:30'
  );
  const [description, setDescription] = useState(editingPost?.description || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fishingTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const cleanTitle = title.trim();
      const cleanLocation = location.trim();
      const cleanDescription = description.trim();
      if (!cleanTitle || !cleanLocation || !fishingDate || !fishingTime || !cleanDescription) {
        throw new Error('All fields are required.');
      }

      if (editingPost) {
        const { error: updateErr } = await supabase
          .from('posts')
          .update({
            title: cleanTitle,
            location: cleanLocation,
            fishing_date: fishingDate,
            fishing_time: fishingTime,
            fishing_timezone: fishingTimezone,
            description: cleanDescription,
          })
          .eq('id', editingPost.id)
          .eq('user_id', currentUser.id);

        if (updateErr) throw updateErr;
      } else {
        const { error: insertErr } = await supabase.from('posts').insert({
          user_id: currentUser.id,
          title: cleanTitle,
          location: cleanLocation,
          fishing_date: fishingDate,
          fishing_time: fishingTime,
          fishing_timezone: fishingTimezone,
          description: cleanDescription,
        });

        if (insertErr) throw insertErr;
      }

      onSaved(Boolean(editingPost));
      onClose();
    } catch (err) {
      setError(toSafeErrorMessage(err, 'Could not save post'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={editingPost ? 'Edit Post' : 'Create Post'}
    >
      <div className="modal-panel" style={{ maxWidth: 520 }}>
        <div className="modal-header">
          <div>
            <h2>{editingPost ? 'Edit Fishing Post' : 'Create a Fishing Post'}</h2>
            <p className="form-hint" style={{ margin: '4px 0 0' }}>
              Share your fishing trip so others can join and chat with you.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit} className="form-grid">
          <div className="form-field full">
            <label className="form-label" htmlFor="post-title">
              Fishing trip title or activity name
            </label>
            <input
              id="post-title"
              className="input-field"
              required
              maxLength={120}
              placeholder="e.g. Saturday morning surfcasting"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="post-location">
              Location
            </label>
            <LocationAutocompleteInput
              id="post-location"
              required
              placeholder="Search beach, wharf, lake, or city…"
              value={location}
              onChange={setLocation}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="post-date">
              Date
            </label>
            <input
              id="post-date"
              className="input-field"
              type="date"
              required
              value={fishingDate}
              onChange={(e) => setFishingDate(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="form-label" htmlFor="post-time">
              Time
            </label>
            <input
              id="post-time"
              className="input-field"
              type="time"
              required
              value={fishingTime}
              onChange={(e) => setFishingTime(e.target.value)}
            />
          </div>

          <div className="form-field full">
            <label className="form-label" htmlFor="post-description">
              Short description
            </label>
            <textarea
              id="post-description"
              className="textarea-field"
              required
              rows={3}
              maxLength={2000}
              placeholder="What kind of fishing you're planning, meetup vibe, or anything helpful to know."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="form-field full" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : editingPost ? 'Save Changes' : 'Publish Post'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
