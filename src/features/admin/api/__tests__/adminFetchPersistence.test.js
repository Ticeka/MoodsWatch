import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabase } from '@/shared/lib/supabase';
import { upsertTitle } from '../adminFetchPersistenceApi';

vi.mock('@/shared/lib/supabase', () => ({ supabase: { from: vi.fn() } }));

const pendingKey = 'admin_anilist_import_pending';
const expired = { externalId: '42', token: 'prior-attempt', leaseUntil: 0 };
const title = {
  anilistId: '42',
  canonical: { slug: 'test-42', canonical_title: 'Test' },
  aliases: [],
  genres: [],
  tags: [],
  moodIds: [],
  sourceRef: { provider: 'anilist', external_id: '42' },
};

function mockQueries(...responses) {
  const requests = [];
  for (const { table, data = null, error = null } of responses) {
    const response = { data, error };
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      abortSignal: vi.fn().mockReturnThis(),
      update: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockReturnThis(),
      delete: vi.fn().mockReturnThis(),
      insert: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue(response),
      then: (resolve, reject) => Promise.resolve(response).then(resolve, reject),
    };
    requests.push(builder);
    supabase.from.mockImplementationOnce((actualTable) => {
      expect(actualTable).toBe(table);
      return builder;
    });
  }
  return requests;
}

beforeEach(() => supabase.from.mockReset());

describe('AniList title persistence', () => {
  it('protects existing canonical titles when skipping duplicates', async () => {
    const [ref, existing] = mockQueries(
      { table: 'title_source_refs' },
      { table: 'canonical_titles', data: { id: 1, importPending: null } },
    );
    const signal = new AbortController().signal;
    expect(await upsertTitle(title, true, signal)).toBe('skipped');
    expect(ref.abortSignal).toHaveBeenCalledWith(signal);
    expect(existing.abortSignal).toHaveBeenCalledWith(signal);
    expect(supabase.from).toHaveBeenCalledTimes(2);
    expect(existing.update).not.toHaveBeenCalled();
  });

  it('resumes a new title left unlinked and inserts only missing metadata', async () => {
    const [,, claim, , insert, link, finish] = mockQueries(
      { table: 'title_source_refs' },
      { table: 'canonical_titles', data: { id: 1, importPending: expired } },
      { table: 'canonical_titles', data: { id: 1 } },
      { table: 'title_genres', data: [{ genre_name: 'Action' }] },
      { table: 'title_genres' },
      { table: 'title_source_refs', data: { canonical_title_id: 1 } },
      { table: 'canonical_titles' },
    );
    const signal = new AbortController().signal;
    expect(await upsertTitle({ ...title, genres: [{ genre_name: 'action' }, { genre_name: 'Comedy' }] }, true, signal))
      .toBe('imported');
    expect(claim.eq).toHaveBeenCalledWith('raw_payload', JSON.stringify({ [pendingKey]: expired }));
    const newLease = claim.update.mock.calls[0][0].raw_payload;
    expect(insert.insert).toHaveBeenCalledWith([{ canonical_title_id: 1, genre_name: 'Comedy' }]);
    expect(link.upsert).toHaveBeenCalledWith(expect.objectContaining({ canonical_title_id: 1 }), {
      onConflict: 'provider,external_id',
      ignoreDuplicates: true,
    });
    expect(finish.update).toHaveBeenCalledWith({ raw_payload: null });
    expect(finish.eq).toHaveBeenCalledWith('raw_payload', JSON.stringify(newLease));
  });

  it('recognizes an existing matching source link when the marker was left uncleared', async () => {
    const linked = { canonical_title_id: 1, canonical_titles: { importPending: expired } };
    const [,,,, finish] = mockQueries(
      { table: 'title_source_refs', data: linked },
      { table: 'canonical_titles', data: { id: 1 } },
      { table: 'title_source_refs' },
      { table: 'title_source_refs', data: linked },
      { table: 'canonical_titles' },
    );
    expect(await upsertTitle(title, true)).toBe('imported');
    expect(finish.update).toHaveBeenCalledWith({ raw_payload: null });
  });

  it('leaves an active pending import with the current importer', async () => {
    const active = { ...expired, leaseUntil: Date.now() + 30_000 };
    mockQueries({ table: 'title_source_refs', data: { canonical_title_id: 1, canonical_titles: { importPending: active } } });
    await expect(upsertTitle(title, true)).rejects.toMatchObject({ name: 'AniListImportBusyError' });
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });
});
