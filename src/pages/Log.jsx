import { useEffect, useMemo, useState } from 'react'
import { Masthead, StatRow } from '../components/Masthead'
import { TypeIcon } from '../components/TypeIcon'
import {
  Card, Cover, Mono, PosterStack, RatingDots, SectionHead, SharedMark,
  btnGhost, btnTextChip, posterFrame,
} from '../components/primitives'
import { metaFor, TYPE_ORDER } from '../lib/meta'
import { useEdition } from '../lib/EditionContext'
import {
  LOG_TYPES, byType, groupRecent, lastSevenDays, monthName, monthShort, shortDate, splitFinished, yearReview, yearsOf,
} from '../lib/log'
import { NowView } from './Active'

const VIEWS = [
  { id: 'now', label: 'Now' },
  { id: 'recent', label: 'Recent' },
  { id: 'year', label: 'Year in review' },
]

// How many dated rows Recent shows before "Show more". The question it answers
// is "what lately", so the first screen is the last couple of months.
const RECENT_PAGE = 30

const creatorOf = (item) => {
  const e = item.extension || {}
  return e.author || e.director || e.network_or_service || e.channel || e.host || e.artist || ''
}

// One finished thing: poster, what it was, when, and what you made of it.
// The review line is the only italic on the row, because it is your voice.
const LogRow = ({ item, onClick, partner }) => (
  <div onClick={onClick} style={{
    display: 'grid', gridTemplateColumns: '44px 1fr auto', gap: 14, alignItems: 'center',
    padding: '11px 0', borderBottom: '1px solid var(--hairline)', cursor: 'pointer',
  }}>
    <div style={{ ...posterFrame, aspectRatio: '2 / 3' }}>
      <Cover item={item} />
    </div>
    <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--muted)', minWidth: 0 }}>
        <TypeIcon type={item.type} size={11} weight={1.4} />
        <Mono size={9} dim style={{ overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' }}>
          {[metaFor(item.type).label, creatorOf(item)].filter(Boolean).join(' · ')}
        </Mono>
      </div>
      <div style={{
        fontFamily: 'var(--display)', fontWeight: 700, fontSize: 17, lineHeight: 1.15, color: 'var(--text)',
        overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
      }}>{item.title}</div>
      {item.notes && (
        <div style={{
          fontFamily: 'var(--note)', fontStyle: 'italic', fontSize: 15, lineHeight: 1.25,
          color: 'var(--text-soft)',
          overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
        }}>{item.notes}</div>
      )}
    </div>
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      {item._day && <Mono size={9} dim style={{ whiteSpace: 'nowrap' }}>{shortDate(item._day)}</Mono>}
      {item.rating ? <RatingDots rating={item.rating} /> : null}
      {partner && <SharedMark item={item} partner={partner} size={8.5} />}
    </div>
  </div>
)

const Empty = ({ label, line }) => (
  <div style={{
    padding: '40px 24px', textAlign: 'center', border: '1px dashed var(--hairline-strong)',
    borderRadius: 4, color: 'var(--muted)',
  }}>
    <Mono size={10} dim>{label}</Mono>
    <div style={{
      fontFamily: 'var(--display)', fontWeight: 700, fontSize: 22,
      marginTop: 10, color: 'var(--text-soft)', textWrap: 'balance',
    }}>{line}</div>
  </div>
)

const posterGrid = {
  display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px 9px',
}

// ── Recent ───────────────────────────────────────────────────
const RecentView = ({ dated, undated, onOpenItem, partner, showUndated, onShowUndated, filteredOut }) => {
  const [limit, setLimit] = useState(RECENT_PAGE)
  // Group everything, then cut the rows: a month's count is the month's, even
  // when the page break lands in the middle of it.
  const groups = useMemo(() => {
    let left = limit
    return groupRecent(dated).map((g) => {
      const rows = g.items.slice(0, Math.max(0, left))
      left -= rows.length
      return { ...g, rows }
    }).filter((g) => g.rows.length > 0)
  }, [dated, limit])
  if (dated.length === 0 && undated.length === 0) {
    return (
      <div style={{ padding: '16px 20px 120px' }}>
        {filteredOut
          ? <Empty label="Nothing of this kind" line="Nothing finished under this filter." />
          : <Empty label="Nothing finished yet" line="Finish something and it lands here." />}
      </div>
    )
  }
  return (
    <div style={{ padding: '18px 20px 120px', display: 'flex', flexDirection: 'column', gap: 22 }}>
      {groups.map((g) => (
        <section key={g.key}>
          <SectionHead title={g.label} right={g.items.length} />
          {g.rows.map((i) => (
            <LogRow key={i.id} item={i} partner={partner} onClick={() => onOpenItem && onOpenItem(i)} />
          ))}
        </section>
      ))}
      {dated.length > limit && (
        <button onClick={() => setLimit((n) => n + RECENT_PAGE)} style={{ ...btnGhost, alignSelf: 'flex-start' }}>
          Show {Math.min(RECENT_PAGE, dated.length - limit)} more
        </button>
      )}
      {undated.length > 0 && (
        <section>
          <SectionHead
            title="Date unknown"
            right={showUndated ? `Hide ${undated.length}` : `Show ${undated.length}`}
            onRight={() => onShowUndated(!showUndated)}
          />
          <div style={{
            fontFamily: 'var(--ui)', fontSize: 13, lineHeight: 1.45, color: 'var(--muted)', padding: '9px 0 4px',
          }}>
            Finished, but logged in one batch, so the day on them is the day they were typed in.
          </div>
          {showUndated && undated.map((i) => (
            <LogRow key={i.id} item={i} partner={partner} onClick={() => onOpenItem && onOpenItem(i)} />
          ))}
        </section>
      )}
    </div>
  )
}

// ── Year in review ───────────────────────────────────────────
const MonthBars = ({ months, peak, selected, onSelect, lastMonth }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(0, 1fr))', gap: 5, paddingTop: 12 }}>
    {months.map((n, m) => {
      const on = selected === m
      const future = m > lastMonth
      return (
        <button
          key={m}
          onClick={() => n > 0 && onSelect(on ? null : m)}
          disabled={n === 0}
          aria-label={`${monthName(m)}: ${n} finished`}
          aria-pressed={on}
          style={{
            appearance: 'none', background: 'transparent', border: 0, padding: 0,
            cursor: n > 0 ? 'pointer' : 'default',
            display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 5,
            opacity: future ? 0.35 : 1,
          }}
        >
          <span style={{
            height: 84, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'stretch', gap: 4,
          }}>
            <span style={{
              fontFamily: 'var(--ui)', fontSize: 10.5, fontWeight: 600, textAlign: 'center', lineHeight: 1,
              color: on ? 'var(--signal)' : n > 0 ? 'var(--text-soft)' : 'transparent',
            }}>{n}</span>
            <span style={{
              height: n > 0 ? Math.max(3, Math.round((n / peak) * 64)) : 1,
              background: on ? 'var(--signal)' : n > 0 ? 'var(--muted)' : 'var(--hairline-strong)',
              borderRadius: '2px 2px 0 0',
            }} />
          </span>
          <span style={{
            fontFamily: 'var(--ui)', fontSize: 9.5, fontWeight: 500, letterSpacing: '0.04em',
            textTransform: 'uppercase', textAlign: 'center',
            color: on ? 'var(--text)' : 'var(--muted)',
          }}>{monthShort(m).slice(0, 1)}</span>
        </button>
      )
    })}
  </div>
)

