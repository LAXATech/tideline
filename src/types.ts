export interface UserProfile {
  id: string;
  name: string;
  email: string;
  avatarUrl: string;
  bio: string;
  location: string;
  avatarColor: string;
  createdAt: string;
}

export interface FishingPost {
  id: string;
  userId: string;
  author: {
    id: string;
    name: string;
    avatarColor: string;
    avatarUrl: string;
  };
  title: string;
  location: string;
  fishingDate: string;
  fishingTime: string;
  description: string;
  interestedCount: number;
  isInterested: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InterestedUserItem {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl: string;
  createdAt: string;
}

export interface ChatPeer {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl: string;
}

export type MessageStatus = 'sent' | 'delivered' | 'seen';

export interface ChatMessage {
  id: string;
  senderId: string;
  receiverId: string;
  postId: string | null;
  kind: 'text' | 'location_share' | 'contact_share';
  message: string;
  locationText: string | null;
  contactInfo: string | null;
  status: MessageStatus;
  readAt: string | null;
  createdAt: string;
}

export interface ConversationSummary {
  peer: ChatPeer;
  lastMessage: ChatMessage | null;
  relatedPostTitle: string | null;
  unreadCount: number;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorId: string;
  postId: string | null;
  title: string;
  body: string;
  type: string;
  isRead: boolean;
  createdAt: string;
}

export interface PushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  expirationTime: string | null;
  deviceName: string;
}

export interface PushSettings {
  enabled: boolean;
  interests: boolean;
  messages: boolean;
  tripReminders: boolean;
}
