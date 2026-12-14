import { useEffect, useMemo, useRef, useState } from 'react'
import { EditionContext } from './lib/EditionContext'
import { editionForHour, formatClock, TYPE_ORDER } from './lib/meta'
import { initialFulfillment } from './lib/fulfillment'
import { useItems, pushTarget, toSeason } from './lib/items'
import { supabase } from './lib/supabase'
import { loadPrefs, typesRestricted } from './lib/settings'
import { backfillMissingImages, enrichCaptured } from './lib/backfill'
import { BottomNav } from './components/Masthead'
import { ItemDetail } from './components/ItemDetail'
import { CaptureSheet } from './components/CaptureSheet'
import { FinishSheet } from './components/FinishSheet'
import { PushModeSheet } from './components/PushModeSheet'
import { RecsPage } from './pages/Recs'
import { LibraryPage } from './pages/Library'
import { LogPage } from './pages/Log'

export default function App() {
  const [page, setPage] = useState('library')
  const [openItem, setOpenItem] = useState(null)
  const [captureOpen, setCaptureOpen] = useState(false)
  const [recsSeed, setRecsSeed] = useState(null) // { kind:'item', item } from "More like this"
  const [density, setDensity] = useState('grid')
  const [now, setNow] = useState(() => new Date())
  const [finishTarget, setFinishTarget] = useState(null) // item awaiting rating+notes
  const [backfillStatus, setBackfillStatus] = useState(null) // { index, total, title }
  const [dupNotice, setDupNotice] = useState(null) // the existing item a re-add bumped

  // Per-login chrome preferences (which media types to show, co-viewing
  // partner). null until the one-shot read lands; the pages wait for it so a
  // books-only reader never flashes the full seven-type UI.
  const [prefs, setPrefs] = useState(null)
  useEffect(() => {
    let alive = true
    loadPrefs().then((p) => { if (alive) setPrefs(p) })
    return () => { alive = false }
  }, [])
  const types = prefs?.types || null
  const partner = prefs ? prefs.partner : null

  const {
    items: allItems, loading, addItem, updateItem, deleteItem, finishItem, reload,
    refreshFulfillment, setShortlist, toggleShortlist,
  } = useItems()

  // A narrowed login only sees rows of its types. Nothing is deleted or
  // re-typed; the other rows are simply out of frame for this person.
  const items = useMemo(() => {
    if (!types || !typesRestricted(types)) return allItems
    const allow = new Set(types)
    return allItems.filter((i) => allow.has(i.type))
  }, [allItems, types])

  // Poll the pipeline column while anything is still in flight. Goes quiet once
  // every leg has landed (or failed), so a settled library costs nothing.
  const anyInFlight = useMemo(() => items.some((i) => {
    const legs = Object.values(i.fulfillment || {}).filter((l) => l && typeof l === 'object')
    return legs.some((l) => ['searching', 'downloading', 'pending'].includes(l.state))
  }), [items])

  useEffect(() => {
    if (!anyInFlight) return undefined
    const id = setInterval(() => { refreshFulfillment() }, 20 * 1000)
    return () => clearInterval(id)
  }, [anyInFlight, refreshFulfillment])

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60 * 1000)
    return () => clearInterval(id)
  }, [])

  // One-shot backfill of image_url for pre-source-provider rows. Runs once per
  // browser (localStorage flag). Skips Claude so manual edits are preserved.
  const backfillRanRef = useRef(false)
  useEffect(() => {
    if (backfillRanRef.current) return
    if (loading || items.length === 0) return
    backfillRanRef.current = true
    ;(async () => {
      // Titles captured outside the app ("cue: Gone Girl") first: every load.
      const captured = await enrichCaptured(items)
      const updated = await backfillMissingImages(items, {
        onProgress: (p) => setBackfillStatus(p),
      })
      setBackfillStatus(null)
      if (captured + updated > 0) await reload()
    })()
  }, [loading, items, reload])

  const edition = editionForHour(now.getHours())
  const resolvedPaper = edition.isPaper

  const activeCount = items.filter((i) => i.status === 'active').length
  const recommenders = useMemo(
    () => Array.from(new Set(items.map((i) => i.recommended_by))),
    [items],
  )

  const groundCfg = resolvedPaper ? {
    '--ink': '#f3ece1',
    '--paper': '#fbf6ec',
    '--paper-soft': '#f6efe2',
    '--text': '#1c1611',
    '--text-soft': '#3d342a',
    '--muted': '#7a6f60',
    '--hairline': 'rgba(28,22,17,0.10)',
    '--hairline-strong': 'rgba(28,22,17,0.25)',
  } : {
    '--ink': '#15120f',
    '--paper': '#1c1916',
    '--paper-soft': '#23201c',
    '--text': '#f0e8d8',
    '--text-soft': '#cdc3b1',
    '--muted': '#8a8275',
    '--hairline': 'rgba(240,232,216,0.08)',
    '--hairline-strong': 'rgba(240,232,216,0.22)',
  }

  // ── mutations ─────────────────────────────────────────────
  // Used by both the Capture FAB sheet and the Recs "Queue" confirm. Stays on
  // the current page (the FAB sheet closes itself; Recs keeps its batch up).
  // A re-add of something already in the library writes nothing new: addItem
  // moves the existing row to the top and flags it, and this says so.
  const onAdd = async (draft) => {
    const item = await addItem(draft)
    if (item?._duplicate) setDupNotice({ item, at: Date.now() })
    return item
  }

  useEffect(() => {
    if (!dupNotice) return
    const id = setTimeout(() => setDupNotice(null), 4000)
    return () => clearTimeout(id)
  }, [dupNotice])

  // Open the Recs tab pre-seeded with this item ("More like this").
  const onMoreLikeThis = (item) => {
    setOpenItem(null)
    setRecsSeed({ kind: 'item', item })
    setPage('recs')
  }

  const onBump = async (item) => {
    const ext = { ...(item.extension || {}) }
    if (item.type === 'book') {
      ext.current_page = Math.min(ext.page_count || 0, (ext.current_page || 0) + 25)
    }
    if (item.type === 'tv') {
      const epsPerSeason = Math.ceil((ext.episodes_total || 1) / (ext.seasons || 1))
      if ((ext.current_episode || 0) + 1 > epsPerSeason && (ext.current_season || 1) < (ext.seasons || 1)) {
        ext.current_season = (ext.current_season || 1) + 1
        ext.current_episode = 1
      } else {
        ext.current_episode = (ext.current_episode || 0) + 1
      }
    }
    await updateItem(item.id, { extension: ext })
  }

  const onRequestFinish = (item) => setFinishTarget(item)

  // Rating, review and insights all stay in Cue — the review is the item's
  // `notes`, the insights ride along in the extension. Nothing is written to Ink.
  const onConfirmFinish = async ({ rating, note, insights }) => {
    if (!finishTarget) return
    const target = finishTarget
    await finishItem(target, { rating, note, insights })
    if (openItem && openItem.id === target.id) {
      setOpenItem((prev) => prev ? {
        ...prev,
        status: 'done',
        rating,
        notes: note,
        extension: insights ? { ...(prev.extension || {}), insights } : prev.extension,
      } : prev)
    }
    setFinishTarget(null)
  }

  const onDelete = async (item) => deleteItem(item.id)

  const onChangeStatus = async (item, status) => {
    const patch = { status }
    if (status === 'active' && !item.started_at) patch.started_at = new Date().toISOString()
    if (status === 'done' && !item.finished_at) patch.finished_at = new Date().toISOString()
    await updateItem(item.id, patch)
    if (status === 'done') setOpenItem(null)
  }

  const onToggleWith = async (item) => {
    if (!partner) return
    const cur = item.with || []
    const next = cur.includes(partner) ? cur.filter((n) => n !== partner) : [...cur, partner]
    await updateItem(item.id, { with: next })
    setOpenItem((prev) => (prev && prev.id === item.id ? { ...prev, with: next } : prev))
  }

  // Generic patch from ItemDetail edits.
  const onPatchItem = async (item, patch) => {
    await updateItem(item.id, patch)
    setOpenItem((prev) => (prev && prev.id === item.id ? { ...prev, ...patch } : prev))
  }

  // Promote a read-only media_entries-derived item into a real library row.
  // We insert a matching recommendations row with status='done' so reload's
  // title-match merges the existing media rating/note onto it.
  const onPromoteToLibrary = async (item) => {
    await addItem({
      title: item.title,
      type: item.type,
      status: 'done',
      recommended_by: item.recommended_by || 'me',
      tags: item.tags || [],
      extension: item.extension || {},
    })
    await reload()
    setOpenItem(null)
  }

  const onFinishFromActive = async (item) => onRequestFinish(item)

  // Cross-system hook: queue an item for download on the home *arr stack.
  // Writes a media_requests row; a poller on the Beelink picks it up and routes
  // by media_type (movie→Radarr, tv→Sonarr, book→Prowler). Books carry no
  // tmdb_id, so the author is packed into `detail` to help the book resolver.
  // user_id is filled by the DB default (auth.uid()); RLS scopes it to this user.
  const submitPush = async (item, mode = 'auto') => {
    const target = pushTarget(item.type)
    if (!target) throw new Error(`No download target for ${item.type}`)
    const ext = item.extension || {}
    const tmdbId = ext.tmdb_id ? Number(ext.tmdb_id) : null
    const year = ext.release_year || ext.first_air_year || ext.published_year || null
    // Which season Sonarr should go and find. Set by the season picker during TV
    // enrichment; null means the whole show, which is what every movie and book
    // is and what TV was before the picker existed.
    const season = item.type === 'tv' ? toSeason(ext.season) : null

    // Don't queue the same title twice. Radarr answers "already in Radarr" on a
    // re-push, so the second row never gets an arr_id and would sit on
    // "Searching" forever as a duplicate. Delete the row from the tray to re-push.
    // Scoped by season: S1 and S2 of one show are two real requests, so only the
    // SAME season counts as a duplicate.
    let dupQuery = supabase
      .from('media_requests')
      .select('id')
      .eq('media_type', target.media_type)
      .eq('title', item.title)
      // A dead row must not block a re-push. 'failed' means the stack tried and
      // lost; 'cancelled' means Nate called it off. Either way he is allowed to
      // ask again, and if these are not excluded the second push silently
      // returns {duplicate:true} and nothing happens.
      .not('status', 'in', '("failed","cancelled")')
    dupQuery = season == null ? dupQuery.is('season', null) : dupQuery.eq('season', season)
    const { data: existing } = await dupQuery.limit(1)
    if (existing && existing.length > 0) return { duplicate: true }

    const { data: inserted, error } = await supabase.from('media_requests').insert({
      media_type: target.media_type,
      tmdb_id: item.type === 'book' || !Number.isFinite(tmdbId) ? null : tmdbId,
      title: item.title,
      year: year ? Number(year) : null,
      season,
      // Movies carry the pick mode (auto | fastest | options | watch) and TV
      // the follow mode (auto | watch) chosen in the PushModeSheet; the bridge
      // reads it off the row and keeps it in the JSON it writes back. Books
      // carry the author for the book resolver instead.
      detail: item.type === 'book' && ext.author
        ? JSON.stringify({ author: ext.author })
        : (item.type === 'movie' || item.type === 'tv') && mode !== 'auto' ? JSON.stringify({ mode }) : null,
      // Lets the Beelink daemons stamp fulfillment back onto the right card.
      // Matching by title from the box is fuzzy — the importer strips
      // punctuation for folder names and release titles differ again.
      rec_id: item._source === 'rec' ? item.id : null,
      source_app: 'cue',
    }).select('id').single()
    // 23505 = the unique index caught a double-tap that raced the check above.
    if (error) {
      if (error.code === '23505') return { duplicate: true }
      throw error
    }

    // Optimistic pipeline stamp so the card shows the legs immediately rather
    // than staying blank until the bridge's first 20s tick. The daemons
    // overwrite each leg from here on; this is the only fulfillment write the
    // app ever makes.
    if (item._source === 'rec') {
      const stamped = { ...initialFulfillment(item.type), request_id: inserted?.id || null }
      try {
        await updateItem(item.id, { fulfillment: stamped })
      } catch (e) {
        console.warn('fulfillment stamp failed (push still queued)', e)
      }
    }
    return { duplicate: false, id: inserted?.id || null }
  }

  // The button every push goes through. Movies get the follow-up sheet
  // (auto / fastest / show me options / wait for a good copy) and TV a
  // two-option one (auto / follow the season) before anything is written;
  // books go straight in as before. Resolves to the insert's result, or
  // { cancelled: true } when the sheet is dismissed without a choice, so the
  // caller can drop its "Sending…" state instead of showing a tick.
  const [pendingPush, setPendingPush] = useState(null)   // { item, resolve }
  const pushToRadarr = (item) => {
    if (item.type !== 'movie' && item.type !== 'tv') return submitPush(item, 'auto')
    return new Promise((resolve) => setPendingPush({ item, resolve }))
  }
  const closePushSheet = () => {
    setPendingPush((p) => {
      if (p && !p.settled) p.resolve({ cancelled: true })
      return null
    })
  }
  // Called by the sheet with the mode. Marks the promise settled first so a
  // later close does not report a cancel on a push that already went through.
  const submitPendingPush = async (mode) => {
    const p = pendingPush
    if (!p) return { cancelled: true }
    try {
      const res = await submitPush(p.item, mode)
      p.settled = true
      p.resolve(res)
      return res
    } catch (e) {
      p.settled = true
      p.resolve({ cancelled: true, error: e })
      throw e
    }
  }

  const signOut = () => supabase.auth.signOut()

  return (
    <EditionContext.Provider value={{
      edition: edition.edition,
      label: edition.label,
      timeLabel: formatClock(now),
      isPaper: resolvedPaper,
      partner,
      types: types || TYPE_ORDER,
    }}>
      <div style={{
        ...groundCfg,
        '--signal': '#ec5a2a',
        // Four faces, four jobs -- see DESIGN.md. Newsreader bold is the
        // headline (Letterboxd's Tiempos), Newsreader regular is read at size,
        // Schibsted Grotesk is every label and control (Letterboxd's Graphik),
        // Instrument Serif italic is the personal voice and nothing else.
        '--display': '"Newsreader", Georgia, serif',
        '--read': '"Newsreader", Georgia, serif',
        '--body': '"Schibsted Grotesk", system-ui, sans-serif',
        '--ui': '"Schibsted Grotesk", system-ui, sans-serif',
        '--note': '"Instrument Serif", Georgia, serif',
        minHeight: '100svh', position: 'relative',
        background: 'var(--ink)', color: 'var(--text)',
        fontFamily: 'var(--body)',
        transition: 'background 600ms ease, color 600ms ease',
      }}>
        <div style={{ position: 'relative', zIndex: 2, paddingBottom: 120 }}>
          {prefs && page === 'recs' && (
            <RecsPage
              items={items}
              partner={partner}
              seed={recsSeed}
              onClearSeed={() => setRecsSeed(null)}
              onAdd={onAdd}
              onOpenItem={setOpenItem}
              onPushToRadarr={pushToRadarr}
            />
          )}
          {prefs && page === 'library' && (
            <LibraryPage
              items={items}
              onOpenItem={setOpenItem}
              density={density}
              onSetDensity={setDensity}
              onDelete={onDelete}
              onRequestFinish={onRequestFinish}
              onToggleShortlist={toggleShortlist}
            />
          )}
          {prefs && page === 'log' && (
            <LogPage
              items={items}
              onBump={onBump}
              onFinish={onFinishFromActive}
              onOpenItem={setOpenItem}
              onReorderShortlist={setShortlist}
              onDropFromShortlist={toggleShortlist}
            />
          )}
        </div>

        {(!prefs || (loading && items.length === 0)) && (
          <div style={{
            position: 'fixed', inset: 0, zIndex: 5,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--muted)', pointerEvents: 'none',
            fontFamily: 'var(--ui)', fontSize: 10, letterSpacing: '0.16em',
            textTransform: 'uppercase',
          }}>
            loading library…
          </div>
        )}

        {backfillStatus && (
          <div style={{
            position: 'fixed', left: '50%', transform: 'translateX(-50%)',
            top: 'calc(12px + env(safe-area-inset-top, 0px))', zIndex: 40,
            padding: '6px 12px', borderRadius: 999,
            background: 'var(--paper)', border: '1px solid var(--hairline-strong)',
            color: 'var(--text-soft)', fontFamily: 'var(--ui)', fontSize: 9,
            letterSpacing: '0.14em', textTransform: 'uppercase',
            boxShadow: '0 8px 20px -8px rgba(0,0,0,0.4)',
            maxWidth: 'calc(100vw - 32px)',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            enriching {backfillStatus.index}/{backfillStatus.total} · {backfillStatus.title}
          </div>
        )}

        <BottomNav page={page} onChange={setPage} activeCount={activeCount} />

        {/* Portal host for overlays raised from inside a page. The page wrapper
            above sets z-index 2, which makes it a stacking context — a fixed
            sheet rendered inside a page is stuck under BottomNav (z 40) and the
            Capture FAB (z 35) no matter how high its own z-index goes. This div
            is unpositioned, so its fixed children land in the root stacking
            context, and it sits inside the themed div so the edition's CSS vars
            still inherit (document.body only carries the dark fallbacks). */}
        <div id="cue-overlay-root" />

        {!captureOpen && !openItem && !finishTarget && (
          <button onClick={() => setCaptureOpen(true)} style={{
            position: 'fixed', bottom: 'calc(92px + env(safe-area-inset-bottom, 0px))', right: 16, zIndex: 35,
            appearance: 'none', cursor: 'pointer',
            padding: '11px 16px',
            background: 'var(--signal)', color: 'var(--ink)',
            border: 0, borderRadius: 999,
            fontFamily: 'var(--ui)', fontSize: 14, fontWeight: 600,
            boxShadow: '0 10px 20px -10px rgba(0,0,0,0.5)',
            display: 'inline-flex', alignItems: 'center', gap: 6,
          }}>+ Capture</button>
        )}

        {openItem && (
          <ItemDetail
            // openItem is a snapshot taken at tap time. Prefer the live row so
            // mutations made from inside the sheet (shortlist rank, and anything
            // added later) show immediately instead of needing a manual patch.
            item={items.find((i) => i.id === openItem.id) || openItem}
            onClose={() => setOpenItem(null)}
            onChangeStatus={onChangeStatus}
            onToggleWith={onToggleWith}
            onPatch={onPatchItem}
            onRequestFinish={onRequestFinish}
            onPromoteToLibrary={onPromoteToLibrary}
            onToggleShortlist={toggleShortlist}
            onDelete={onDelete}
            onPushToRadarr={pushToRadarr}
            onMoreLikeThis={onMoreLikeThis}
            partner={partner}
            recommenders={recommenders}
          />
        )}

        <PushModeSheet
          pending={pendingPush}
          onSubmit={submitPendingPush}
          onClose={closePushSheet}
        />

        <CaptureSheet
          open={captureOpen}
          onClose={() => setCaptureOpen(false)}
          onAdd={onAdd}
          onPushToRadarr={pushToRadarr}
          recommenders={recommenders}
          partner={partner}
        />

        <FinishSheet
          open={!!finishTarget}
          item={finishTarget}
          onClose={() => setFinishTarget(null)}
          onConfirm={onConfirmFinish}
        />

        {dupNotice && (
          <div
            role="status"
            onClick={() => { setOpenItem(dupNotice.item); setDupNotice(null) }}
            style={{
              position: 'fixed', left: '50%', transform: 'translateX(-50%)',
              top: 'calc(14px + env(safe-area-inset-top, 0px))', zIndex: 120,
              width: 'min(420px, calc(100% - 32px))', boxSizing: 'border-box',
              display: 'flex', flexDirection: 'column', gap: 3,
              padding: '11px 14px', borderRadius: 4, cursor: 'pointer',
              background: 'var(--paper)', color: 'var(--text)',
              borderLeft: '3px solid var(--signal)', boxShadow: '0 6px 24px rgba(0,0,0,0.35)',
            }}
          >
            <span style={{
              fontFamily: 'var(--ui)', fontSize: 11, letterSpacing: '0.08em', fontWeight: 600,
              textTransform: 'uppercase', color: 'var(--signal)',
            }}>Already added</span>
            <span style={{
              fontFamily: 'var(--display)', fontWeight: 700, fontSize: 16, lineHeight: 1.2,
              overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
            }}>{dupNotice.item.title}</span>
            <span style={{ fontFamily: 'var(--ui)', fontSize: 12.5, color: 'var(--text-soft)' }}>
              {dupNotice.item.status === 'done' ? 'You finished this. ' : dupNotice.item.status === 'active' ? 'You are in the middle of this. ' : ''}Moved to the top of your library.
            </span>
          </div>
        )}

        <button onClick={signOut} title="Sign out" style={{
          position: 'fixed', top: 'calc(10px + env(safe-area-inset-top, 0px))', right: 10, zIndex: 30,
          appearance: 'none', background: 'transparent', border: 0, cursor: 'pointer',
          color: 'var(--muted)', padding: 6, opacity: 0.6,
        }}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.2">
            <path d="M5.5 12H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h2.5" />
            <path d="M9 4l3 3-3 3M5.5 7h6" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </EditionContext.Provider>
  )
}
