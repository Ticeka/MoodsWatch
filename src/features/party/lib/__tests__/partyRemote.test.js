import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  from: vi.fn(),
  rpc: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(async (channel) => {
    channel.removed = true;
  }),
  functionsInvoke: vi.fn(),
  authGetSession: vi.fn(),
  authRefreshSession: vi.fn(),
  authGetUser: vi.fn(),
  authSignOut: vi.fn(),
  storageUpload: vi.fn(),
  storageGetPublicUrl: vi.fn(),
  operations: [],
  rpcCalls: [],
  rpcResultsByPage: new Map(),
  channels: [],
  partyRoomMembersUpdateResponse: null,
  partyRoomMembersSelectResponse: [],
  partyRoomsUpdateResponse: [],
  partyRoomsUpdateConflicts: 0,
  partyRoomsSelectResponse: [],
  partyRoomAnswersSelectResponse: [],
  partyRoomAnswersSelectError: null,
}));

function createMockChannel(topic) {
  const channel = {
    topic: `realtime:${topic}`,
    on: vi.fn(function on() {
      return this;
    }),
    subscribe: vi.fn(function subscribe(callback) {
      this._statusCallback = callback;
      callback?.('SUBSCRIBED');
      return this;
    }),
    send: vi.fn(async () => 'ok'),
    httpSend: vi.fn(async () => ({ success: true })),
  };

  mockState.channels.push(channel);
  return channel;
}

function createPartyRoomMembersUpdateBuilder(payload) {
  const filters = [];

  return {
    eq(column, value) {
      filters.push({ type: 'eq', column, value });
      return this;
    },
    select() {
      return {
        single: async () => {
          mockState.operations.push({
            table: 'party_room_members',
            action: 'update',
            payload,
            filters: [...filters],
          });
          return {
            data: mockState.partyRoomMembersUpdateResponse,
            error: null,
          };
        },
      };
    },
  };
}

function createPartyRoomMembersSelectBuilder() {
  const filters = [];

  return {
    eq(column, value) {
      filters.push({ type: 'eq', column, value });
      return this;
    },
    order() {
      mockState.operations.push({
        table: 'party_room_members',
        action: 'select',
        filters: [...filters],
      });
      return Promise.resolve({
        data: mockState.partyRoomMembersSelectResponse,
        error: null,
      });
    },
  };
}

function createPartyRoomsUpdateBuilder(payload) {
  const filters = [];

  return {
    eq(column, value) {
      filters.push({ type: 'eq', column, value });
      return this;
    },
    select() {
      mockState.operations.push({
        table: 'party_rooms',
        action: 'update',
        payload,
        filters: [...filters],
      });
      if (mockState.partyRoomsUpdateConflicts > 0) {
        mockState.partyRoomsUpdateConflicts -= 1;
        return Promise.resolve({ data: [], error: null });
      }
      return Promise.resolve({ data: mockState.partyRoomsUpdateResponse, error: null });
    },
  };
}

function createPartyRoomsSelectBuilder() {
  const filters = [];

  return {
    eq(column, value) {
      filters.push({ type: 'eq', column, value });
      return Promise.resolve({
        data: mockState.partyRoomsSelectResponse,
        error: null,
      }).then((result) => {
        mockState.operations.push({
          table: 'party_rooms',
          action: 'select',
          filters: [...filters],
        });
        return result;
      });
    },
  };
}

function createPartyRoomAnswersSelectBuilder() {
  const filters = [];

  return {
    eq(column, value) {
      filters.push({ type: 'eq', column, value });
      return this;
    },
    then(resolve, reject) {
      mockState.operations.push({
        table: 'party_room_answers',
        action: 'select',
        filters: [...filters],
      });

      return Promise.resolve({
        data: mockState.partyRoomAnswersSelectResponse,
        error: mockState.partyRoomAnswersSelectError,
      }).then(resolve, reject);
    },
  };
}

vi.mock('@/shared/lib/supabase', () => ({
  supabase: {
    from: mockState.from,
    rpc: mockState.rpc,
    channel: mockState.channel,
    getChannels: () => mockState.channels.filter((channel) => !channel.removed),
    removeChannel: mockState.removeChannel,
    functions: {
      invoke: mockState.functionsInvoke,
    },
    auth: {
      getSession: mockState.authGetSession,
      refreshSession: mockState.authRefreshSession,
      getUser: mockState.authGetUser,
      signOut: mockState.authSignOut,
    },
    storage: {
      from: vi.fn(() => ({
        upload: mockState.storageUpload,
        getPublicUrl: mockState.storageGetPublicUrl,
      })),
    },
  },
}));

import {
  __resetPartyRoomRealtimeRegistryForTests,
  __resetPartySongPoolCachesForTests,
  advancePartyRoom,
  createPartyTemplate,
  updatePartyTemplate,
  extendPartyQuestionPhase,
  fetchPartySongPool,
  fetchPartyTitleGuessSets,
  fetchPartyTemplateDetail,
  fetchPartyTemplates,
  getPartyGuestToken,
  replacePartyTemplateItems,
	  resolvePartyYoutubeUrl,
	  syncPartyTemplateYoutubePlaylist,
	  startPartyMatch,
    submitPartyTierlistSkipVote,
	  submitPartySkipVote,
  subscribeToPartyRoom,
  togglePartyMemberReady,
  updatePartyRoomSettings,
  uploadPartyTemplateCover,
} from '../../api/partyRemoteApi.js';
import { broadcastPartyRoomEvent } from '../../api/partyRealtimeApi.js';

