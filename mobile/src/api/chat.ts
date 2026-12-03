import { api, mediaUrl } from "./client";

export type ChatPerson = { _id: string; name: string; role?: string; roleLabel?: string; profileImageUrl?: string };

export type Receipt = { user: string; at?: string };

export type SharedProperty = {
  inventoryId: string;
  title?: string;
  location?: string;
  price?: number;
  status?: string;
  image?: string;
};

export type ChatMessage = {
  _id: string;
  room: string;
  sender: ChatPerson | null;
  type?: "text" | "property" | "media" | "system" | string;
  text?: string;
  sharedProperty?: SharedProperty | null;
  mediaAttachments?: { url: string; name?: string; mimeType?: string; kind?: string }[];
  deliveredTo?: Receipt[];
  seenBy?: Receipt[];
  isDeleted?: boolean;
  createdAt: string;
  /* Client-only: a message still on its way, or one that failed to send. */
  localState?: "sending" | "failed";
};

export type Conversation = {
  _id: string;
  type: "direct" | "group" | "lead" | "broadcast" | string;
  name?: string;
  participants: ChatPerson[];
  lastMessage?: string;
  lastMessageAt?: string;
  lastMessageSender?: ChatPerson | null;
  unreadCount?: number;
  leadId?: { _id: string; name: string } | string | null;
};

export const listConversations = async () => {
  const res = await api.get<{ conversations: Conversation[] }>("/chat/conversations");
  return res.data?.conversations || [];
};

export const listContacts = async () => {
  const res = await api.get<{ contacts: ChatPerson[] }>("/chat/contacts");
  return res.data?.contacts || [];
};

/* Oldest first. `before` (a message's createdAt) pages backwards. */
export const getMessages = async (conversationId: string, before?: string, limit = 40) => {
  const res = await api.get<{ messages: ChatMessage[] }>(`/chat/conversations/${conversationId}/messages`, {
    params: { limit, ...(before ? { before } : {}) },
  });
  return res.data?.messages || [];
};

export type Attachment = { url: string; name?: string; mimeType?: string; size?: number };

export const sendMessage = async (
  conversationId: string,
  text: string,
  extra: { mediaAttachments?: Attachment[]; sharedProperty?: { inventoryId: string } } = {},
) => {
  // Uploads come back as the server's own path (/api/uploads/files/...). Until
  // the chat server that accepts those paths is deployed, the live one only
  // takes a full http(s) link and answers "Invalid media URL", so send the
  // file's full address on the API's own host (same file, same access rules).
  const body = extra.mediaAttachments ? { ...extra, mediaAttachments: extra.mediaAttachments.map((m) => ({ ...m, url: mediaUrl(m.url) || m.url })) } : extra;
  const res = await api.post<{ conversation: Conversation; message: ChatMessage }>("/chat/messages", { conversationId, text, ...body });
  return res.data?.message || null;
};

/* Managers and admins only (POST /chat/rooms/group). */
export const createGroup = async (name: string, participantIds: string[]) => {
  const res = await api.post<{ room: Conversation }>("/chat/rooms/group", { name, participantIds });
  return res.data?.room || null;
};

/* A one-way announcement to everyone, or to one role. */
export const createBroadcast = async (text: string, targetRole?: string | null) => {
  const res = await api.post<{ room?: Conversation; message?: ChatMessage }>("/chat/broadcasts", { text, targetRole: targetRole || null });
  return res.data;
};

export const listBroadcasts = async () => {
  const res = await api.get<{ rooms: Conversation[] }>("/chat/broadcasts");
  return res.data?.rooms || [];
};

export const openDirectChat = async (recipientId: string) => {
  const res = await api.post<{ room: Conversation }>("/chat/rooms/direct", { recipientId });
  return res.data?.room || null;
};

/* The team room attached to a lead (created on first use). */
export const openLeadRoom = async (leadId: string) => {
  const res = await api.post<{ room: Conversation }>("/chat/rooms/lead", { leadId });
  return res.data?.room || null;
};

export const markRead = async (conversationId: string) => {
  await api.patch(`/chat/rooms/${conversationId}/read`);
};

/*
 * PATCH /chat/messages/:id/delete - "self" hides it for me; "everyone" removes
 * it for the whole room (admins, and only their own messages).
 */
export const deleteMessage = async (messageId: string, scope: "self" | "everyone") => {
  const res = await api.patch(`/chat/messages/${messageId}/delete`, { scope });
  return res.data;
};

/* PATCH /chat/rooms/:id/clear - empties the conversation for me only. */
export const clearChat = async (conversationId: string) => {
  const res = await api.patch(`/chat/rooms/${conversationId}/clear`);
  return res.data;
};