const YearView = ({ dated, undatedCount, typeFilter, onSetType, statTypes, partner, onOpenItem, onSeeUndated, year, onSetYear }) => {
  const now = new Date()
  // The current year is always on offer once there is any history, so the
  // masthead's year counter opens the year it names, even when that is zero.
  const years = useMemo(() => {
    const ys = yearsOf(dated)
    return ys.length && !ys.includes(now.getFullYear()) ? [now.getFullYear(), ...ys] : ys
  }, [dated]) // eslint-disable-line react-hooks/exhaustive-deps
  const setYear = onSetYear
  const [month, setMonth] = useState(null)
  const [allLoved, setAllLoved] = useState(false)
  // Unpicked: the newest year that has something in it.
  const y = year != null && years.includes(year) ? year : (yearsOf(dated)[0] ?? now.getFullYear())
  const r = useMemo(() => yearReview(dated, y, { type: typeFilter, partner }), [dated, y, typeFilter, partner])

  // A picked month only means something for the year and type it was picked in.
  useEffect(() => { setMonth(null) }, [y, typeFilter])

  if (years.length === 0) {
    return (
      <div style={{ padding: '16px 20px 120px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <Empty label="No year yet" line="Nothing finished with a date on it." />
        {undatedCount > 0 && <UndatedNote n={undatedCount} onSee={onSeeUndated} />}
      </div>
    )
  }

  // 'TV' is an acronym; every other plural reads lowercase mid-sentence.
  const plural = metaFor(typeFilter).plural
  const noun = typeFilter === 'all' ? 'finished' : `${typeFilter === 'tv' ? plural : plural.toLowerCase()} finished`
  const facts = [
    r.peakMonth != null && `Busiest month ${monthName(r.peakMonth)}, ${r.peak}`,
    r.rated > 0 && `${r.rated} rated`,
    r.loved.length > 0 && `${r.loved.length} at four or five`,
    partner && r.together > 0 && `${r.together} with ${partner}`,
  ].filter(Boolean)
  const monthItems = month == null ? [] : r.items.filter((i) => i._day.getMonth() === month)
  // Favorites already put these posters on screen; the grid below them is
  // everything else, so nothing shows twice. Only the favorites actually
  // visible are left out, so a collapsed list never hides a title.
  const shownLoved = allLoved ? r.loved : r.loved.slice(0, 9)
  const shownLovedIds = new Set(shownLoved.map((i) => i.id))
  const rest = r.items.filter((i) => !shownLovedIds.has(i.id))
  const lastMonth = y === now.getFullYear() ? now.getMonth() : 11

  return (
    <div style={{ padding: '18px 20px 120px', display: 'flex', flexDirection: 'column', gap: 24 }}>
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {years.length > 1 && (
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none' }}>
            {years.map((yr) => (
              <button key={yr} onClick={() => setYear(yr)} style={{ ...btnTextChip(yr === y), flexShrink: 0 }}>{yr}</button>
            ))}
          </div>
        )}
        <h2 style={{
          margin: 0, fontFamily: 'var(--display)', fontWeight: 700, fontSize: 26, lineHeight: 1.08,
          letterSpacing: '-0.015em', color: 'var(--text)', textWrap: 'balance',
        }}>{r.total} {noun} in {y}</h2>
        {statTypes.length > 1 && (
          <StatRow stats={[
            { label: 'All', value: r.yearTotal, onClick: () => onSetType('all') },
            ...statTypes.map((t) => ({
              label: metaFor(t).plural, value: r.counts[t] || 0, onClick: () => onSetType(t),
            })),
          ]} />
        )}
        {facts.length > 0 && (
          <div style={{ fontFamily: 'var(--ui)', fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-soft)' }}>
            {facts.join(' · ')}
          </div>
        )}
      </section>

      {r.total === 0 ? (
        <Empty label={`${y}`} line={`No ${noun} this year.`} />
      ) : (
        <>
          <section>
            <SectionHead
              title="By month"
              right={month == null ? 'Tap a month' : 'Clear'}
              onRight={month == null ? undefined : () => setMonth(null)}
            />
            <MonthBars months={r.months} peak={r.peak} selected={month} onSelect={setMonth} lastMonth={lastMonth} />
          </section>

          {month != null ? (
            <section>
              <SectionHead title={monthName(month)} right={monthItems.length} />
              <div style={{ ...posterGrid, paddingTop: 12 }}>
                {monthItems.map((i) => <Card key={i.id} item={i} onClick={() => onOpenItem && onOpenItem(i)} />)}
              </div>
            </section>
          ) : (
            <>
              {r.loved.length > 0 && (
                <section>
                  <SectionHead
                    title="Favorites"
                    right={r.loved.length > 9 ? (allLoved ? 'Show fewer' : `Show all ${r.loved.length}`) : r.loved.length}
                    onRight={r.loved.length > 9 ? () => setAllLoved((v) => !v) : undefined}
                  />
                  <div style={{ ...posterGrid, paddingTop: 12 }}>
                    {shownLoved.map((i) => <Card key={i.id} item={i} onClick={() => onOpenItem && onOpenItem(i)} />)}
                  </div>
                </section>
              )}

              {r.pickers.length > 0 && (
                <section>
                  <SectionHead title="Whose picks you finished" />
                  {r.pickers.slice(0, 4).map((p) => (
                    <div key={p.who} style={{
                      display: 'flex', alignItems: 'center', gap: 16,
                      padding: '12px 0', borderBottom: '1px solid var(--hairline)',
                    }}>
                      <PosterStack
                        items={p.list.slice().sort((a, b) => (b.image_url ? 1 : 0) - (a.image_url ? 1 : 0))}
                        width={42} max={4}
                      />
                      <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <div style={{
                          fontFamily: 'var(--display)', fontWeight: 700, fontSize: 17, lineHeight: 1.15, color: 'var(--text)',
                          overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
                        }}>{p.who}</div>
                        <Mono size={9} dim>{p.list.length} finished</Mono>
                      </div>
                    </div>
                  ))}
                </section>
              )}

              {rest.length > 0 && (
                <section>
                  <SectionHead title={shownLoved.length ? `Everything else, ${y}` : `Everything, ${y}`} right={rest.length} />
                  <div style={{ ...posterGrid, paddingTop: 12 }}>
                    {rest.map((i) => <Card key={i.id} item={i} onClick={() => onOpenItem && onOpenItem(i)} />)}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}

      {undatedCount > 0 && <UndatedNote n={undatedCount} onSee={onSeeUndated} />}
    </div>
  )
}

const UndatedNote = ({ n, onSee }) => (
  <div style={{
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14,
    padding: '12px 14px', background: 'var(--paper)', borderRadius: 3,
  }}>
    <div style={{ fontFamily: 'var(--ui)', fontSize: 13, lineHeight: 1.45, color: 'var(--text-soft)' }}>
      {n} more finished with no real date. Not counted above.
    </div>
    <button onClick={onSee} style={{ ...btnGhost, flexShrink: 0, padding: '7px 11px' }}>See them</button>
  </div>
)

// ── Page ─────────────────────────────────────────────────────
export const LogPage = ({ items, onBump, onFinish, onOpenItem, onReorderShortlist, onDropFromShortlist }) => {
  const ed = useEdition()
  const partner = ed.partner || null
  const types = ed.types && ed.types.length ? ed.types : TYPE_ORDER
  const [view, setView] = useState('now')
  const [typeFilter, setTypeFilter] = useState('all')
  const [showUndated, setShowUndated] = useState(false)
  const [year, setYear] = useState(null)

  const { dated, undated } = useMemo(() => splitFinished(items), [items])

  // Movies, TV and Books lead, in that order. Any other type this login has
  // actually used in the Log follows, so nothing in it is unreachable.
  const chipTypes = useMemo(() => {
    const used = new Set(items.filter((i) => i.status !== 'queued' || i.queue_rank != null).map((i) => i.type))
    const lead = LOG_TYPES.filter((t) => types.includes(t))
    const rest = types.filter((t) => !LOG_TYPES.includes(t) && used.has(t))
    return [...lead, ...rest]
  }, [items, types])
  const statTypes = LOG_TYPES.filter((t) => types.includes(t))

  useEffect(() => {
    if (typeFilter !== 'all' && !chipTypes.includes(typeFilter)) setTypeFilter('all')
  }, [chipTypes, typeFilter])

  const fDated = useMemo(() => byType(dated, typeFilter), [dated, typeFilter])
  const fUndated = useMemo(() => byType(undated, typeFilter), [undated, typeFilter])

  const now = new Date()
  const week = lastSevenDays(fDated, now).length
  const thisMonth = fDated.filter((i) => i._day.getFullYear() === now.getFullYear() && i._day.getMonth() === now.getMonth()).length
  const thisYear = fDated.filter((i) => i._day.getFullYear() === now.getFullYear()).length
  const nowCount = byType(items.filter((i) => i.status === 'active'), typeFilter).length

  const seeUndated = () => { setShowUndated(true); setView('recent') }

  return (
    <div>
      <Masthead
        title="Log"
        stats={[
          { label: 'Now', value: nowCount, onClick: () => setView('now') },
          { label: 'Last 7 days', value: week, onClick: () => setView('recent') },
          { label: monthName(now.getMonth()), value: thisMonth, onClick: () => setView('recent') },
          { label: `${now.getFullYear()}`, value: thisYear, onClick: () => { setYear(now.getFullYear()); setView('year') } },
        ]}
      />

      <div style={{
        display: 'flex', gap: 18, overflowX: 'auto', scrollbarWidth: 'none',
        padding: '0 20px', borderBottom: '1px solid var(--hairline)',
      }}>
        {VIEWS.map((v) => {
          const on = view === v.id
          return (
            <button key={v.id} onClick={() => setView(v.id)} style={{
              appearance: 'none', background: 'transparent', border: 0, cursor: 'pointer',
              padding: '10px 0 11px', flex: 'none',
              fontFamily: 'var(--ui)', fontSize: 14, fontWeight: 500,
              color: on ? 'var(--text)' : 'var(--muted)',
              boxShadow: on ? 'inset 0 -2px var(--signal)' : 'none',
            }}>{v.label}</button>
          )
        })}
      </div>

      {chipTypes.length > 1 && (
        <div style={{
          display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', padding: '14px 20px 0',
        }}>
          <button onClick={() => setTypeFilter('all')} style={{ ...btnTextChip(typeFilter === 'all'), flexShrink: 0 }}>All</button>
          {chipTypes.map((t) => (
            <button key={t} onClick={() => setTypeFilter(t)} style={{ ...btnTextChip(typeFilter === t), flexShrink: 0 }}>
              {metaFor(t).plural}
            </button>
          ))}
        </div>
      )}

      {view === 'now' && (
        <NowView
          items={items}
          typeFilter={typeFilter}
          onBump={onBump}
          onFinish={onFinish}
          onOpenItem={onOpenItem}
          onReorderShortlist={onReorderShortlist}
          onDropFromShortlist={onDropFromShortlist}
        />
      )}
      {view === 'recent' && (
        <RecentView
          dated={fDated}
          undated={fUndated}
          partner={partner}
          onOpenItem={onOpenItem}
          showUndated={showUndated}
          filteredOut={typeFilter !== 'all' && dated.length + undated.length > 0}
          onShowUndated={setShowUndated}
        />
      )}
      {view === 'year' && (
        <YearView
          dated={dated}
          undatedCount={fUndated.length}
          typeFilter={typeFilter}
          onSetType={setTypeFilter}
          statTypes={statTypes}
          partner={partner}
          onOpenItem={onOpenItem}
          onSeeUndated={seeUndated}
          year={year}
          onSetYear={setYear}
        />
      )}
    </div>
  )
}