describe('partyRemote realtime optimizations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-29T10:00:00.000Z'));

    mockState.operations = [];
    mockState.rpcCalls = [];
    mockState.rpcResultsByPage = new Map();
    mockState.channels = [];
    mockState.partyRoomMembersUpdateResponse = {
      id: 'member-1',
      room_id: 'room-1',
      member_token: 'guest-1',
      display_name: 'Guest 1',
      is_ready: true,
    };
    mockState.partyRoomMembersSelectResponse = [];
    mockState.partyRoomsUpdateResponse = [];
    mockState.partyRoomsUpdateConflicts = 0;
    mockState.partyRoomsSelectResponse = [];
    mockState.partyRoomAnswersSelectResponse = [];
    mockState.partyRoomAnswersSelectError = null;
    mockState.channel.mockClear();
    mockState.channel.mockImplementation((topic) => createMockChannel(topic));
    mockState.rpc.mockClear();
    mockState.rpc.mockImplementation((fn, params = {}) => {
      mockState.rpcCalls.push({ fn, params });
      const page = Number(params?.p_page || 0);
      const result = mockState.rpcResultsByPage.get(page) || { data: [], error: null };
      return Promise.resolve(result);
    });
    mockState.removeChannel.mockClear();
    mockState.functionsInvoke.mockReset();
    mockState.authGetSession.mockReset();
    mockState.authRefreshSession.mockReset();
    mockState.authGetUser.mockReset();
    mockState.authSignOut.mockReset();
    mockState.storageUpload.mockReset();
    mockState.storageGetPublicUrl.mockReset();
    mockState.authGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'access-token-123',
        },
      },
      error: null,
    });
    mockState.functionsInvoke.mockResolvedValue({
      data: null,
      error: null,
    });
    mockState.authRefreshSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'refreshed-token-456',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
      error: null,
    });
    mockState.authGetUser.mockResolvedValue({
      data: {
        user: {
          id: 'user-1',
        },
      },
      error: null,
    });
    mockState.authSignOut.mockResolvedValue({ error: null });
    mockState.storageUpload.mockResolvedValue({ error: null });
    mockState.storageGetPublicUrl.mockReturnValue({
      data: { publicUrl: 'https://cdn.example.com/uploaded-cover.jpg' },
    });
    mockState.from.mockClear();
    mockState.from.mockImplementation((table) => {
      if (table === 'party_room_members') {
        return {
          update: vi.fn((payload) => createPartyRoomMembersUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomMembersSelectBuilder()),
        };
      }

      if (table === 'party_rooms') {
        return {
          update: vi.fn((payload) => createPartyRoomsUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomsSelectBuilder()),
        };
      }

      if (table === 'party_room_answers') {
        return {
          select: vi.fn(() => createPartyRoomAnswersSelectBuilder()),
        };
      }

      throw new Error(`Unexpected table ${table}`);
    });

    __resetPartyRoomRealtimeRegistryForTests();
    __resetPartySongPoolCachesForTests();
  });

  it('reuses the subscribed room channel for member broadcasts', async () => {
    const unsubscribe = subscribeToPartyRoom('room-1', vi.fn(), vi.fn());

    await togglePartyMemberReady('room-1', 'guest-1', true);

    expect(mockState.channel).toHaveBeenCalledTimes(1);
    expect(mockState.channels[0]?.send).toHaveBeenCalledWith(expect.objectContaining({
      type: 'broadcast',
      event: 'party-room-event',
      payload: expect.objectContaining({
        type: 'MEMBER_UPSERTED',
      }),
    }), expect.objectContaining({ timeout: 1600 }));

    unsubscribe();
  });

  it('uses HTTP during a socket outage without removing the listening channel', async () => {
    const unsubscribe = subscribeToPartyRoom('room-1', vi.fn(), vi.fn());
    const [channel] = mockState.channels;
    channel._statusCallback('TIMED_OUT');

    await broadcastPartyRoomEvent('room-1', { type: 'ROOM_UPDATED' });

    expect(channel.send).not.toHaveBeenCalled();
    expect(channel.httpSend).toHaveBeenCalledWith(
      'party-room-event',
      expect.objectContaining({ type: 'ROOM_UPDATED' }),
      expect.objectContaining({ timeout: 1600 }),
    );
    expect(mockState.channel).toHaveBeenCalledTimes(1);
    expect(mockState.removeChannel).not.toHaveBeenCalled();

    channel._statusCallback('SUBSCRIBED');
    await broadcastPartyRoomEvent('room-1', { type: 'ROOM_UPDATED' });
    expect(channel.send).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('falls back to HTTP when the SDK reports a failed send', async () => {
    const unsubscribe = subscribeToPartyRoom('room-1', vi.fn());
    const [channel] = mockState.channels;
    channel.send.mockResolvedValueOnce('error');

    await broadcastPartyRoomEvent('room-1', { type: 'ROOM_UPDATED' });

    expect(channel.httpSend).toHaveBeenCalledWith(
      'party-room-event',
      channel.send.mock.calls[0][0].payload,
      expect.objectContaining({ timeout: 1600 }),
    );
    expect(mockState.removeChannel).not.toHaveBeenCalled();
    unsubscribe();
  });

  it('updates room settings for the host while the room is still in the lobby', async () => {
    const originalWindow = globalThis.window;
    const storage = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => {
          storage.set(key, String(value));
        },
      },
    };
    try {
      const hostToken = getPartyGuestToken();
      mockState.partyRoomsSelectResponse = [{
        id: 'room-1',
        host_member_token: hostToken,
        status: 'lobby',
        updated_at: '2026-03-29T10:00:01.000Z',
        settings: { modeType: 'quiz', roundCount: 10 },
      }];
      mockState.partyRoomsUpdateResponse = [{
        id: 'room-1',
        host_member_token: hostToken,
        status: 'lobby',
        updated_at: '2026-03-29T10:00:02.000Z',
        settings: { modeType: 'vote', entrantCount: 8, templateId: '42', templateName: 'Anime Night' },
      }];

      const nextRoom = await updatePartyRoomSettings(
        { id: 'room-1' },
        { modeType: 'vote', entrantCount: 8, templateId: '42', templateName: 'Anime Night' },
      );

      expect(nextRoom?.settings).toEqual(expect.objectContaining({
        modeType: 'vote',
        entrantCount: 8,
        templateId: '42',
        templateName: 'Anime Night',
      }));
      expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.filters).toEqual(expect.arrayContaining([
        { type: 'eq', column: 'id', value: 'room-1' },
        { type: 'eq', column: 'status', value: 'lobby' },
        { type: 'eq', column: 'updated_at', value: '2026-03-29T10:00:01.000Z' },
      ]));
      const [channel] = mockState.channels;
      expect(channel.httpSend).toHaveBeenCalledWith(
        'party-room-event',
        expect.objectContaining({
          type: 'ROOM_UPDATED',
          payload: expect.objectContaining({
            room: expect.objectContaining({
              id: 'room-1',
              updated_at: '2026-03-29T10:00:02.000Z',
              settings: expect.objectContaining({
                modeType: 'vote',
                entrantCount: 8,
              }),
            }),
          }),
        }),
        expect.objectContaining({ timeout: 1600 }),
      );
      expect(channel.httpSend.mock.calls[0][1].payload.room).not.toHaveProperty('host_member_token');
      expect(channel.subscribe).not.toHaveBeenCalled();
      expect(mockState.removeChannel).toHaveBeenCalledWith(channel);
    } finally {
      globalThis.window = originalWindow;
    }
  });

  it('advances from the local room snapshot before falling back to a refetch', async () => {
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      current_match: {
        id: 'match-1',
        phase: 'reveal',
        roundIndex: 0,
        totalRounds: 1,
        timePerRoundSec: 12,
        answerGraceSec: 3,
        revealSec: 12,
        phaseStartedAt: '2026-03-29T10:00:00.000Z',
        phaseEndsAt: '2026-03-29T10:00:12.000Z',
        rounds: [{ id: 'round-1' }],
      },
    }];

    const room = {
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T09:59:00.000Z',
      current_match: {
        id: 'match-1',
        phase: 'question',
        roundIndex: 0,
        totalRounds: 1,
        timePerRoundSec: 12,
        answerGraceSec: 3,
        revealSec: 12,
        phaseStartedAt: '2026-03-29T09:58:00.000Z',
        phaseEndsAt: '2026-03-29T09:58:15.000Z',
        rounds: [{ id: 'round-1' }],
      },
    };

    const nextRoom = await advancePartyRoom(room);

    expect(nextRoom?.current_match?.phase).toBe('reveal');
    expect(mockState.operations.filter((entry) => entry.table === 'party_rooms' && entry.action === 'select')).toHaveLength(0);
    expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.filters).toEqual(expect.arrayContaining([
      { type: 'eq', column: 'id', value: 'room-1' },
      { type: 'eq', column: 'updated_at', value: '2026-03-29T09:59:00.000Z' },
    ]));
  });

  it('tallies vote records from DB before advancing a vote battle to reveal', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'vote',
        battleIndex: 1,
        totalBattles: 1,
        queue: [],
        allSongs: {
          'song-a': { id: 'song-a', songTitle: 'Song A' },
          'song-b': { id: 'song-b', songTitle: 'Song B' },
        },
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
          voteSummary: {
            songA_votes: 0,
            songB_votes: 0,
            total_votes: 0,
            winning_song_id: null,
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T09:59:40.000Z',
        phaseEndsAt: '2026-03-29T09:59:59.000Z',
      },
    }];
    mockState.partyRoomAnswersSelectResponse = [
      { selected_option_id: 'song-a' },
      { selected_option_id: 'song-a' },
      { selected_option_id: 'song-b' },
    ];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'reveal',
        battleIndex: 1,
        totalBattles: 1,
        queue: ['song-a'],
        championSongId: null,
        allSongs: {
          'song-a': { id: 'song-a', songTitle: 'Song A' },
          'song-b': { id: 'song-b', songTitle: 'Song B' },
        },
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: 'song-a',
          voteSummary: {
            songA_votes: 2,
            songB_votes: 1,
            total_votes: 3,
            winning_song_id: 'song-a',
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T10:00:00.000Z',
        phaseEndsAt: '2026-03-29T10:00:06.000Z',
      },
    }];

    const room = {
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T09:59:00.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'vote',
        battleIndex: 1,
        totalBattles: 1,
        queue: [],
        allSongs: {},
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
          voteSummary: {
            songA_votes: 0,
            songB_votes: 0,
            total_votes: 0,
            winning_song_id: null,
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T09:59:40.000Z',
        phaseEndsAt: '2026-03-29T09:59:59.000Z',
      },
    };

    const nextRoom = await advancePartyRoom(room);

    expect(nextRoom?.current_match?.phase).toBe('reveal');
    expect(nextRoom?.current_match?.currentBattle?.winnerSongId).toBe('song-a');
    expect(nextRoom?.current_match?.currentBattle?.voteSummary).toEqual(expect.objectContaining({
      songA_votes: 2,
      songB_votes: 1,
      total_votes: 3,
      winning_song_id: 'song-a',
      is_tie: false,
    }));
    expect(mockState.operations.find((entry) => entry.table === 'party_room_answers' && entry.action === 'select')).toBeTruthy();
  });

  it('tallies votes correctly even when DB returns text ids and battle ids are numeric-like', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-2',
        modeType: 'vote',
        phase: 'vote',
        battleIndex: 1,
        totalBattles: 1,
        queue: [],
        allSongs: {
          '101': { id: '101', songTitle: 'Song A' },
          '202': { id: '202', songTitle: 'Song B' },
        },
        currentBattle: {
          id: 'battle-2',
          songA: 101,
          songB: 202,
          winnerSongId: null,
          voteSummary: {
            songA_votes: 0,
            songB_votes: 0,
            total_votes: 0,
            winning_song_id: null,
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T09:59:40.000Z',
        phaseEndsAt: '2026-03-29T09:59:59.000Z',
      },
    }];
    mockState.partyRoomAnswersSelectResponse = [
      { selected_option_id: '101' },
      { selected_option_id: '101' },
      { selected_option_id: '202' },
    ];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-2',
        modeType: 'vote',
        phase: 'reveal',
        battleIndex: 1,
        totalBattles: 1,
        queue: ['101'],
        championSongId: null,
        allSongs: {
          '101': { id: '101', songTitle: 'Song A' },
          '202': { id: '202', songTitle: 'Song B' },
        },
        currentBattle: {
          id: 'battle-2',
          songA: '101',
          songB: '202',
          winnerSongId: '101',
          voteSummary: {
            songA_votes: 2,
            songB_votes: 1,
            total_votes: 3,
            winning_song_id: '101',
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T10:00:00.000Z',
        phaseEndsAt: '2026-03-29T10:00:06.000Z',
      },
    }];

    const room = {
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T09:59:00.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-2',
        modeType: 'vote',
        phase: 'vote',
        battleIndex: 1,
        totalBattles: 1,
        queue: [],
        allSongs: {},
        currentBattle: {
          id: 'battle-2',
          songA: 101,
          songB: 202,
          winnerSongId: null,
          voteSummary: {
            songA_votes: 0,
            songB_votes: 0,
            total_votes: 0,
            winning_song_id: null,
            is_tie: false,
          },
        },
        settings: { previewSec: 12, voteSec: 10, revealSec: 6, freezeMs: 1800 },
        phaseStartedAt: '2026-03-29T09:59:40.000Z',
        phaseEndsAt: '2026-03-29T09:59:59.000Z',
      },
    };

    const nextRoom = await advancePartyRoom(room);

    expect(nextRoom?.current_match?.currentBattle?.voteSummary).toEqual(expect.objectContaining({
      songA_votes: 2,
      songB_votes: 1,
      winning_song_id: '101',
    }));
  });

  it('stops fetching extra song pages once the pool is already playable', async () => {
    mockState.rpcResultsByPage.set(0, {
      data: Array.from({ length: 12 }, (_, index) => ({
        id: index + 1,
        theme_type: 'OP',
        song_title: `Song ${index + 1}`,
        artist_name: `Artist ${index + 1}`,
        is_creditless: false,
        video_url: `https://cdn.example.com/song-${index + 1}.mp4`,
        source_id: index + 1,
        source_canonical_title: `Title ${index + 1}`,
        source_aliases: [],
      })),
      error: null,
    });

    const songs = await fetchPartySongPool({
      modeType: 'quiz',
      presetId: 'party-classic',
      roundCount: 5,
      categoryId: 'all',
    });

    expect(songs).toHaveLength(12);
    expect(mockState.rpcCalls).toHaveLength(1);
    expect(mockState.rpcCalls[0]?.params?.p_page).toBe(0);
  });

  it('reuses the cached song pool for the same settings without hitting rpc again', async () => {
    mockState.rpcResultsByPage.set(0, {
      data: Array.from({ length: 8 }, (_, index) => ({
        id: index + 1,
        theme_type: 'OP',
        song_title: `Song ${index + 1}`,
        artist_name: `Artist ${index + 1}`,
        is_creditless: false,
        video_url: `https://cdn.example.com/song-${index + 1}.mp4`,
        source_id: index + 1,
        source_canonical_title: `Title ${index + 1}`,
        source_aliases: [],
      })),
      error: null,
    });

    const settings = {
      modeType: 'vote',
      entrantCount: 4,
      categoryId: 'all',
    };

    const firstSongs = await fetchPartySongPool(settings);
    const secondSongs = await fetchPartySongPool(settings);

    expect(firstSongs).toEqual(secondSongs);
    expect(mockState.rpcCalls).toHaveLength(1);
  });

  it('extends the question phase so startup buffering does not eat answer time', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      current_match: {
        id: 'match-1',
        phase: 'question',
        roundIndex: 0,
        totalRounds: 1,
        timePerRoundSec: 12,
        answerGraceSec: 3,
        phaseStartedAt: '2026-03-29T10:00:00.000Z',
        phaseEndsAt: '2026-03-29T10:00:15.000Z',
        rounds: [{ id: 'round-1' }],
      },
    }];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      current_match: {
        id: 'match-1',
        phase: 'question',
        roundIndex: 0,
        totalRounds: 1,
        timePerRoundSec: 12,
        answerGraceSec: 3,
        phaseStartedAt: '2026-03-29T10:00:00.000Z',
        playbackStartedAt: '2026-03-29T10:00:00.000Z',
        bufferCompensationMs: 2500,
        phaseEndsAt: '2026-03-29T10:00:17.500Z',
        rounds: [{ id: 'round-1' }],
      },
    }];

    const nextRoom = await extendPartyQuestionPhase({
      room: {
        id: 'room-1',
        host_member_token: 'host-1',
        status: 'live',
        current_match: {
          id: 'match-1',
          phase: 'question',
        },
      },
      expectedMatchId: 'match-1',
      expectedRoundId: 'round-1',
      extraMs: 2500,
    });

    expect(nextRoom?.current_match?.bufferCompensationMs).toBe(2500);
    expect(nextRoom?.current_match?.phaseEndsAt).toBe('2026-03-29T10:00:17.500Z');
    expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.payload?.current_match).toEqual(expect.objectContaining({
      bufferCompensationMs: 2500,
      phaseEndsAt: '2026-03-29T10:00:17.500Z',
    }));
  });

  it('records a skip vote on the current vote playback phase without advancing yet', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'play-a',
        battleIndex: 1,
        totalBattles: 2,
        queue: ['song-c', 'song-d'],
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
        },
      },
    }];
    mockState.partyRoomMembersSelectResponse = [
      { member_token: 'host-1' },
      { member_token: 'guest-1' },
      { member_token: 'guest-2' },
    ];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'play-a',
        battleIndex: 1,
        totalBattles: 2,
        queue: ['song-c', 'song-d'],
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
          skipVotes: {
            phase: 'play-a',
            memberTokens: ['guest-1'],
            requiredVotes: 2,
          },
        },
      },
    }];

    const result = await submitPartySkipVote({
      room: {
        id: 'room-1',
        current_match: { id: 'vote-match-1' },
      },
      member: {
        member_token: 'guest-1',
        display_name: 'Guest 1',
      },
      battleId: 'battle-1',
    });

    expect(result).toEqual(expect.objectContaining({
      advanced: false,
      votes: 1,
      requiredVotes: 2,
    }));
    expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.payload?.current_match?.currentBattle?.skipVotes).toEqual({
      phase: 'play-a',
      memberTokens: ['guest-1'],
      requiredVotes: 2,
    });
  });

  it('records a tierlist skip request for the host to review without auto-advancing', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'tierlist' },
      current_match: {
        id: 'tierlist-match-1',
        modeType: 'tierlist',
        phase: 'show-item',
        currentVote: {
          itemId: 'item-1',
          roundId: 'tl-round-1',
        },
      },
    }];
    mockState.partyRoomMembersSelectResponse = [
      { member_token: 'host-1' },
      { member_token: 'guest-1' },
      { member_token: 'guest-2' },
    ];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: { modeType: 'tierlist' },
      current_match: {
        id: 'tierlist-match-1',
        modeType: 'tierlist',
        phase: 'show-item',
        currentVote: {
          itemId: 'item-1',
          roundId: 'tl-round-1',
          skipVotes: {
            phase: 'show-item',
            memberTokens: ['guest-1'],
            requiredVotes: 2,
          },
        },
      },
    }];

    const result = await submitPartyTierlistSkipVote({
      room: {
        id: 'room-1',
        current_match: { id: 'tierlist-match-1' },
      },
      member: {
        member_token: 'guest-1',
        display_name: 'Guest 1',
      },
      roundId: 'tl-round-1',
    });

    expect(result).toEqual(expect.objectContaining({
      advanced: false,
      votes: 1,
      requiredVotes: 2,
    }));
    expect(
      mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.payload?.current_match?.currentVote?.skipVotes
    ).toEqual({
      phase: 'show-item',
      memberTokens: ['guest-1'],
      requiredVotes: 2,
    });
  });

  it('retries a tierlist skip vote when the room update matches zero rows', async () => {
    const room = {
      id: 'room-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'tierlist' },
      current_match: {
        id: 'tierlist-match-1',
        phase: 'show-item',
        currentVote: { roundId: 'tl-round-1' },
      },
    };
    const savedRoom = { ...room, updated_at: '2026-03-29T10:00:02.000Z' };
    mockState.partyRoomsSelectResponse = [room];
    mockState.partyRoomsUpdateResponse = [savedRoom];
    mockState.partyRoomsUpdateConflicts = 1;

    const result = await submitPartyTierlistSkipVote({
      room,
      member: { member_token: 'guest-1' },
      roundId: 'tl-round-1',
    });

    expect(result).toMatchObject({ votes: 1, room: savedRoom });
    expect(mockState.operations.filter((operation) => operation.table === 'party_rooms')).toHaveLength(4);
    expect(mockState.channels[0].httpSend).toHaveBeenCalledTimes(1);
  });

	  it('advances the room when skip votes reach the majority threshold', async () => {
    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'play-a',
        battleIndex: 1,
        totalBattles: 2,
        queue: ['song-c', 'song-d'],
        allSongs: {
          'song-a': { id: 'song-a' },
          'song-b': { id: 'song-b' },
        },
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
          skipVotes: {
            phase: 'play-a',
            memberTokens: ['host-1'],
            requiredVotes: 2,
          },
        },
        settings: { previewSec: 20, voteSec: 10, revealSec: 6, freezeMs: 1800 },
      },
    }];
    mockState.partyRoomMembersSelectResponse = [
      { member_token: 'host-1' },
      { member_token: 'guest-1' },
      { member_token: 'guest-2' },
    ];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      host_member_token: 'host-1',
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: { modeType: 'vote' },
      current_match: {
        id: 'vote-match-1',
        modeType: 'vote',
        phase: 'intro-b',
        battleIndex: 1,
        totalBattles: 2,
        queue: ['song-c', 'song-d'],
        currentBattle: {
          id: 'battle-1',
          songA: 'song-a',
          songB: 'song-b',
          winnerSongId: null,
          skipVotes: {
            phase: 'play-a',
            memberTokens: ['host-1', 'guest-1'],
            requiredVotes: 2,
          },
        },
      },
    }];

    const result = await submitPartySkipVote({
      room: {
        id: 'room-1',
        current_match: { id: 'vote-match-1' },
      },
      member: {
        member_token: 'guest-1',
        display_name: 'Guest 1',
      },
      battleId: 'battle-1',
    });

    expect(result).toEqual(expect.objectContaining({
      advanced: true,
      votes: 2,
      requiredVotes: 2,
    }));
	    expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')?.payload?.current_match?.phase).toBe('intro-b');
	  });

	  it('rejects starting a template room when Party Classic source metadata is still incompatible', async () => {
	    mockState.partyRoomsSelectResponse = [{
	      id: 'room-1',
	      host_member_token: 'host-1',
	      status: 'lobby',
	      updated_at: '2026-03-29T10:00:01.000Z',
	      settings: {
	        templateId: '42',
	        modeType: 'quiz',
	        presetId: 'party-classic',
	        roundCount: 5,
	        timePerRoundSec: 12,
	        revealSec: 8,
	      },
	    }];
	    mockState.partyRoomMembersSelectResponse = [
	      { member_token: 'host-1', is_ready: true },
	      { member_token: 'guest-1', is_ready: true },
	    ];

	    const originalFrom = mockState.from.getMockImplementation();
	    mockState.from.mockImplementation((table) => {
	      if (table === 'party_song_template_items') {
	        return {
	          select: vi.fn(() => ({
	            eq: vi.fn(() => ({
	              order: vi.fn(() => Promise.resolve({
	                data: Array.from({ length: 5 }, (_, index) => ({
	                  id: index + 1,
	                  template_id: 42,
	                  song_id: 100 + index,
	                  source_title_id: index < 3 ? 501 : 502,
	                  source_title_name: index < 3 ? 'Shared Source A' : 'Shared Source B',
	                  song_title: `Song ${index + 1}`,
	                  theme_type: 'OP',
	                  artist_name: `Artist ${index + 1}`,
	                  media_url: `https://cdn.example.com/song-${index + 1}.mp4`,
	                  cover_url: '',
	                  position: index,
	                  provider: 'catalog',
	                  playback_status: 'ready',
	                })),
	                error: null,
	              })),
	            })),
	          })),
	        };
	      }

	      return originalFrom(table);
	    });

    await expect(startPartyMatch({ id: 'room-1' })).rejects.toThrow('distinct answer choices');
	    expect(mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update')).toBeFalsy();
	  });
	});

