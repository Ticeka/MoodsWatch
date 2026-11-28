import { setTimeout as sleep } from 'node:timers/promises';

const ANILIST_API_URL = 'https://graphql.anilist.co';
const REQUEST_INTERVAL_MS = 2200;
let nextRequestAt = 0;

const MEDIA_QUERY = `
  query DiscoverMedia(
    $page: Int!
    $perPage: Int!
    $type: MediaType!
    $sort: [MediaSort!]
    $isAdult: Boolean
    $formatIn: [MediaFormat!]
    $status: MediaStatus
    $statusIn: [MediaStatus]
    $idIn: [Int]
    $startDateAfter: FuzzyDateInt
    $startDateBefore: FuzzyDateInt
    $countryOfOrigin: CountryCode
    $averageScoreGreater: Int
    $popularityGreater: Int
    $includePeople: Boolean!
  ) {
    Page(page: $page, perPage: $perPage) {
      pageInfo {
        currentPage
        hasNextPage
      }
      media(
        type: $type
        sort: $sort
        isAdult: $isAdult
        format_in: $formatIn
        status: $status
        status_in: $statusIn
        id_in: $idIn
        startDate_greater: $startDateAfter
        startDate_lesser: $startDateBefore
        countryOfOrigin: $countryOfOrigin
        averageScore_greater: $averageScoreGreater
        popularity_greater: $popularityGreater
      ) {
        id
        idMal
        type
        format
        status
        season
        seasonYear
        episodes
        duration
        chapters
        volumes
        countryOfOrigin
        isAdult
        popularity
        averageScore
        meanScore
        favourites
        hashtag
        description(asHtml: false)
        siteUrl
        title {
          romaji
          english
          native
        }
        synonyms
        coverImage {
          extraLarge
          large
        }
        bannerImage
        genres
        tags {
          name
          rank
        }
        startDate {
          year
          month
          day
        }
        endDate {
          year
          month
          day
        }
        studios {
          nodes {
            name
            isAnimationStudio
          }
        }
        trailer {
          id
          site
          thumbnail
        }
        nextAiringEpisode {
          airingAt
          timeUntilAiring
          episode
        }
        characters(sort: ROLE, perPage: 12) @include(if: $includePeople) {
          edges {
            role
            node {
              id
              name { full native }
              image { large }
            }
            voiceActors(language: JAPANESE) {
              id
              name { full native }
              image { large }
            }
          }
        }
        staff(perPage: 8) @include(if: $includePeople) {
          edges {
            role
            node {
              id
              name { full native }
              image { large }
            }
          }
        }
      }
    }
  }
`;

export async function fetchAniListPage({
  page = 1,
  perPage = 25,
  type = 'ANIME',
  sort = ['POPULARITY_DESC'],
  isAdult = false,
  formatIn,
  status,
  statusIn,
  idIn,
  startDateAfter,
  startDateBefore,
  countryOfOrigin,
  averageScoreGreater,
  popularityGreater,
  includePeople = true,
}) {
  const requestAt = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = requestAt + REQUEST_INTERVAL_MS;
  if (requestAt > Date.now()) await sleep(requestAt - Date.now());

  const response = await fetch(ANILIST_API_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      query: MEDIA_QUERY,
      variables: {
        page, perPage, type, sort, isAdult, formatIn, status, statusIn, idIn,
        startDateAfter, startDateBefore, countryOfOrigin, averageScoreGreater, popularityGreater, includePeople,
      },
    }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    throw new Error(`AniList request failed (HTTP ${response.status})${retryAfter ? `. Retry-After: ${retryAfter}` : ''}`);
  }

  const json = await response.json();
  if (json.errors?.length) {
    throw new Error(json.errors.map((error) => error.message).join('; '));
  }

  const result = json.data?.Page;
  if (!Array.isArray(result?.media) || typeof result.pageInfo?.hasNextPage !== 'boolean') {
    throw new Error('AniList returned an invalid page');
  }
  return result;
}
