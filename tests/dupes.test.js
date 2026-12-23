import { describe, it, expect } from 'vitest'
import { titleKey, sameWork, findDuplicate, pickMediaTarget } from '../src/lib/dupes'

describe('titleKey', () => {
  it('folds case, curly quotes, punctuation, accents and a leading article', () => {
    expect(titleKey("The Time Traveler’s Wife")).toBe(titleKey("time traveler's wife"))
    expect(titleKey('Amélie')).toBe(titleKey('Amelie'))
    expect(titleKey('In & Of Itself')).toBe(titleKey('in and of itself'))
    expect(titleKey('MobLand')).toBe(titleKey('Mobland'))
  })
  it('keeps different titles apart', () => {
    expect(titleKey('Theory of Everything')).not.toBe(titleKey('The Everything'))
  })
})

describe('sameWork', () => {
  it('needs the same type', () => {
    expect(sameWork({ type: 'book', title: 'Project Hail Mary' }, { type: 'movie', title: 'Project Hail Mary' })).toBe(false)
  })
  it('trusts tmdb ids over titles when both have one', () => {
    expect(sameWork({ type: 'tv', title: 'Mobland', extension: { tmdb_id: 247718 } }, { type: 'tv', title: 'MobLand (2025)', extension: { tmdb_id: '247718' } })).toBe(true)
    expect(sameWork({ type: 'movie', title: 'Fjord', extension: { tmdb_id: 1 } }, { type: 'movie', title: 'Fjord', extension: { tmdb_id: 2 } })).toBe(false)
  })
  it('falls back to the title when only one side has an id', () => {
    expect(sameWork({ type: 'movie', title: 'Fjord' }, { type: 'movie', title: 'Fjord', extension: { tmdb_id: 1401459 } })).toBe(true)
  })
  it('two explicit seasons are two things; a season-less row matches either', () => {
    const s1 = { type: 'tv', title: 'Search Party', extension: { season: 1 } }
    const s4 = { type: 'tv', title: 'Search Party', extension: { season: 4 } }
    expect(sameWork(s1, s4)).toBe(false)
    expect(sameWork(s1, { type: 'tv', title: 'Search Party' })).toBe(true)
  })
})

describe('findDuplicate', () => {
  const lib = [
    { id: 'a', _source: 'rec', type: 'book', title: 'Gone Girl', status: 'done', created_at: '2026-01-01' },
    { id: 'b', _source: 'rec', type: 'book', title: 'Gone Girl', status: 'queued', created_at: '2026-02-01' },
    { id: 'm', _source: 'media', type: 'movie', title: 'Weapons', status: 'done' },
  ]
  it('finds the existing row, preferring one not yet finished', () => {
    expect(findDuplicate(lib, { type: 'book', title: 'gone girl' }).id).toBe('b')
  })
  it('ignores Ink-only log items so they can still be promoted', () => {
    expect(findDuplicate(lib, { type: 'movie', title: 'Weapons' })).toBe(null)
  })
  it('returns null for something new', () => {
    expect(findDuplicate(lib, { type: 'movie', title: 'Gone Girl' })).toBe(null)
  })
})

describe('pickMediaTarget', () => {
  it('lands a log entry on the finished duplicate, not the queued one', () => {
    const recs = [
      { id: 'q', type: 'book', title: "The Time Traveler's Wife", created_at: '2026-05-29', finished_at: null },
      { id: 'd', type: 'book', title: "The Time Traveler's Wife", created_at: '2026-07-08', finished_at: '2026-07-15T03:41:35Z' },
    ]
    expect(pickMediaTarget(recs, { type: 'book', title: "The Time Traveler's Wife" }).id).toBe('d')
  })
  it('never crosses types (a watched film does not finish the book)', () => {
    const recs = [{ id: 'b', type: 'book', title: 'Project Hail Mary', created_at: '2026-07-15' }]
    expect(pickMediaTarget(recs, { type: 'movie', title: 'Project Hail Mary' })).toBe(null)
  })
  it('with no finished row, picks the oldest', () => {
    const recs = [
      { id: 'new', type: 'tv', title: 'Landman', created_at: '2026-08-01' },
      { id: 'old', type: 'tv', title: 'Landman', created_at: '2026-06-03' },
    ]
    expect(pickMediaTarget(recs, { type: 'tv', title: 'Landman' }).id).toBe('old')
  })
})
