import React from 'react';
import { getInitials } from '../constants';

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
  if (avatarUrl) {
    return (
      <img
        src={avatarUrl}
        alt={name}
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
