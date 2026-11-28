import React from 'react';
import { getInitials } from '../constants';
import { isSafeAvatarUrl } from '../lib/validation';

interface AvatarProps {
  name: string;
  color: string;
  avatarUrl?: string;
  size?: number;
  fontSize?: number;
}

export const Avatar: React.FC<AvatarProps> = ({
  name,
  color,
  avatarUrl,
  size = 40,
  fontSize,
}) => {
  if (isSafeAvatarUrl(avatarUrl)) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        className="avatar-circle"
        style={{
          width: size,
          height: size,
          objectFit: 'cover',
          background: color,
          display: 'block',
        }}
      />
    );
  }

  return (
    <div
      className="avatar-circle"
      style={{
        width: size,
        height: size,
        background: color,
        fontSize: fontSize || Math.max(10, Math.round(size * 0.34)),
      }}
    >
      {getInitials(name)}
    </div>
  );
};
