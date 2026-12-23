import { describe, it, expect } from 'vitest'
import { pickJwMatch } from '../src/lib/justwatch'
import { settleScores } from '../src/lib/enrichment'

const R = (title, year, rt) => ({ title, year, scoring: { rt, rt_certified: false } })

describe('pickJwMatch', () => {
  it('skips a more popular wrong title for the exact one', () => {
    const m = pickJwMatch([R('Heat', 2024, 40), R('Heat', 1995, 88)], 'Heat', 1995)
    expect(m.year).toBe(1995)
    expect(m._exact).toBe(true)
  })
  it('ignores leading articles and punctuation', () => {
    expect(pickJwMatch([R('Mosquito Bowl', 2026, 81)], 'The Mosquito Bowl', 2026)._exact).toBe(true)
  })
  it('flags a loose top hit so its score is not trusted', () => {
    const m = pickJwMatch([R('Something Else', 2026, 50)], 'The Mosquito Bowl', 2026)
    expect(m._exact).toBe(false)
  })
  it('returns null on no results', () => {
    expect(pickJwMatch([], 'x')).toBeNull()
  })
})

describe('settleScores', () => {
  const card = (ext) => ({ extension: ext })
  it('keeps a JustWatch score as-is', () => {
    const e = settleScores(card({ rt_critics: 91, rt_source: 'justwatch', rt_audience: 70 })).extension
    expect(e.rt_critics).toBe(91)
    expect(e.rt_estimated).toBeUndefined()
    expect(e.rt_audience).toBeUndefined()
  })
  it('marks a model-recalled score as estimated', () => {
    const e = settleScores(card({ rt_critics: 87 })).extension
    expect(e.rt_estimated).toBe(true)
  })
  it('drops the 0 placeholders', () => {
    const e = settleScores(card({ rt_critics: 0, ebert_stars: 0 })).extension
    expect(e.rt_critics).toBeUndefined()
    expect(e.ebert_stars).toBeUndefined()
  })
  it('rounds Ebert stars to halves and caps at 4', () => {
    expect(settleScores(card({ ebert_stars: 3.4 })).extension.ebert_stars).toBe(3.5)
    expect(settleScores(card({ ebert_stars: 5 })).extension.ebert_stars).toBeUndefined()
  })
})
