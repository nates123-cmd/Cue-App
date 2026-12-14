// One rule for "is this the same thing?", used by the add guard and by the
// load-time merge of Ink's log onto library rows.
//
// Same type, and then the strongest signal both sides carry:
//   1. TMDB id, when both have one (titles drift: "Mobland" vs "MobLand").
//   2. Otherwise a folded title: case, accents, curly quotes, punctuation and a
//      leading "The/A/An" do not make two things different.
// A show captured twice is one show, but two explicit seasons are two finishes,
// so TV rows that both name a season only match when the seasons agree.

export function titleKey(title) {
  return String(title || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[‘’“”]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(the|a|an) /, '')
    .replace(/ /g, '')
}

const tmdbOf = (x) => {
  const v = x?.extension?.tmdb_id ?? x?.facts?.tmdb_id
  return v == null || v === '' ? null : String(v)
}

const seasonOf = (x) => {
  const v = x?.extension?.season
  return v == null || v === '' ? null : String(v)
}

export function sameWork(a, b) {
  if (!a || !b || a.type !== b.type) return false
  if (a.type === 'tv') {
    const sa = seasonOf(a)
    const sb = seasonOf(b)
    if (sa && sb && sa !== sb) return false
  }
  const ta = tmdbOf(a)
  const tb = tmdbOf(b)
  if (ta && tb) return ta === tb
  const ka = titleKey(a.title)
  return ka !== '' && ka === titleKey(b.title)
}

// The library row a new draft would duplicate, or null. Only real library rows
// (`_source: 'rec'`) count: an Ink-only log entry is not "already added", and
// promoting one into the library has to keep working.
export function findDuplicate(items, draft) {
  if (!draft || !draft.title) return null
  const hits = (items || []).filter((i) => i._source === 'rec' && sameWork(i, draft))
  if (!hits.length) return null
  // Prefer the row you are most likely thinking of: in progress, then queued,
  // then finished; newest first within each.
  const rank = { active: 0, queued: 1, done: 2 }
  return hits.slice().sort((a, b) =>
    ((rank[a.status] ?? 1) - (rank[b.status] ?? 1)) || (b.created_at || '').localeCompare(a.created_at || ''))[0]
}

// Which library row an Ink log entry belongs to. The old merge stamped the
// finish onto EVERY row with the same title, so a queued duplicate (or the
// book of a film you watched) showed up in the Log as a second finish. Now it
// lands on one row of the same type: one already finished if there is one,
// else the oldest, which is the one that existed when the entry was logged.
export function pickMediaTarget(recs, entry) {
  const hits = (recs || []).filter((r) => sameWork(r, entry))
  if (!hits.length) return null
  return hits.slice().sort((a, b) =>
    ((a.finished_at ? 0 : 1) - (b.finished_at ? 0 : 1)) || (a.created_at || '').localeCompare(b.created_at || ''))[0]
}
