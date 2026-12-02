// JustWatch lookup via the shared edge function (deployed for the Break app).
// Returns { title, year, type, summary, jwUrl, where_to_find, scoring } for the
// best matching result, or null if nothing found / network failure.
//
// The function gates on the project's anon-key JWT shape; we send the key both
// as `apikey` and as `Authorization: Bearer …` so either path works.

const SB_URL = import.meta.env.VITE_SUPABASE_URL
const SB_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY

const norm = (s) => String(s || '')
  .toLowerCase()
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/&/g, 'and')
  .replace(/^(the|a|an)\s+/, '')
  .replace(/[^a-z0-9]+/g, '')

// JustWatch sorts by popularity, so result 0 is often a different, more popular
// title ("Heat" → some 2024 show). A wrong score is worse than no score, so the
// match is marked `_exact` only when the title matches and, given a year, the
// year is within one. Without an exact match the top result still comes back
// (streaming links are useful even when loose) but callers must not trust its
// scores.
export function pickJwMatch(results, title, year) {
  if (!Array.isArray(results) || !results.length) return null
  const want = norm(title)
  const y = Number(year) || null
  const yearOk = (r) => !y || !r.year || Math.abs(r.year - y) <= 1
  const exact = results.find((r) => norm(r.title) === want && yearOk(r))
  if (exact) return { ...exact, _exact: true }
  return { ...results[0], _exact: false }
}

export async function jwLookup(title, year) {
  if (!SB_URL || !SB_ANON_KEY || !title) return null
  const params = new URLSearchParams({ title })
  if (year) params.set('year', String(year))
  try {
    const res = await fetch(`${SB_URL}/functions/v1/justwatch?${params}`, {
      headers: {
        apikey: SB_ANON_KEY,
        Authorization: `Bearer ${SB_ANON_KEY}`,
      },
    })
    if (!res.ok) return null
    const data = await res.json()
    return pickJwMatch(data?.results, title, year)
  } catch {
    return null
  }
}

// Just the Rotten Tomatoes critics score for a title, or null. Used by the
// Discover sheet, which shows a title before anything is enriched. The edge
// function caches for a week, so reopening a tile is free.
export async function rtLookup(title, year) {
  const jw = await jwLookup(title, year)
  if (!jw?._exact || jw.scoring?.rt == null) return null
  return { critics: jw.scoring.rt, certified: !!jw.scoring.rt_certified }
}
