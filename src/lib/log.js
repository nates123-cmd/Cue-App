// The Log: what was finished, and when. Pure functions over the item list that
// useItems() already builds, so the Recent and Year views need no new query and
// no new table.
//
// Two things here are deliberate and easy to "fix" by accident:
//
//   1. Days are LOCAL. finished_at is an ISO instant; a film finished at 11 PM
//      in New York is the next day in UTC. Everything goes through new Date()
//      and the local getters, never a string slice of the ISO value.
//
//   2. A bulk-logged day is not a date. Ink's first import stamped dozens of
//      titles with the day they were typed in, not the day they were watched.
//      Nobody finishes ten things in a day, so a day at or over BULK_DAY is
//      treated as "date unknown": those titles still count as finished, but
//      they are kept out of the months, the recency order and the year totals
//      rather than drawn as one giant spike that never happened.

// The filter the Log offers first, in the order Nate asked for it.
export const LOG_TYPES = ['movie', 'tv', 'book']

export const BULK_DAY = 10

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT = MONTHS.map((m) => m.slice(0, 3))

export const monthName = (m) => MONTHS[m] || ''
export const monthShort = (m) => MONTHS_SHORT[m] || ''

// Local calendar day of a finish, or null when there is no usable date.
export function finishedDate(item) {
  if (!item || !item.finished_at) return null
  const d = new Date(item.finished_at)
  return Number.isNaN(d.getTime()) ? null : d
}

const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

export function byType(items, type) {
  return !type || type === 'all' ? items : items.filter((i) => i.type === type)
}

// How much a row has to say for itself. When the library holds the same title
// twice (it does: a capture and a feed add of one show), the fuller row is the
// one the Log shows.
const weight = (i) => (i.rating ? 8 : 0) + (i.notes ? 4 : 0) + (i.image_url ? 2 : 0) + (i._source === 'rec' ? 1 : 0)

// Split the finished items into the ones with a believable date (newest first,
// each carrying `_day`) and the ones without (no date at all, or a bulk day).
//
// The same title of the same type finished on the same day is one finish, not
// two: duplicate library rows must not double the count. The same title on a
// different day is a rewatch and stays.
export function splitFinished(items) {
  const done = (items || []).filter((i) => i.status === 'done')
  const seen = new Map()
  for (const i of done) {
    const d = finishedDate(i)
    const base = `${i.type}|${(i.title || '').toLowerCase().trim()}|${d ? dayKey(d) : ''}`
    // Two seasons of one show are two finishes; a row with no season on it is
    // the same show captured twice, and folds into a seasoned row below.
    const season = i.type === 'tv' ? (i.extension?.season ?? '') : ''
    const key = `${base}|${season}`
    const prev = seen.get(key)
    if (!prev || weight(i) > weight(prev.i)) seen.set(key, { i, d, base, season })
  }
  const seasoned = new Set()
  for (const v of seen.values()) if (v.season !== '') seasoned.add(v.base)
  const unique = Array.from(seen.values()).filter((v) => v.season !== '' || !seasoned.has(v.base))
  const perDay = new Map()
  for (const { d } of unique) if (d) perDay.set(dayKey(d), (perDay.get(dayKey(d)) || 0) + 1)
  const dated = []
  const undated = []
  for (const { i, d } of unique) {
    if (d && perDay.get(dayKey(d)) < BULK_DAY) dated.push({ ...i, _day: d })
    else undated.push(i)
  }
  dated.sort((a, b) => b._day - a._day)
  undated.sort((a, b) => (a.title || '').localeCompare(b.title || ''))
  return { dated, undated }
}

// Midnight six days back: with today, a rolling seven days. Rolling rather than
// a calendar week on purpose, so "lately" is not empty every Monday morning.
function lastWeekStart(now) {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)
}

// The last seven days, as a list (newest first). `dated` from splitFinished.
export function lastSevenDays(dated, now = new Date()) {
  const from = lastWeekStart(now)
  return dated.filter((i) => i._day >= from)
}

// Recent, as a person would say it: the last seven days, the rest of this
// month, then month by month, with the year added once it is not this one.
// Input is `dated` from splitFinished (newest first); order is preserved.
export function groupRecent(dated, now = new Date()) {
  const wk = lastWeekStart(now)
  const groups = []
  const push = (key, label, item) => {
    const last = groups[groups.length - 1]
    if (last && last.key === key) last.items.push(item)
    else groups.push({ key, label, items: [item] })
  }
  for (const i of dated) {
    const d = i._day
    const y = d.getFullYear()
    const m = d.getMonth()
    if (d >= wk) push('week', 'Last 7 days', i)
    else if (y === now.getFullYear() && m === now.getMonth()) push('month', `Earlier in ${MONTHS[m]}`, i)
    else push(`${y}-${m}`, y === now.getFullYear() ? MONTHS[m] : `${MONTHS[m]} ${y}`, i)
  }
  return groups
}

// "Nov 28", or "Nov 28, 2025" once it is not this year.
export function shortDate(d, now = new Date()) {
  if (!d) return ''
  const base = `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`
  return d.getFullYear() === now.getFullYear() ? base : `${base}, ${d.getFullYear()}`
}

// Years that have at least one dated finish, newest first.
export function yearsOf(dated) {
  return Array.from(new Set(dated.map((i) => i._day.getFullYear()))).sort((a, b) => b - a)
}

// Everything the Year view draws, for one year and one type filter.
// `dated` is unfiltered; the per-type counts always describe the whole year so
// the counters can act as the filter, while everything else follows `type`.
export function yearReview(dated, year, { type = 'all', partner = null } = {}) {
  const inYear = dated.filter((i) => i._day.getFullYear() === year)
  const counts = {}
  for (const i of inYear) counts[i.type] = (counts[i.type] || 0) + 1

  const items = byType(inYear, type)
  const months = Array.from({ length: 12 }, () => 0)
  for (const i of items) months[i._day.getMonth()] += 1
  const peak = Math.max(0, ...months)

  const rated = items.filter((i) => i.rating)
  // Favourites: the top of the scale only, best first, most recent breaking ties.
  const loved = rated.filter((i) => i.rating >= 4)
    .sort((a, b) => (b.rating - a.rating) || (b._day - a._day))

  // Whose picks got finished. 'me' is not a recommender.
  const from = new Map()
  for (const i of items) {
    const who = i.recommended_by
    if (!who || who === 'me') continue
    if (!from.has(who)) from.set(who, [])
    from.get(who).push(i)
  }
  const pickers = Array.from(from, ([who, list]) => ({ who, list }))
    .sort((a, b) => b.list.length - a.list.length)

  return {
    year,
    total: items.length,
    yearTotal: inYear.length,
    counts,
    months,
    peak,
    // null when the year is empty, so the caller never names a "busiest" month of zero.
    peakMonth: peak > 0 ? months.indexOf(peak) : null,
    rated: rated.length,
    loved,
    pickers,
    together: partner ? items.filter((i) => (i.with || []).includes(partner)).length : 0,
    items,
  }
}
