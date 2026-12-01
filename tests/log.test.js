// Tests the REAL exports of src/lib/log.js: the Log's Recent and Year views.
//
// The contract this guards:
//   - only finished items are in the log, newest first
//   - days are LOCAL calendar days, not a slice of the ISO string
//   - a bulk-logged day (an import stamping dozens of titles with the day they
//     were typed in) is "date unknown": out of the months and the year totals
//   - the year's per-type counters ignore the type filter (they ARE the filter);
//     everything else follows it
import { describe, it, expect } from 'vitest'
import {
  BULK_DAY, byType, finishedDate, groupRecent, lastSevenDays, shortDate, splitFinished, yearReview, yearsOf,
} from '../src/lib/log.js'

// Local-noon instants, so the tests mean the same day in any timezone.
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString()
const done = (id, when, over = {}) => ({
  id, title: id, type: 'movie', status: 'done', finished_at: when, recommended_by: 'me', with: [], ...over,
})

describe('splitFinished', () => {
  it('keeps only finished items, newest first', () => {
    const { dated, undated } = splitFinished([
      done('old', at(2026, 3, 1)),
      { id: 'q', title: 'q', type: 'movie', status: 'queued' },
      { id: 'a', title: 'a', type: 'tv', status: 'active' },
      done('new', at(2026, 11, 20)),
    ])
    expect(dated.map((i) => i.id)).toEqual(['new', 'old'])
    expect(undated).toEqual([])
  })

  it('puts a finished item with no date, or a junk date, in undated', () => {
    const { dated, undated } = splitFinished([
      done('none', null), done('junk', 'not a date'), done('ok', at(2026, 6, 2)),
    ])
    expect(dated.map((i) => i.id)).toEqual(['ok'])
    expect(undated.map((i) => i.id).sort()).toEqual(['junk', 'none'])
  })

  it('treats a bulk-logged day as date unknown, and leaves a busy real day alone', () => {
    const bulk = Array.from({ length: BULK_DAY }, (_, k) => done(`b${k}`, at(2026, 5, 18)))
    const busy = Array.from({ length: BULK_DAY - 1 }, (_, k) => done(`r${k}`, at(2026, 8, 9)))
    const { dated, undated } = splitFinished([...bulk, ...busy])
    expect(undated).toHaveLength(BULK_DAY)
    expect(dated).toHaveLength(BULK_DAY - 1)
    expect(dated.every((i) => i.id.startsWith('r'))).toBe(true)
  })

  it('one title finished once is one finish, however many rows hold it', () => {
    const { dated } = splitFinished([
      done('x1', at(2026, 11, 28), { title: 'MobLand', type: 'tv' }),
      done('x2', at(2026, 11, 28, 20), { title: 'mobland ', type: 'tv', rating: 4 }),
      done('x3', at(2026, 11, 28), { title: 'MobLand', type: 'tv', image_url: 'p.jpg' }),
    ])
    expect(dated).toHaveLength(1)
    expect(dated[0].id).toBe('x2') // the rated row is the one that speaks
  })

  it('two seasons finished the same day are two; an unseasoned twin folds in', () => {
    const tv = (id, season) => done(id, at(2026, 11, 28), { title: 'Severance', type: 'tv', extension: season ? { season } : {} })
    expect(splitFinished([tv('s1', 1), tv('s2', 2)]).dated).toHaveLength(2)
    expect(splitFinished([tv('s1', 1), tv('n1'), tv('n2')]).dated.map((i) => i.id)).toEqual(['s1'])
    expect(splitFinished([tv('n1'), tv('n2')]).dated).toHaveLength(1)
  })

  it('a rewatch on another day, or the film of the book, still counts', () => {
    const { dated } = splitFinished([
      done('a', at(2026, 2, 1), { title: 'Dune' }),
      done('b', at(2026, 9, 1), { title: 'Dune' }),
      done('c', at(2026, 9, 1), { title: 'Dune', type: 'book' }),
    ])
    expect(dated).toHaveLength(3)
  })

  it('duplicate rows do not push a real day over the bulk line', () => {
    const rows = Array.from({ length: BULK_DAY + 3 }, (_, k) => done(`d${k}`, at(2026, 4, 4), { title: `T${k % 3}` }))
    const { dated, undated } = splitFinished(rows)
    expect(dated).toHaveLength(3)
    expect(undated).toEqual([])
  })

  it('uses the local day: 11 PM is still that day', () => {
    const { dated } = splitFinished([done('late', at(2026, 10, 31, 23))])
    expect(dated[0]._day.getMonth()).toBe(9)
    expect(dated[0]._day.getDate()).toBe(31)
  })

  it('reads the noon-UTC stamp a media_entries row carries', () => {
    expect(finishedDate({ finished_at: '2026-07-04T12:00:00Z' }).getMonth()).toBe(6)
  })
})