// ---------------------------------------------------------------------------
// Template CRUD
// ---------------------------------------------------------------------------

const SAMPLE_TEMPLATE_ROW = {
  id: 42,
  name: 'Anime Classics',
  description: 'Best OPs ever',
  cover_url: 'https://cdn.example.com/cover.jpg',
  visibility: 'public',
  mode_scope: 'all',
  default_preset_id: 'song-typing',
  source_type: 'catalog',
  is_official: false,
  owner_user_id: 'user-1',
  creator_name: 'Tester',
  like_count: 0,
  view_count: 0,
  tags: ['OP', 'anime'],
  created_at: '2026-03-31T00:00:00Z',
  updated_at: '2026-03-31T00:00:00Z',
  party_song_template_items: [{ count: 3 }],
};

const SAMPLE_ITEM_ROWS = [
  { id: 1, template_id: 42, song_id: 101, source_title_id: 55, source_title_name: 'Attack on Titan', song_title: 'Guren no Yumiya', theme_type: 'OP', artist_name: 'Linked Horizon', media_url: 'https://cdn.example.com/1.mp4', cover_url: '', position: 0 },
  { id: 2, template_id: 42, song_id: 102, source_title_id: 56, source_title_name: 'Naruto', song_title: 'Blue Bird', theme_type: 'OP', artist_name: 'Ikimono Gakari', media_url: 'https://cdn.example.com/2.mp4', cover_url: '', position: 1 },
  { id: 3, template_id: 42, song_id: 103, source_title_id: 57, source_title_name: 'Bleach', song_title: 'Asterisk', theme_type: 'OP', artist_name: 'Orange Range', media_url: 'https://cdn.example.com/3.mp4', cover_url: '', position: 2 },
];

