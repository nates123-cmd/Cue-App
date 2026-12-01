import { useMemo } from 'react'
import { Mono, ProgressCard } from '../components/primitives'
import { DragList } from '../components/DragList'
import { shortlistOf } from '../lib/items'
import { LibraryRow } from './Library'

// Reorder a filtered view without disturbing the rows the filter is hiding.
//
// DragList only ever sees the visible rows, so handing its result straight to
// setShortlist would drop every hidden item off the list (rank -> NULL). Instead
// the visible items are written back into the slots they already occupied in the
// full order, leaving hidden items exactly where they were.
export function mergeFilteredOrder(fullIds, visibleIds) {
  const visible = new Set(visibleIds)
  const slots = []
  fullIds.forEach((id, idx) => { if (visible.has(id)) slots.push(idx) })
  const next = fullIds.slice()
  slots.forEach((slot, k) => { next[slot] = visibleIds[k] })
  return next
}

// The "Now" view of the Log: what is in progress, then the Up Next shortlist.
// It has no masthead and no filter of its own; the Log page owns both and hands
// the type filter down, so one filter means the same thing in every view.
export const NowView = ({ items, typeFilter = 'all', onBump, onFinish, onOpenItem, onReorderShortlist, onDropFromShortlist }) => {
  const filtering = typeFilter !== 'all'
  const allActive = items.filter((i) => i.status === 'active')
  const active = filtering ? allActive.filter((i) => i.type === typeFilter) : allActive
  // The shortlist, not a blind slice of the queue. The 100+ item backlog stays
  // in Library; this is the small ordered surface you actually look at.
  const upNext = useMemo(() => shortlistOf(items), [items])
  const shown = filtering ? upNext.filter((i) => i.type === typeFilter) : upNext

  const reorder = (visibleIds) => {
    if (!onReorderShortlist) return
    const fullIds = upNext.map((i) => i.id)
    onReorderShortlist(filtering ? mergeFilteredOrder(fullIds, visibleIds) : visibleIds)
  }

  return (
      <div style={{ padding: '16px 20px 120px', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {active.length === 0 ? (
          <div style={{
            padding: '40px 24px', textAlign: 'center', border: '1px dashed var(--hairline-strong)',
            borderRadius: 4, color: 'var(--muted)',
          }}>
            <Mono size={10} dim>{filtering && allActive.length > 0 ? 'Nothing of this kind right now' : 'Nothing currently'}</Mono>
            <div style={{
              fontFamily: 'var(--display)', fontWeight: 700, fontSize: 22,
              marginTop: 10, color: 'var(--text-soft)',
            }}>Start something from the queue?</div>
          </div>
        ) : (
          active.map((i) => (
            <ProgressCard key={i.id} item={i} onBump={onBump} onFinish={onFinish} />
          ))
        )}

        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Mono size={9.5} dim>Up next</Mono>
            {shown.length > 1 && <Mono size={8.5} dim>drag to reorder</Mono>}
            <span style={{ flex: 1, height: 1, background: 'var(--hairline)' }} />
            {upNext.length > 0 && (
              <Mono size={9} dim>{filtering ? `${shown.length} of ${upNext.length}` : upNext.length}</Mono>
            )}
          </div>

          {upNext.length === 0 ? (
            <div style={{
              padding: '22px 18px', border: '1px dashed var(--hairline-strong)',
              borderRadius: 4, color: 'var(--muted)',
            }}>
              <Mono size={9.5} dim>Nothing shortlisted</Mono>
              <div style={{
                fontFamily: 'var(--body)', fontStyle: 'italic', fontSize: 14,
                marginTop: 8, color: 'var(--text-soft)', lineHeight: 1.5,
              }}>
                Open anything in the Library and tap <em>Up next</em>. The rest of
                the queue keeps waiting where it is.
              </div>
            </div>
          ) : shown.length === 0 ? (
            <div style={{ padding: '14px 0', color: 'var(--muted)' }}>
              <Mono size={9.5} dim>Nothing of this kind is up next</Mono>
            </div>
          ) : (
            <DragList
              items={shown}
              onReorder={reorder}
              onRemove={(i) => onDropFromShortlist && onDropFromShortlist(i)}
              renderRow={(i) => <LibraryRow item={i} onClick={() => onOpenItem && onOpenItem(i)} />}
            />
          )}
        </div>
      </div>
  )
}
