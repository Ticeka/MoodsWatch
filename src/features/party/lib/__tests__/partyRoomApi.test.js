import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockFetch = vi.hoisted(() => vi.fn());
const broadcast = vi.hoisted(() => vi.fn());

vi.mock('@/shared/lib/supabase', async () => {
  const { PostgrestClient } = await import('@supabase/postgrest-js');
  return {
    supabase: new PostgrestClient('https://supabase.test/rest/v1', { fetch: mockFetch }),
  };
});

vi.mock('../../api/partyRealtimeApi.js', () => ({
  broadcastPartyRoomEvent: broadcast,
}));

import { joinPartyRoom, searchPublicPartyRooms } from '../../api/partyRoomApi.js';

const profile = { displayName: 'Guest One' };

describe('Party room backend queries', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    broadcast.mockReset();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-04-28T10:00:00.000Z'));
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => 'guest-1',
        setItem: vi.fn(),
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('loads public rooms and active members in one paginated request', async () => {
    const members = Array.from({ length: 5 }, (_, index) => ({
      display_name: `Guest ${index + 1}`,
      is_host: index === 0,
    }));
    mockFetch.mockResolvedValueOnce(Response.json([{ id: 'room-1', party_room_members: members }]));

    const rooms = await searchPublicPartyRooms({ query: 'Anime', mode: 'vote', page: 1, pageSize: 20 });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const url = new URL(mockFetch.mock.calls[0][0]);
    expect(url.pathname).toBe('/rest/v1/party_rooms');
    expect(url.searchParams.get('select')).toContain('party_room_members!inner(');
    expect(url.searchParams.get('party_room_members.updated_at')).toBe('gte.2026-04-28T09:57:00.000Z');
    expect(url.searchParams.get('visibility')).toBe('eq.public');
    expect(url.searchParams.get('status')).toBe('eq.lobby');
    expect(url.searchParams.get('room_name')).toBe('ilike.%Anime%');
    expect(url.searchParams.get('settings')).toBe('cs.{"modeType":"vote"}');
    expect(url.searchParams.get('offset')).toBe('20');
    expect(url.searchParams.get('limit')).toBe('20');
    expect(rooms).toEqual([{
      id: 'room-1',
      memberCount: 5,
      memberPreview: members.slice(0, 4).map((member) => ({
        displayName: member.display_name,
        avatarKey: '',
        avatarUrl: '',
        isHost: member.is_host,
        isReady: false,
      })),
    }]);
  });

  it('rejoins a live room with only the current member lookup and profile update', async () => {
    const room = { id: 'room-1', room_code: 'GAME01', status: 'live' };
    const member = { id: 'member-1', is_host: true, is_ready: true };
    mockFetch
      .mockResolvedValueOnce(Response.json([{ ...room, party_room_members: [{ id: member.id }] }]))
      .mockResolvedValueOnce(Response.json(member));

    await expect(joinPartyRoom(' game01 ', profile)).resolves.toEqual(room);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    const [[roomUrl], [memberUrl, memberOptions]] = mockFetch.mock.calls;
    expect(new URL(roomUrl).searchParams.get('room_code')).toBe('eq.GAME01');
    expect(new URL(roomUrl).searchParams.get('party_room_members.member_token')).toBe('eq.guest-1');
    expect(new URL(memberUrl).searchParams.get('id')).toBe('eq.member-1');
    expect(memberOptions.method).toBe('PATCH');
    expect(JSON.parse(memberOptions.body)).toEqual({
      display_name: 'Guest One',
      avatar_key: expect.any(String),
      avatar_url: '',
    });
    expect(broadcast).toHaveBeenCalledWith('room-1', { type: 'MEMBER_UPSERTED', payload: { member } });
  });

  it('adds a first-time lobby guest using database defaults for host and ready status', async () => {
    mockFetch
      .mockResolvedValueOnce(Response.json([{ id: 'room-1', status: 'lobby', party_room_members: [] }]))
      .mockResolvedValueOnce(Response.json({ id: 'member-1', is_host: false, is_ready: false }));

    await joinPartyRoom('GAME01', profile);

    const [memberUrl, memberOptions] = mockFetch.mock.calls[1];
    expect(new URL(memberUrl).searchParams.get('on_conflict')).toBe('room_id,member_token');
    expect(memberOptions.method).toBe('POST');
    expect(JSON.parse(memberOptions.body)).toEqual({
      room_id: 'room-1',
      member_token: 'guest-1',
      display_name: 'Guest One',
      avatar_key: expect.any(String),
      avatar_url: '',
    });
  });

  it('rejects a first-time guest for a live room without writing anything', async () => {
    mockFetch.mockResolvedValueOnce(Response.json([{ id: 'room-1', status: 'live', party_room_members: [] }]));

    await expect(joinPartyRoom('GAME01', profile)).rejects.toThrow('This room is already in a live match.');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(broadcast).not.toHaveBeenCalled();
  });
});