// Build a reusable Supabase query-builder mock for template tables
function makeTemplateQueryBuilder({ selectData = null, selectError = null, insertData = null, insertError = null } = {}) {
  const filters = [];
  const builder = {
    _selectData: selectData,
    _insertData: insertData,
    select: vi.fn(function select() { return this; }),
    insert: vi.fn(function insert(payload) {
      mockState.operations.push({ table: this._table, action: 'insert', payload });
      return {
        select: vi.fn(() => ({
          single: vi.fn(async () => ({ data: insertData, error: insertError })),
        })),
        then: (resolve) => resolve({ data: insertData, error: insertError }),
      };
    }),
    eq: vi.fn(function eq(col, val) {
      filters.push({ col, val });
      return this;
    }),
    order: vi.fn(function order() { return this; }),
    range: vi.fn(function range() { return this; }),
    in: vi.fn(function inFn() { return this; }),
    ilike: vi.fn(function ilike() { return this; }),
    maybeSingle: vi.fn(async () => ({ data: selectData, error: selectError })),
    then: (resolve) => resolve({ data: selectData, error: selectError }),
  };
  return builder;
}

describe('partyRemote template CRUD', () => {
  beforeEach(() => {
    __resetPartySongPoolCachesForTests();
    mockState.operations = [];
    mockState.rpcCalls = [];
    mockState.rpc.mockClear();
    mockState.functionsInvoke.mockReset();
    mockState.authGetSession.mockReset();
    mockState.authRefreshSession.mockReset();
    mockState.authGetUser.mockReset();
    mockState.rpc.mockImplementation((fn, params = {}) => {
      mockState.rpcCalls.push({ fn, params });
      return Promise.resolve({ data: null, error: null });
    });
    mockState.from.mockClear();
    mockState.functionsInvoke.mockResolvedValue({
      data: null,
      error: null,
    });
    mockState.authGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'access-token-123',
        },
      },
      error: null,
    });
    mockState.authRefreshSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'refreshed-token-456',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
      error: null,
    });
    mockState.authGetUser.mockResolvedValue({
      data: {
        user: {
          id: 'user-1',
        },
      },
      error: null,
    });

    // Default: template tables return sample data
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        const b = makeTemplateQueryBuilder({ selectData: SAMPLE_TEMPLATE_ROW });
        b._table = table;
        // single() for createPartyTemplate
        b.insert = vi.fn((payload) => {
          mockState.operations.push({ table, action: 'insert', payload });
          return {
            select: vi.fn(() => ({
              single: vi.fn(async () => ({ data: SAMPLE_TEMPLATE_ROW, error: null })),
            })),
          };
        });
        return b;
      }

      if (table === 'party_song_template_items') {
        const b = makeTemplateQueryBuilder({ selectData: SAMPLE_ITEM_ROWS });
        b._table = table;
        b.insert = vi.fn((payload) => {
          mockState.operations.push({ table, action: 'insert', payload });
          return { then: (resolve) => resolve({ data: payload, error: null }) };
        });
        b.delete = vi.fn(() => {
          mockState.operations.push({ table, action: 'delete' });
          return { eq: vi.fn(() => Promise.resolve({ error: null })) };
        });
        return b;
      }

      if (table === 'user_profiles') {
        const b = makeTemplateQueryBuilder({ selectData: [] });
        b._table = table;
        return b;
      }

      throw new Error(`Unexpected table: ${table}`);
    });
  });

  it('createPartyTemplate inserts header then items and returns mapped template', async () => {
    const result = await createPartyTemplate(
      { ownerUserId: 'user-1', name: 'Anime Classics', description: 'Best OPs ever', coverUrl: '', visibility: 'public', modeScope: 'all', presetId: 'song-typing', tags: ['OP'] },
      SAMPLE_ITEM_ROWS,
      'Tester',
    );

    // Header insert happened
    const headerInsert = mockState.operations.find((op) => op.table === 'party_song_templates' && op.action === 'insert');
    expect(headerInsert).toBeTruthy();
    expect(headerInsert.payload).toMatchObject({ name: 'Anime Classics', owner_user_id: 'user-1', default_preset_id: 'song-typing' });

    // Items insert happened
    const itemInsert = mockState.operations.find((op) => op.table === 'party_song_template_items' && op.action === 'insert');
    expect(itemInsert).toBeTruthy();

    // Returned shape is mapped (camelCase)
    expect(result).toMatchObject({ id: '42', name: 'Anime Classics', modeScope: 'all', presetId: 'song-typing' });
  });

  it('createPartyTemplate preserves YouTube provider fields on first save', async () => {
    const youtubeItems = [
      {
        provider: 'youtube',
        providerMediaId: 'abc123video',
        providerCollectionId: 'playlist42',
        providerUrl: 'https://www.youtube.com/watch?v=abc123video',
        sourceKind: 'youtube_playlist',
        playbackStatus: 'ready',
        songTitle: 'YT Song',
        artistName: 'YT Channel',
        coverUrl: 'https://i.ytimg.com/vi/abc123video/hqdefault.jpg',
        durationSec: 95,
        metadataJson: { availabilityReason: null },
        importedAt: '2026-03-31T12:00:00Z',
        importSourcePosition: 7,
      },
    ];

    await createPartyTemplate(
      { ownerUserId: 'user-1', name: 'YT Template', description: '', coverUrl: '', visibility: 'public', modeScope: 'all', presetId: 'song-typing', tags: [], sourceType: 'youtube' },
      youtubeItems,
      'Tester',
    );

    const itemInsert = mockState.operations.find((op) => op.table === 'party_song_template_items' && op.action === 'insert');
    expect(itemInsert).toBeTruthy();
    expect(itemInsert.payload[0]).toMatchObject({
      provider: 'youtube',
      provider_media_id: 'abc123video',
      provider_collection_id: 'playlist42',
      provider_url: 'https://www.youtube.com/watch?v=abc123video',
      source_kind: 'youtube_playlist',
      playback_status: 'ready',
      source_resolution_status: 'unresolved',
      source_match_confidence: 'low',
      source_match_method: 'youtube_title_parse',
      duration_sec: 95,
      metadata_json: { availabilityReason: null },
      imported_at: '2026-03-31T12:00:00Z',
      import_source_position: 7,
    });
  });

  it('syncPartyTemplateYoutubePlaylist preserves manual linked source mappings for existing videos', async () => {
    const templateRow = {
      ...SAMPLE_TEMPLATE_ROW,
      source_type: 'youtube',
      youtube_playlist_id: 'playlist42',
      youtube_source_url: 'https://www.youtube.com/playlist?list=playlist42',
    };
    const existingItemRows = [
      {
        id: 1,
        template_id: 42,
        provider: 'youtube',
        provider_media_id: 'keep-me-001',
        provider_collection_id: 'playlist42',
        provider_url: 'https://www.youtube.com/watch?v=keep-me-001',
        source_kind: 'youtube_playlist',
        playback_status: 'ready',
        song_title: 'Keep Song',
        artist_name: 'Uploader',
        source_title_id: 999,
        source_title_name: 'Manual Source',
        resolved_source_title_id: 999,
        resolved_source_title_name: 'Manual Source',
        source_resolution_status: 'linked',
        source_match_confidence: 'high',
        source_match_method: 'manual',
        cover_url: 'https://img.youtube.com/keep-me-001/hqdefault.jpg',
        position: 0,
      },
    ];

    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return {
          select: vi.fn(function select() { return this; }),
          eq: vi.fn(function eq() { return this; }),
          maybeSingle: vi.fn(async () => ({ data: templateRow, error: null })),
          update: vi.fn((payload) => {
            mockState.operations.push({ table, action: 'update', payload });
            return {
              eq: vi.fn(() => ({
                then: (resolve) => resolve({ data: null, error: null }),
              })),
            };
          }),
        };
      }

      if (table === 'party_song_template_items') {
        const orderBuilder = {
          order: vi.fn(() => Promise.resolve({ data: existingItemRows, error: null })),
        };
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => orderBuilder),
            in: vi.fn(() => ({
              eq: vi.fn(() => orderBuilder),
            })),
          })),
        };
      }

      if (table === 'canonical_titles') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({ data: [], error: null })),
          })),
        };
      }

      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    mockState.functionsInvoke.mockResolvedValue({
      data: {
        type: 'playlist',
        playlist: {
          playlistId: 'playlist42',
          title: 'Playlist 42',
          channelTitle: 'Channel 42',
          thumbnailUrl: 'https://img.youtube.com/playlist42/hqdefault.jpg',
          totalItems: 2,
          nextPageToken: null,
          fetchedCount: 2,
          items: [
            {
              videoId: 'keep-me-001',
              title: 'Keep Song',
              channelTitle: 'Uploader',
              thumbnailUrl: 'https://img.youtube.com/keep-me-001/hqdefault.jpg',
              durationSec: 90,
              playbackStatus: 'ready',
              availabilityReason: null,
              embedUrl: 'https://www.youtube.com/embed/keep-me-001',
              watchUrl: 'https://www.youtube.com/watch?v=keep-me-001',
              playlistId: 'playlist42',
              importSourcePosition: 0,
            },
            {
              videoId: 'new-video-002',
              title: 'New Song',
              channelTitle: 'Uploader 2',
              thumbnailUrl: 'https://img.youtube.com/new-video-002/hqdefault.jpg',
              durationSec: 95,
              playbackStatus: 'ready',
              availabilityReason: null,
              embedUrl: 'https://www.youtube.com/embed/new-video-002',
              watchUrl: 'https://www.youtube.com/watch?v=new-video-002',
              playlistId: 'playlist42',
              importSourcePosition: 1,
            },
          ],
        },
      },
      error: null,
    });

    const result = await syncPartyTemplateYoutubePlaylist(42, [
      {
        provider: 'youtube',
        providerMediaId: 'keep-me-001',
        providerCollectionId: 'playlist42',
        providerUrl: 'https://www.youtube.com/watch?v=keep-me-001',
        sourceKind: 'youtube_playlist',
        playbackStatus: 'ready',
        songTitle: 'Keep Song',
        artistName: 'Uploader',
        sourceTitleId: 999,
        sourceTitleName: 'Manual Source',
        resolvedSourceTitleId: 999,
        resolvedSourceTitleName: 'Manual Source',
        sourceResolutionStatus: 'linked',
        sourceMatchConfidence: 'high',
        sourceMatchMethod: 'manual',
        coverUrl: 'https://img.youtube.com/keep-me-001/hqdefault.jpg',
      },
    ]);

    const rpcCall = mockState.rpcCalls.find((call) => call.fn === 'replace_party_template_items');
    expect(rpcCall).toBeTruthy();
    expect(rpcCall.params.p_items[0]).toMatchObject({
      provider_media_id: 'keep-me-001',
      resolved_source_title_id: '999',
      resolved_source_title_name: 'Manual Source',
      source_resolution_status: 'linked',
      source_match_confidence: 'high',
      source_match_method: 'manual',
    });
    expect(result.items[0]).toMatchObject({
      provider_media_id: 'keep-me-001',
      resolved_source_title_id: 999,
      resolved_source_title_name: 'Manual Source',
      source_resolution_status: 'linked',
    });
  });

  it('fetchPartyTemplates throws on Supabase error instead of returning []', async () => {
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return makeTemplateQueryBuilder({ selectData: null, selectError: { message: 'relation does not exist', code: '42P01' } });
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(fetchPartyTemplates()).rejects.toMatchObject({ message: 'relation does not exist' });
  });

  it('fetchPartyTemplates returns empty array when table exists but has no rows', async () => {
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return makeTemplateQueryBuilder({ selectData: [] });
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await fetchPartyTemplates();
    expect(result).toEqual({ templates: [], total: 0 });
  });

  it('fetchPartyTemplates caches fallback covers and clears them on modification', async () => {
    let itemsQueriesCount = 0;
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        const templates = [{
          ...SAMPLE_TEMPLATE_ROW,
          id: 42,
          cover_url: '', // trigger fallback
        }];
        return {
          select: vi.fn(function select() { return this; }),
          order: vi.fn(function order() { return this; }),
          range: vi.fn(function range() { return this; }),
          in: vi.fn(function inFn() { return this; }),
          then: (resolve) => resolve({ data: templates, count: 1, error: null }),
        };
      }
      if (table === 'party_song_template_items') {
        itemsQueriesCount += 1;
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(function inFn() { return this; }),
          eq: vi.fn(function eqFn() { return this; }),
          order: vi.fn(function order() { return this; }),
          then: (resolve) => resolve({ data: SAMPLE_ITEM_ROWS, error: null }),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      if (table === 'canonical_titles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({
            data: [{ id: 55, cover_image: 'https://cdn.example.com/fallback.jpg' }],
            error: null,
          })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    // First call (cold) -> should fetch from database items
    const result1 = await fetchPartyTemplates();
    expect(result1.templates[0].coverUrl).toBeTruthy();
    expect(itemsQueriesCount).toBe(1);

    // Second call (warm cache) -> should reuse cache and not query items table
    const result2 = await fetchPartyTemplates();
    expect(result2.templates[0].coverUrl).toBe(result1.templates[0].coverUrl);
    expect(itemsQueriesCount).toBe(1);

    // Update template -> should clear the cache
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return {
          update: vi.fn(() => ({
            eq: vi.fn(() => ({
              select: vi.fn(() => ({
                single: vi.fn(async () => ({ data: SAMPLE_TEMPLATE_ROW, error: null })),
              })),
            })),
          })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });
    await updatePartyTemplate(42, { name: 'New Name' });

    // Restore select implementation
    let nextItemsQueriesCount = 0;
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        const templates = [{
          ...SAMPLE_TEMPLATE_ROW,
          id: 42,
          cover_url: '',
        }];
        return {
          select: vi.fn(function select() { return this; }),
          order: vi.fn(function order() { return this; }),
          range: vi.fn(function range() { return this; }),
          in: vi.fn(function inFn() { return this; }),
          then: (resolve) => resolve({ data: templates, count: 1, error: null }),
        };
      }
      if (table === 'party_song_template_items') {
        nextItemsQueriesCount += 1;
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(function inFn() { return this; }),
          eq: vi.fn(function eqFn() { return this; }),
          order: vi.fn(function order() { return this; }),
          then: (resolve) => resolve({ data: SAMPLE_ITEM_ROWS, error: null }),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      if (table === 'canonical_titles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({
            data: [{ id: 55, cover_image: 'https://cdn.example.com/fallback.jpg' }],
            error: null,
          })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    // Third call -> should fetch from database items again because cache was cleared
    const result3 = await fetchPartyTemplates();
    expect(result3.templates[0].coverUrl).toBeTruthy();
    expect(nextItemsQueriesCount).toBe(1);
  });

  it('fetchPartyTitleGuessSets returns an empty list when the schema is not deployed yet', async () => {
    const missingRelationError = {
      status: 404,
      message: 'Could not find the table public.party_title_guess_sets in the schema cache',
    };

    mockState.from.mockImplementation((table) => {
      if (table === 'party_title_guess_sets') {
        const builder = {
          in() {
            return this;
          },
          order() {
            return this;
          },
          limit() {
            return this;
          },
          then(resolve) {
            return Promise.resolve({
              data: null,
              error: missingRelationError,
            }).then(resolve);
          },
        };

        return {
          select: vi.fn(() => builder),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await fetchPartyTitleGuessSets();
    expect(result).toEqual([]);
  });

  it('startPartyMatch falls back to a friendly title guess error when question tables are unavailable', async () => {
    const hostToken = getPartyGuestToken();
    const missingRelationError = {
      status: 404,
      message: 'relation "public.party_title_guess_questions" does not exist',
    };

    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      host_member_token: hostToken,
      status: 'lobby',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: {
        modeType: 'title-guess',
        titleGuessSetId: '12',
        titleGuessSetName: 'Anime Side Cast',
        roundCount: 5,
      },
    }];
    mockState.partyRoomMembersSelectResponse = [{
      room_id: 'room-1',
      member_token: hostToken,
      is_ready: true,
      joined_at: '2026-03-29T10:00:00.000Z',
    }];

    mockState.from.mockImplementation((table) => {
      if (table === 'party_rooms') {
        return {
          select: vi.fn(() => createPartyRoomsSelectBuilder()),
        };
      }

      if (table === 'party_room_members') {
        return {
          select: vi.fn(() => createPartyRoomMembersSelectBuilder()),
        };
      }

      if (table === 'party_title_guess_questions') {
        return {
          select: vi.fn(() => ({
            eq() {
              return this;
            },
            order() {
              this._orderCount = (this._orderCount || 0) + 1;
              if (this._orderCount >= 2) {
                return Promise.resolve({
                  data: null,
                  error: missingRelationError,
                });
              }
              return this;
            },
          })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    await expect(startPartyMatch({ id: 'room-1' })).rejects.toMatchObject({
      message: 'Not enough ready Guess the Title questions to start this room.',
    });
  });

  it('startPartyMatch tolerates Supabase RPC builders that do not expose .catch()', async () => {
    const hostToken = getPartyGuestToken();

    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'lobby',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: {
        modeType: 'title-guess',
        titleGuessSetId: '1200',
        titleGuessSetName: 'Anime Side Cast',
        titleGuessQuestionCount: 2,
        roundCount: 2,
        timePerRoundSec: 7,
        revealSec: 10,
      },
    }];
    mockState.partyRoomMembersSelectResponse = [{
      room_id: 'room-1',
      member_token: hostToken,
      is_ready: true,
      joined_at: '2026-03-29T10:00:00.000Z',
    }];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: {
        modeType: 'title-guess',
        titleGuessSetId: '1200',
        titleGuessSetName: 'Anime Side Cast',
        titleGuessQuestionCount: 2,
        roundCount: 2,
        timePerRoundSec: 7,
        revealSec: 10,
      },
      current_match: {
        id: 'title-guess-match-1',
        modeType: 'title-guess',
        phase: 'countdown',
      },
    }];

    mockState.rpc.mockImplementation((fn, params = {}) => {
      mockState.rpcCalls.push({ fn, params });

      if (fn === 'increment_party_title_guess_play_count') {
        return {
          then(onFulfilled, onRejected) {
            return Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected);
          },
        };
      }

      return Promise.resolve({ data: null, error: null });
    });

    mockState.from.mockImplementation((table) => {
      if (table === 'party_rooms') {
        return {
          update: vi.fn((payload) => createPartyRoomsUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomsSelectBuilder()),
        };
      }

      if (table === 'party_room_members') {
        return {
          select: vi.fn(() => createPartyRoomMembersSelectBuilder()),
        };
      }

      if (table === 'party_title_guess_questions') {
        return {
          select: vi.fn(() => ({
            eq() {
              return this;
            },
            order() {
              this._orderCount = (this._orderCount || 0) + 1;
              if (this._orderCount >= 2) {
                return Promise.resolve({
                  data: [
                    {
                      id: 401,
                      answer_title_id: 77,
                      answer_aliases: ['Haikyuu!!', 'Haikyu!!'],
                      difficulty_tier: 2,
                      sort_order: 0,
                      party_title_guess_clues: [
                        {
                          id: 1,
                          clue_order: 1,
                          clue_role_bucket: 'supporting',
                          character_id: 1001,
                          character_name_snapshot: 'Clue A',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-a.jpg',
                        },
                        {
                          id: 2,
                          clue_order: 2,
                          clue_role_bucket: 'supporting',
                          character_id: 1002,
                          character_name_snapshot: 'Clue B',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-b.jpg',
                        },
                        {
                          id: 3,
                          clue_order: 3,
                          clue_role_bucket: 'main-side',
                          character_id: 1003,
                          character_name_snapshot: 'Clue C',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-c.jpg',
                        },
                        {
                          id: 4,
                          clue_order: 4,
                          clue_role_bucket: 'main-side',
                          character_id: 1004,
                          character_name_snapshot: 'Clue D',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-d.jpg',
                        },
                      ],
                    },
                    {
                      id: 402,
                      answer_title_id: 78,
                      answer_aliases: ['Kuroko no Basket', 'Kuroko’s Basketball'],
                      difficulty_tier: 2,
                      sort_order: 1,
                      party_title_guess_clues: [
                        {
                          id: 5,
                          clue_order: 1,
                          clue_role_bucket: 'supporting',
                          character_id: 2001,
                          character_name_snapshot: 'Clue E',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-e.jpg',
                        },
                        {
                          id: 6,
                          clue_order: 2,
                          clue_role_bucket: 'supporting',
                          character_id: 2002,
                          character_name_snapshot: 'Clue F',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-f.jpg',
                        },
                        {
                          id: 7,
                          clue_order: 3,
                          clue_role_bucket: 'main-side',
                          character_id: 2003,
                          character_name_snapshot: 'Clue G',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-g.jpg',
                        },
                        {
                          id: 8,
                          clue_order: 4,
                          clue_role_bucket: 'main-side',
                          character_id: 2004,
                          character_name_snapshot: 'Clue H',
                          character_image_url_snapshot: 'https://cdn.example.com/clue-h.jpg',
                        },
                      ],
                    },
                  ],
                  error: null,
                });
              }
              return this;
            },
          })),
        };
      }

      if (table === 'canonical_titles') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [{
                id: 77,
                canonical_title: 'Haikyuu!!',
                aliases_cache: [{ alias: 'Haikyu!!' }],
              }, {
                id: 78,
                canonical_title: 'Kuroko no Basket',
                aliases_cache: [{ alias: 'Kuroko’s Basketball' }],
              }],
              error: null,
            })),
          })),
        };
      }

      if (table === 'title_characters') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [
                { id: 1001, canonical_title_id: 77, name_full: 'Clue A', image_url: 'https://cdn.example.com/clue-a.jpg' },
                { id: 1002, canonical_title_id: 77, name_full: 'Clue B', image_url: 'https://cdn.example.com/clue-b.jpg' },
                { id: 1003, canonical_title_id: 77, name_full: 'Clue C', image_url: 'https://cdn.example.com/clue-c.jpg' },
                { id: 1004, canonical_title_id: 77, name_full: 'Clue D', image_url: 'https://cdn.example.com/clue-d.jpg' },
                { id: 2001, canonical_title_id: 78, name_full: 'Clue E', image_url: 'https://cdn.example.com/clue-e.jpg' },
                { id: 2002, canonical_title_id: 78, name_full: 'Clue F', image_url: 'https://cdn.example.com/clue-f.jpg' },
                { id: 2003, canonical_title_id: 78, name_full: 'Clue G', image_url: 'https://cdn.example.com/clue-g.jpg' },
                { id: 2004, canonical_title_id: 78, name_full: 'Clue H', image_url: 'https://cdn.example.com/clue-h.jpg' },
              ],
              error: null,
            })),
          })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const nextRoom = await startPartyMatch({ id: 'room-1' });

    expect(nextRoom?.status).toBe('live');
    expect(mockState.rpcCalls.some((call) => call.fn === 'increment_party_title_guess_play_count')).toBe(true);
  });

  it('startPartyMatch loads tierlist templates from category-based schema without entity_type', async () => {
    const hostToken = getPartyGuestToken();

    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'lobby',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: {
        modeType: 'tierlist',
        tierlistTemplateId: 'template-1',
        tierlistItemCount: 2,
      },
    }];
    mockState.partyRoomMembersSelectResponse = [{
      room_id: 'room-1',
      member_token: hostToken,
      is_ready: true,
      joined_at: '2026-03-29T10:00:00.000Z',
    }];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: {
        modeType: 'tierlist',
        tierlistTemplateId: 'template-1',
        tierlistItemCount: 2,
      },
      current_match: {
        id: 'tierlist-match-1',
        modeType: 'tierlist',
      },
    }];

    mockState.from.mockImplementation((table) => {
      if (table === 'party_room_members') {
        return {
          update: vi.fn((payload) => createPartyRoomMembersUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomMembersSelectBuilder()),
        };
      }

      if (table === 'party_rooms') {
        return {
          update: vi.fn((payload) => createPartyRoomsUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomsSelectBuilder()),
        };
      }

      if (table === 'tierlist_templates') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn(() => ({
              maybeSingle: vi.fn(async () => ({
                data: {
                  id: 'template-1',
                  title: 'Best Shonen',
                  category: 'general',
                  title_ids: [101, 202],
                  custom_items: [],
                  default_rows: ['S', 'A', 'B'],
                },
                error: null,
              })),
            })),
          })),
        };
      }

      if (table === 'canonical_titles') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [
                {
                  id: 101,
                  canonical_title: 'Fullmetal Alchemist: Brotherhood',
                  title_en: 'Fullmetal Alchemist: Brotherhood',
                  title_th: 'แขนกล คนแปรธาตุ',
                  cover_image: 'https://cdn.example.com/fmab.jpg',
                  banner_image: '',
                },
                {
                  id: 202,
                  canonical_title: 'Hunter x Hunter',
                  title_en: 'Hunter x Hunter',
                  title_th: '',
                  cover_image: 'https://cdn.example.com/hxh.jpg',
                  banner_image: '',
                },
              ],
              error: null,
            })),
          })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const nextRoom = await startPartyMatch({ id: 'room-1' });
    const updateOperation = mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update');
    const allItems = updateOperation?.payload?.current_match?.allItems || {};

    expect(nextRoom?.status).toBe('live');
    expect(Object.values(allItems)).toHaveLength(2);
    expect(Object.values(allItems)[0]).toEqual(expect.objectContaining({
      entityType: 'title',
    }));
  });

  it('startPartyMatch filters out title guess questions whose clues do not match the answer title', async () => {
    const hostToken = getPartyGuestToken();

    mockState.partyRoomsSelectResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'lobby',
      updated_at: '2026-03-29T10:00:01.000Z',
      settings: {
        modeType: 'title-guess',
        titleGuessSetId: '1200',
        titleGuessSetName: 'Anime Side Cast',
        titleGuessQuestionCount: 2,
        roundCount: 2,
        timePerRoundSec: 7,
        revealSec: 10,
      },
    }];
    mockState.partyRoomMembersSelectResponse = [{
      room_id: 'room-1',
      member_token: hostToken,
      is_ready: true,
      joined_at: '2026-03-29T10:00:00.000Z',
    }];
    mockState.partyRoomsUpdateResponse = [{
      id: 'room-1',
      room_code: 'ABCD12',
      host_member_token: hostToken,
      status: 'live',
      updated_at: '2026-03-29T10:00:02.000Z',
      settings: {
        modeType: 'title-guess',
        titleGuessSetId: '1200',
        titleGuessSetName: 'Anime Side Cast',
        titleGuessQuestionCount: 2,
        roundCount: 2,
        timePerRoundSec: 7,
        revealSec: 10,
      },
      current_match: {
        id: 'title-guess-match-1',
        modeType: 'title-guess',
        phase: 'countdown',
      },
    }];

    mockState.from.mockImplementation((table) => {
      if (table === 'party_rooms') {
        return {
          update: vi.fn((payload) => createPartyRoomsUpdateBuilder(payload)),
          select: vi.fn(() => createPartyRoomsSelectBuilder()),
        };
      }

      if (table === 'party_room_members') {
        return {
          select: vi.fn(() => createPartyRoomMembersSelectBuilder()),
        };
      }

      if (table === 'party_title_guess_questions') {
        return {
          select: vi.fn(() => ({
            eq() {
              return this;
            },
            order() {
              this._orderCount = (this._orderCount || 0) + 1;
              if (this._orderCount >= 2) {
                return Promise.resolve({
                  data: [
                    {
                      id: 401,
                      answer_title_id: 77,
                      answer_aliases: ['Haikyuu!!'],
                      difficulty_tier: 2,
                      sort_order: 0,
                      party_title_guess_clues: [
                        { id: 1, clue_order: 1, clue_role_bucket: 'supporting', character_id: 1001, character_name_snapshot: 'Clue A' },
                        { id: 2, clue_order: 2, clue_role_bucket: 'supporting', character_id: 1002, character_name_snapshot: 'Clue B' },
                        { id: 3, clue_order: 3, clue_role_bucket: 'main-side', character_id: 1003, character_name_snapshot: 'Clue C' },
                        { id: 4, clue_order: 4, clue_role_bucket: 'main-side', character_id: 1004, character_name_snapshot: 'Clue D' },
                      ],
                    },
                    {
                      id: 402,
                      answer_title_id: 78,
                      answer_aliases: ['Kuroko no Basket'],
                      difficulty_tier: 2,
                      sort_order: 1,
                      party_title_guess_clues: [
                        { id: 5, clue_order: 1, clue_role_bucket: 'supporting', character_id: 2001, character_name_snapshot: 'Clue E' },
                        { id: 6, clue_order: 2, clue_role_bucket: 'supporting', character_id: 2002, character_name_snapshot: 'Clue F' },
                        { id: 7, clue_order: 3, clue_role_bucket: 'main-side', character_id: 2003, character_name_snapshot: 'Clue G' },
                        { id: 8, clue_order: 4, clue_role_bucket: 'main-side', character_id: 2004, character_name_snapshot: 'Clue H' },
                      ],
                    },
                    {
                      id: 403,
                      answer_title_id: 79,
                      answer_aliases: ['Blue Lock'],
                      difficulty_tier: 2,
                      sort_order: 2,
                      party_title_guess_clues: [
                        { id: 9, clue_order: 1, clue_role_bucket: 'supporting', character_id: 3001, character_name_snapshot: 'Wrong A' },
                        { id: 10, clue_order: 2, clue_role_bucket: 'supporting', character_id: 3002, character_name_snapshot: 'Wrong B' },
                        { id: 11, clue_order: 3, clue_role_bucket: 'main-side', character_id: 3003, character_name_snapshot: 'Wrong C' },
                        { id: 12, clue_order: 4, clue_role_bucket: 'main-side', character_id: 3004, character_name_snapshot: 'Wrong D' },
                      ],
                    },
                  ],
                  error: null,
                });
              }
              return this;
            },
          })),
        };
      }

      if (table === 'canonical_titles') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [
                { id: 77, canonical_title: 'Haikyuu!!', aliases_cache: [] },
                { id: 78, canonical_title: 'Kuroko no Basket', aliases_cache: [] },
                { id: 79, canonical_title: 'Blue Lock', aliases_cache: [] },
              ],
              error: null,
            })),
          })),
        };
      }

      if (table === 'title_characters') {
        return {
          select: vi.fn(() => ({
            in: vi.fn(async () => ({
              data: [
                { id: 1001, canonical_title_id: 77, name_full: 'Clue A', image_url: 'https://cdn.example.com/clue-a.jpg' },
                { id: 1002, canonical_title_id: 77, name_full: 'Clue B', image_url: 'https://cdn.example.com/clue-b.jpg' },
                { id: 1003, canonical_title_id: 77, name_full: 'Clue C', image_url: 'https://cdn.example.com/clue-c.jpg' },
                { id: 1004, canonical_title_id: 77, name_full: 'Clue D', image_url: 'https://cdn.example.com/clue-d.jpg' },
                { id: 2001, canonical_title_id: 78, name_full: 'Clue E', image_url: 'https://cdn.example.com/clue-e.jpg' },
                { id: 2002, canonical_title_id: 78, name_full: 'Clue F', image_url: 'https://cdn.example.com/clue-f.jpg' },
                { id: 2003, canonical_title_id: 78, name_full: 'Clue G', image_url: 'https://cdn.example.com/clue-g.jpg' },
                { id: 2004, canonical_title_id: 78, name_full: 'Clue H', image_url: 'https://cdn.example.com/clue-h.jpg' },
                { id: 3001, canonical_title_id: 80, name_full: 'Wrong A', image_url: 'https://cdn.example.com/wrong-a.jpg' },
                { id: 3002, canonical_title_id: 80, name_full: 'Wrong B', image_url: 'https://cdn.example.com/wrong-b.jpg' },
                { id: 3003, canonical_title_id: 80, name_full: 'Wrong C', image_url: 'https://cdn.example.com/wrong-c.jpg' },
                { id: 3004, canonical_title_id: 80, name_full: 'Wrong D', image_url: 'https://cdn.example.com/wrong-d.jpg' },
              ],
              error: null,
            })),
          })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    const nextRoom = await startPartyMatch({ id: 'room-1' });
    const updateOperation = mockState.operations.find((entry) => entry.table === 'party_rooms' && entry.action === 'update');

    expect(nextRoom?.status).toBe('live');
    expect(updateOperation?.payload?.current_match?.rounds).toHaveLength(2);
    expect(updateOperation?.payload?.current_match?.rounds?.some((round) => round.answerTitleId === 79)).toBe(false);
  });

  it('fetchPartyTemplateDetail throws with kind=not_found when row is missing', async () => {
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return makeTemplateQueryBuilder({ selectData: null, selectError: null }); // maybeSingle returns null
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const err = await fetchPartyTemplateDetail('99').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.kind).toBe('not_found');
  });

  it('fetchPartyTemplateDetail throws with kind=access_denied on RLS error', async () => {
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return makeTemplateQueryBuilder({ selectData: null, selectError: { message: 'permission denied', code: '42501' } });
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const err = await fetchPartyTemplateDetail('42').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err.kind).toBe('access_denied');
  });

  it('fetchPartyTemplateDetail returns template with items on success', async () => {
    mockState.from.mockImplementation((table) => {
      if (table === 'party_song_templates') {
        return makeTemplateQueryBuilder({ selectData: SAMPLE_TEMPLATE_ROW });
      }
      if (table === 'party_song_template_items') {
        return makeTemplateQueryBuilder({ selectData: SAMPLE_ITEM_ROWS });
      }
      if (table === 'canonical_titles') {
        return makeTemplateQueryBuilder({ selectData: [] });
      }
      if (table === 'user_profiles') {
        return {
          select: vi.fn(function select() { return this; }),
          in: vi.fn(async () => ({ data: [], error: null })),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    const result = await fetchPartyTemplateDetail('42');
    expect(result).toMatchObject({ id: '42', name: 'Anime Classics', presetId: 'song-typing' });
    expect(result.items).toHaveLength(3);
  });

  it('replacePartyTemplateItems calls replace_party_template_items RPC with correct args', async () => {
    const items = [
      { songId: 101, sourceTitleId: 55, sourceTitleName: 'AoT', songTitle: 'Guren', themeType: 'OP', artistName: 'LH', mediaUrl: 'https://cdn.example.com/1.mp4', coverUrl: '' },
      {
        provider: 'youtube',
        providerMediaId: 'yt-blue-bird',
        sourceTitleName: 'Naruto',
        resolvedSourceTitleId: 56,
        resolvedSourceTitleName: 'Naruto',
        sourceResolutionStatus: 'linked',
        sourceMatchConfidence: 'high',
        sourceMatchMethod: 'manual',
        songTitle: 'Blue Bird',
        themeType: 'OP',
        artistName: 'IG',
        coverUrl: '',
        playbackStatus: 'ready',
      },
    ];

    await replacePartyTemplateItems(42, items);

    const rpcCall = mockState.rpcCalls.find((c) => c.fn === 'replace_party_template_items');
    expect(rpcCall).toBeTruthy();
    expect(rpcCall.params.p_template_id).toBe(42);

    expect(Array.isArray(rpcCall.params.p_items)).toBe(true);
    expect(rpcCall.params.p_items).toHaveLength(2);
    expect(rpcCall.params.p_items[0]).toMatchObject({ song_id: '101', song_title: 'Guren', position: 0 });
    expect(rpcCall.params.p_items[1]).toMatchObject({
      song_id: '',
      provider_media_id: 'yt-blue-bird',
      resolved_source_title_id: '56',
      resolved_source_title_name: 'Naruto',
      source_resolution_status: 'linked',
      source_match_confidence: 'high',
      source_match_method: 'manual',
      position: 1,
    });
  });

  it('replacePartyTemplateItems throws when RPC returns an error', async () => {
    mockState.rpc.mockImplementation((fn, params) => {
      mockState.rpcCalls.push({ fn, params });
      if (fn === 'replace_party_template_items') {
        return Promise.resolve({ error: { message: 'transaction aborted', code: 'P0001' } });
      }
      return Promise.resolve({ data: null, error: null });
    });

    await expect(replacePartyTemplateItems(42, [{ songId: 1 }])).rejects.toMatchObject({
      message: 'transaction aborted',
    });
  });

  it('uploadPartyTemplateCover uploads into the party template cover bucket and returns a public url', async () => {
    const file = { name: 'cover.png' };
    const result = await uploadPartyTemplateCover('user-1', file);

    expect(mockState.storageUpload).toHaveBeenCalledWith(
      expect.stringMatching(/^user-1\/template-cover-\d+\.png$/),
      file,
      expect.objectContaining({ cacheControl: '31536000', upsert: false }),
    );
    expect(result).toMatch(/^https:\/\/cdn\.example\.com\/uploaded-cover\.jpg\?t=\d+$/);
  });

  it('resolvePartyYoutubeUrl validates the current session before invoking the edge function', async () => {
    mockState.functionsInvoke.mockResolvedValue({
      data: { type: 'video', video: { videoId: 'p_ZH_oqoz7k' } },
      error: null,
    });

    await resolvePartyYoutubeUrl('https://www.youtube.com/watch?v=p_ZH_oqoz7k');

    expect(mockState.authGetSession).toHaveBeenCalled();
    expect(mockState.authGetUser).toHaveBeenCalledWith('access-token-123');
    expect(mockState.functionsInvoke).toHaveBeenCalledWith('party-youtube-resolve', expect.objectContaining({
      body: expect.objectContaining({
        url: 'https://www.youtube.com/watch?v=p_ZH_oqoz7k',
      }),
    }));
  });

  it('resolvePartyYoutubeUrl forwards youtube shorts URLs unchanged', async () => {
    mockState.functionsInvoke.mockResolvedValue({
      data: { type: 'video', video: { videoId: 'Hc4OrO4LRWw' } },
      error: null,
    });

    await resolvePartyYoutubeUrl('https://www.youtube.com/shorts/Hc4OrO4LRWw?feature=share');

    expect(mockState.functionsInvoke).toHaveBeenCalledWith('party-youtube-resolve', expect.objectContaining({
      body: expect.objectContaining({
        url: 'https://www.youtube.com/shorts/Hc4OrO4LRWw?feature=share',
      }),
    }));
  });

  it('resolvePartyYoutubeUrl surfaces parsed function error payloads', async () => {
    mockState.functionsInvoke.mockResolvedValue({
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: {
          json: vi.fn(async () => ({
            error: 'Missing auth token',
            code: 'auth_required',
          })),
        },
      },
    });

    await expect(resolvePartyYoutubeUrl('https://www.youtube.com/watch?v=p_ZH_oqoz7k')).rejects.toMatchObject({
      message: 'Missing auth token',
      code: 'auth_required',
    });
  });

  it('resolvePartyYoutubeUrl refreshes the session and retries once after an invalid JWT response', async () => {
    mockState.functionsInvoke
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: 'Edge Function returned a non-2xx status code',
          context: {
            status: 401,
            json: vi.fn(async () => ({
              code: 401,
              message: 'Invalid JWT',
            })),
          },
        },
      })
      .mockResolvedValueOnce({
        data: { type: 'video', video: { videoId: 'Hc4OrO4LRWw' } },
        error: null,
      });

    const result = await resolvePartyYoutubeUrl('https://www.youtube.com/watch?v=Hc4OrO4LRWw');

    expect(result).toEqual({ type: 'video', video: { videoId: 'Hc4OrO4LRWw' } });
    expect(mockState.authRefreshSession).toHaveBeenCalledTimes(1);
    expect(mockState.functionsInvoke.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(
      mockState.authGetUser.mock.calls.some(([token]) => token === 'refreshed-token-456'),
    ).toBe(true);
  });
});
