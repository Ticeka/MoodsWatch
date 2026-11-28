const JIKAN_API_URL = 'https://jikan.lucashdo.com/v1';
const SOURCE_PAGE_SIZE = 50;
const REQUEST_INTERVAL_MS = 1100;
const REQUEST_TIMEOUT_MS = 15000;
let nextRequestAt = 0;

function wait(ms, signal) {
  signal?.throwIfAborted();
  if (ms <= 0) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

async function fetchJikan(path, signal) {
  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const now = Date.now();
    const requestAt = Math.max(now, nextRequestAt);
    nextRequestAt = requestAt + REQUEST_INTERVAL_MS;
    await wait(requestAt - now, signal);

    const controller = new AbortController();
    const forwardAbort = () => controller.abort(signal.reason);
    signal?.throwIfAborted();
    signal?.addEventListener('abort', forwardAbort, { once: true });
    const timeout = setTimeout(() => {
      controller.abort(new DOMException('Jikan Edge request timed out', 'TimeoutError'));
    }, REQUEST_TIMEOUT_MS);

    let response;
    let payload;
    try {
      response = await fetch(`${JIKAN_API_URL}${path}`, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      payload = await response.json().catch(() => null);
      controller.signal.throwIfAborted();
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', forwardAbort);
    }

    if (response.ok && payload) return payload;
    if (response.status !== 429 || attempt === 2) {
      const detail = payload?.error?.message;
      throw new Error(`Jikan Edge HTTP ${response.status}${detail ? ` (${detail})` : ''}`);
    }

    const retryAfter = Number(response.headers.get('retry-after'));
    const retryDelay = retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : REQUEST_INTERVAL_MS * (attempt + 1);
    nextRequestAt = Math.max(nextRequestAt, Date.now() + retryDelay);
  }
}

export function mapJikanMangaStatus(value) {
  const status = String(value || '').toLowerCase();
  if (status.includes('finished')) return 'completed';
  if (status.includes('hiatus')) return 'hiatus';
  if (status.includes('discontinu') || status.includes('cancel')) return 'cancelled';
  if (status.includes('not yet')) return 'upcoming';
  return 'ongoing';
}

export async function fetchJikanMangaPage({
  page = 1,
  limit = 25,
  genres = '49',
  genresExclude,
  orderBy = 'start_date',
  direction = 'desc',
  signal,
} = {}) {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > SOURCE_PAGE_SIZE) {
    throw new Error('Choose a positive Jikan page number and 1 to 50 candidates per page');
  }

  const params = new URLSearchParams({
    type: 'manhwa',
    genres,
    order_by: orderBy === 'popularity' ? 'members' : orderBy,
    sort: direction,
  });

  // Jikan Edge search pages are fixed at 50 candidates. A smaller import page must keep the same source order.
  const offset = (page - 1) * limit;
  let sourcePage = Math.floor(offset / SOURCE_PAGE_SIZE) + 1;
  let start = offset % SOURCE_PAGE_SIZE;
  let remaining = limit;
  let hasNextPage = false;
  const candidates = [];
  while (remaining > 0) {
    params.set('page', String(sourcePage));
    const result = await fetchJikan(`/manga?${params}`, signal);
    if (!Array.isArray(result.data) || typeof result.meta?.pagination?.hasNextPage !== 'boolean') {
      throw new Error('Jikan Edge returned an invalid manga page');
    }
    const count = Math.min(remaining, SOURCE_PAGE_SIZE - start);
    const end = start + count;
    candidates.push(...result.data.slice(start, end));
    hasNextPage = end < result.data.length || result.meta.pagination.hasNextPage;
    if (!hasNextPage) break;
    remaining -= count;
    sourcePage += 1;
    start = 0;
  }

  const excludedIds = new Set(String(genresExclude || '').split(',').map(Number));
  const data = [];
  // Search rows omit genres, aliases, and release status. Read the corresponding detail before importing.
  for (const { malId } of candidates) {
    if (!Number.isInteger(malId) || malId <= 0) throw new Error('Jikan Edge returned an invalid manga ID');
    const { data: manga } = await fetchJikan(`/manga/${malId}`, signal);
    if (
      manga?.malId !== malId ||
      !manga.title ||
      ![manga.genres, manga.themes, manga.demographics].every(Array.isArray)
    ) {
      throw new Error(`Jikan Edge returned incomplete manga details for MAL ID ${malId}`);
    }
    const hasExcludedGenre = [...manga.genres, ...manga.themes, ...manga.demographics]
      .some((entry) => excludedIds.has(entry.malId));
    if (!hasExcludedGenre) data.push(manga);
  }

  return { data, hasNextPage };
}
