import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchAniListGraphQL } from '@/shared/lib/anilist';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@/shared/lib/supabase', () => ({
  supabase: { functions: { invoke } },
}));

const singleMediaQuery = 'query ($id: Int!) { Media(id: $id) { id } }';
const catalogQuery = 'query { Page { media { id } } }';
const media = { Media: { id: 1 } };
const variables = { id: 1 };
const allowDirectMediaById = { allowDirectMediaById: true };
let fetchMock;

function edgeError(payload, status) {
  return {
    name: 'FunctionsHttpError',
    context: new Response(JSON.stringify(payload), { status }),
  };
}

beforeEach(() => {
  invoke.mockReset();
  fetchMock = vi.fn().mockImplementation(async () => (
    new Response(JSON.stringify({ data: media }))
  ));
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('DEV', false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('AniList staff lookups', () => {
  it('keeps the authenticated Edge Function as the primary route', async () => {
    invoke.mockResolvedValue({ data: { data: media }, error: null });
    const result = await fetchAniListGraphQL(singleMediaQuery, variables, allowDirectMediaById);

    expect(result).toEqual(media);
    expect(invoke).toHaveBeenCalledWith('anilist-proxy', {
      body: { query: singleMediaQuery, variables },
      signal: undefined,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses a credential-free public request for opted-in media lookups when the function is missing', async () => {
    invoke.mockResolvedValue({ error: edgeError({ code: 'NOT_FOUND' }, 404) });
    const signal = new AbortController().signal;
    const result = await fetchAniListGraphQL(singleMediaQuery, variables, { ...allowDirectMediaById, signal });

    expect(result).toEqual(media);
    expect(fetchMock).toHaveBeenCalledWith('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ query: singleMediaQuery, variables }),
      signal,
    });
  });

  it('handles a browser transport failure when no HTTP response is visible', async () => {
    invoke.mockResolvedValue({ error: { name: 'FunctionsFetchError', context: new TypeError('Failed to fetch') } });
    const result = await fetchAniListGraphQL(singleMediaQuery, variables, allowDirectMediaById);

    expect(result).toEqual(media);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps catalog Page operations on the authenticated route', async () => {
    invoke.mockResolvedValue({ error: edgeError({ code: 'NOT_FOUND' }, 404) });

    await expect(fetchAniListGraphQL(catalogQuery)).rejects.toThrow('Check that the anilist-proxy Supabase Edge Function is deployed and reachable.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not retry an upstream not-found or a gateway authorization failure as a public query', async () => {
    invoke
      .mockResolvedValueOnce({ error: edgeError({ errors: [{ message: 'Media not found' }] }, 404) })
      .mockResolvedValueOnce({ error: edgeError({ message: 'Invalid JWT' }, 401) });

    await expect(fetchAniListGraphQL(singleMediaQuery, variables, allowDirectMediaById)).rejects.toThrow('404: Media not found');
    await expect(fetchAniListGraphQL(singleMediaQuery, variables, allowDirectMediaById)).rejects.toThrow('401: Invalid JWT');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves the upstream HTTP 429 for the existing caller retry logic', async () => {
    invoke.mockResolvedValue({ error: edgeError({ code: 'NOT_FOUND' }, 404) });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ errors: [{ message: 'Too many requests' }] }), { status: 429 }));

    await expect(fetchAniListGraphQL(singleMediaQuery, variables, allowDirectMediaById)).rejects.toThrow('429: Too many requests');
  });

  it('does not start a public request when the caller aborts during the proxy request', async () => {
    const controller = new AbortController();
    invoke.mockImplementation(async () => {
      controller.abort();
      return { error: { name: 'FunctionsFetchError' } };
    });

    await expect(fetchAniListGraphQL(singleMediaQuery, variables, {
      ...allowDirectMediaById, signal: controller.signal,
    })).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the local Vite proxy in development', async () => {
    vi.stubEnv('DEV', true);
    const result = await fetchAniListGraphQL(singleMediaQuery, variables);

    expect(result).toEqual(media);
    expect(fetchMock.mock.calls[0][0]).toBe('/anilist-gql');
    expect(invoke).not.toHaveBeenCalled();
  });
});