describe('groupRecent', () => {
  const now = new Date(2026, 10, 30, 15) // Monday Nov 30 2026, local

  it('says it the way a person would', () => {
    const { dated } = splitFinished([
      done('today', at(2026, 11, 30)),
      done('sixago', at(2026, 11, 24, 1)),
      done('sevenago', at(2026, 11, 23, 23)),
      done('early', at(2026, 11, 3)),
      done('oct', at(2026, 10, 12)),
      done('lastyear', at(2025, 12, 25)),
    ])
    const g = groupRecent(dated, now)
    expect(g.map((x) => x.label)).toEqual(
      ['Last 7 days', 'Earlier in November', 'October', 'December 2025'],
    )
    expect(g[0].items.map((i) => i.id)).toEqual(['today', 'sixago'])
    expect(g[1].items.map((i) => i.id)).toEqual(['sevenago', 'early'])
    expect(lastSevenDays(dated, now).map((i) => i.id)).toEqual(['today', 'sixago'])
  })

  it('is rolling, so a Monday morning is not empty', () => {
    const { dated } = splitFinished([done('sat', at(2026, 11, 28))])
    expect(groupRecent(dated, now)[0]).toMatchObject({ key: 'week' })
  })

  it('is empty for nothing', () => {
    expect(groupRecent([], now)).toEqual([])
  })
})

describe('shortDate', () => {
  const now = new Date(2026, 10, 30)
  it('drops the year when it is this one', () => {
    expect(shortDate(new Date(2026, 10, 28), now)).toBe('Nov 28')
    expect(shortDate(new Date(2025, 0, 2), now)).toBe('Jan 2, 2025')
    expect(shortDate(null, now)).toBe('')
  })
})

describe('yearReview', () => {
  const items = [
    done('m1', at(2026, 10, 2), { rating: 5, with: ['Amanda'], recommended_by: 'Ben' }),
    done('m2', at(2026, 10, 9), { rating: 2, recommended_by: 'Ben' }),
    done('t1', at(2026, 10, 20), { type: 'tv', rating: 4, recommended_by: 'Amanda' }),
    done('b1', at(2026, 3, 5), { type: 'book', rating: 5 }),
    done('b0', at(2025, 6, 1), { type: 'book' }),
  ]
  const { dated } = splitFinished(items)

  it('lists the years that have something, newest first', () => {
    expect(yearsOf(dated)).toEqual([2026, 2025])
  })

  it('counts the year, the months and the busiest one', () => {
    const r = yearReview(dated, 2026, { partner: 'Amanda' })
    expect(r.total).toBe(4)
    expect(r.counts).toEqual({ movie: 2, tv: 1, book: 1 })
    expect(r.months[9]).toBe(3)
    expect(r.months[2]).toBe(1)
    expect(r.peak).toBe(3)
    expect(r.peakMonth).toBe(9)
    expect(r.rated).toBe(4)
    expect(r.together).toBe(1)
  })

  it('favorites are four and five only, best first', () => {
    const r = yearReview(dated, 2026)
    expect(r.loved.map((i) => i.rating)).toEqual([5, 5, 4])
    expect(r.loved.some((i) => i.id === 'm2')).toBe(false)
  })

  it('groups finished picks by who recommended them, never "me"', () => {
    const r = yearReview(dated, 2026)
    expect(r.pickers.map((p) => [p.who, p.list.length])).toEqual([['Ben', 2], ['Amanda', 1]])
  })

  it('a type filter narrows everything except the per-type counters', () => {
    const r = yearReview(dated, 2026, { type: 'movie' })
    expect(r.total).toBe(2)
    expect(r.yearTotal).toBe(4)
    expect(r.counts).toEqual({ movie: 2, tv: 1, book: 1 })
    expect(r.months[2]).toBe(0)
    expect(r.items.every((i) => i.type === 'movie')).toBe(true)
  })

  it('an empty year names no busiest month', () => {
    const r = yearReview(dated, 2024)
    expect(r.total).toBe(0)
    expect(r.peakMonth).toBe(null)
    expect(r.loved).toEqual([])
  })

  it('no partner means no together count', () => {
    expect(yearReview(dated, 2026).together).toBe(0)
  })
})

describe('byType', () => {
  it('passes everything for all, or no type', () => {
    const xs = [{ type: 'movie' }, { type: 'book' }]
    expect(byType(xs, 'all')).toHaveLength(2)
    expect(byType(xs)).toHaveLength(2)
    expect(byType(xs, 'book')).toEqual([{ type: 'book' }])
  })
})
