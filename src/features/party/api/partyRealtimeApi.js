import { supabase } from '@/shared/lib/supabase';

const PARTY_ROOM_EVENT = 'party-room-event';
const PARTY_ROOM_SEND_TIMEOUT_MS = 1600;
const partyRoomRealtimeRegistry = new Map();

function getPartyRoomChannelName(roomId) {
  return `party-room-${roomId}`;
}

async function disposePartyRealtimeChannel(channel) {
  try {
    await supabase.removeChannel(channel);
  } catch {
    // Cleanup can race with a socket disconnect.
  }
}

export function __resetPartyRoomRealtimeRegistryForTests() {
  partyRoomRealtimeRegistry.clear();
}

export async function broadcastPartyRoomEvent(roomId, event) {
  if (!supabase || !roomId || !event?.type) {
    return;
  }

  const key = String(roomId).trim();
  const topic = getPartyRoomChannelName(key);
  const entry = partyRoomRealtimeRegistry.get(key);
  const payload = { ...event, sentAt: new Date().toISOString() };
  const options = { timeout: PARTY_ROOM_SEND_TIMEOUT_MS };

  if (entry?.status === 'SUBSCRIBED') {
    try {
      const result = await entry.channel.send({
        type: 'broadcast',
        event: PARTY_ROOM_EVENT,
        payload,
      }, options);
      if (result === 'ok') {
        return;
      }
    } catch {
      // Try HTTP if the socket stopped accepting broadcasts.
    }
  }

  // channel() reuses a topic. Only dispose an HTTP carrier we created ourselves.
  const existingChannel = supabase.getChannels().find((channel) => channel.topic === `realtime:${topic}`);
  const channel = existingChannel || supabase.channel(topic);
  try {
    await channel.httpSend(PARTY_ROOM_EVENT, payload, options);
  } catch (error) {
    console.error('Failed to broadcast party room event', error);
  } finally {
    if (!existingChannel && partyRoomRealtimeRegistry.get(key)?.channel !== channel) {
      await disposePartyRealtimeChannel(channel);
    }
  }
}

export function subscribeToPartyRoom(roomId, onEvent, onStatusChange) {
  if (!supabase || !roomId) {
    return () => {};
  }

  const key = String(roomId).trim();
  const channel = supabase.channel(getPartyRoomChannelName(key));
  const entry = { channel, status: 'JOINING' };
  partyRoomRealtimeRegistry.set(key, entry);

  channel.on('broadcast', { event: PARTY_ROOM_EVENT }, (payload) => {
    if (partyRoomRealtimeRegistry.get(key) === entry) {
      onEvent?.(payload?.payload || null);
    }
  });

  channel.subscribe((status) => {
    if (partyRoomRealtimeRegistry.get(key) === entry) {
      entry.status = status;
      onStatusChange?.(status);
    }
  });

  return () => {
    if (partyRoomRealtimeRegistry.get(key) === entry) {
      partyRoomRealtimeRegistry.delete(key);
      void disposePartyRealtimeChannel(channel);
    }
  };
}

export function subscribeToPartyRoomJoinRequests(roomId, onEvent) {
  if (!supabase || !roomId) {
    return () => {};
  }

  const channel = supabase
    .channel(`party-join-requests-${roomId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'party_room_join_requests', filter: `room_id=eq.${roomId}` },
      (payload) => {
        onEvent?.({ type: payload.eventType, record: payload.new || payload.old });
      },
    );

  channel.subscribe();

  return () => {
    void disposePartyRealtimeChannel(channel);
  };
}
