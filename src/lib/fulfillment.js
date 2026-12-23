// Sticky fulfillment status — "where did this title actually end up?"
//
// The DownloadTray answers "what's happening right now" off `media_requests`,
// and it deliberately forgets: finished rows drop out after a day and a
// swipe-delete removes them. That's the wrong lifetime for the question Nate
// actually asks a card weeks later — is the ebook on my Kindle, did the
// audiobook land in Audiobookshelf, can Place sync my position on it?
//
// So the durable answer lives on the card: `recommendations.fulfillment`, a
// jsonb the Beelink daemons stamp as each leg completes. This module turns that
// blob into badges. Rendering never joins media_requests — the bridge writes
// live pct into the same blob, so one read covers in-flight and forever.
//
// Legs:
//   ebook     — grabbed (torrent or Libgen), imported to EBOOK_DIR, then delivered:
//               emailed to the Kindle (book_delivery=kindle, the default) or
//               confirmed visible in the requester's own Audiobookshelf library
//               (book_delivery=abs). An ABS delivery carries `url`, the public
//               listen.nsteph.com item link, which the detail panel renders.
//   audiobook — grabbed, hardlinked into AUDIOBOOK_DIR, auto-imported by ABS;
//               reaches `delivered` (with `url`) only for book_delivery=abs
//   place     — epub indexed by epubpos + published to `reading_books`, so the
//               Place PWA can push a reading position to the X4 / audiobook
//   sync      — opt-in, per book: whisper transcript of the audiobook + map,
//               so the Kindle (KOReader) and Audiobookshelf follow each other
//               to the sentence. Nate asks for it with the Sync button once
//               both the ebook and audiobook are on the box; that stamps
//               `recommendations.sync_requested_at`, and reading-sync's poller
//               owns the leg from there: queued -> transcribing (pct, eta_min)
//               -> ready | failed. Without it, sync still runs but the audio
//               side is a chapter-level estimate.
//   download  — movie/tv equivalent (single leg, Radarr/Sonarr)
//   progress  — what the devices say Nate actually did with it. Stamped by the
//               cue-finish daemon off KOReader (kosync percentage + "Mark as
//               finished") and Jellyfin (played state): `started` while it is
//               being read / watched, `done` once finished. `source` is
//               'kindle' or 'jellyfin'; `pct` rides along for books.

// Tone drives colour. 'go' is in-flight, 'done' landed, 'fail' needs Nate.
const TONES = { wait: 'wait', go: 'go', done: 'done', fail: 'fail' }

const LEG_ORDER = ['ebook', 'audiobook', 'place', 'sync', 'download', 'progress']

const LEG_LABEL = {
  ebook: 'Ebook',
  audiobook: 'Audiobook',
  place: 'Place',
  sync: 'Sync',
  download: 'Download',
  progress: 'Progress',
}

// Short form for the 2-up Library grid, where a card is ~160px wide.
const LEG_SHORT = {
  ebook: 'Ebook',
  audiobook: 'Audio',
  place: 'Place',
  sync: 'Sync',
  download: 'DL',
  progress: 'Read',
}

const SOURCE_NAME = { kindle: 'Kindle', jellyfin: 'Jellyfin', audiobookshelf: 'Audiobookshelf', manual: null }
// done / started verbs per device: a book is read, an audiobook listened to, a film watched.
const SOURCE_VERBS = {
  kindle: ['Read', 'Reading'],
  audiobookshelf: ['Listened', 'Listening'],
  jellyfin: ['Watched', 'Watching'],
}

function pctOf(leg) {
  const p = Number(leg?.pct)
  return Number.isFinite(p) ? Math.max(0, Math.min(100, Math.round(p))) : null
}

// One leg → { key, label, short, tone, title }. Returns null for a leg that was
// never attempted, so absence renders as nothing rather than "unknown".
export function legBadge(key, leg) {
  if (!leg || !leg.state) return null
  const name = LEG_LABEL[key] || key
  const short = LEG_SHORT[key] || name
  const pct = pctOf(leg)
  const at = leg.at || null
  // `url` is where the delivered copy can be opened (an Audiobookshelf item
  // through the public proxy); only the ABS delivery path sets it.
  const url = typeof leg.url === 'string' && /^https?:\/\//.test(leg.url) ? leg.url : null
  const mk = (label, tone, title) => ({ key, label, short, tone, title: title || label, at, pct, url })

  // The device-progress leg has its own vocabulary: a book is read, a film is
  // watched, and the label names the device so Nate knows who said so.
  if (key === 'progress') {
    const src = SOURCE_NAME[leg.source] || null
    const [verb, going] = SOURCE_VERBS[leg.source] || ['Finished', 'In progress']
    if (leg.state === 'done') {
      return { ...mk(src ? `${verb} · ${src}` : 'Finished', TONES.done, leg.detail || `Finished on ${src || 'device'}`), short: verb }
    }
    if (leg.state === 'started') {
      const label = pct != null ? `${going} ${pct}%` : going
      return { ...mk(label, TONES.go, leg.detail || (src ? `${going} on ${src}` : going)), short: pct != null ? `${pct}%` : going }
    }
    return mk(`${name} ${leg.state}`, TONES.wait)
  }
  if (key === 'sync') return syncBadge(leg, mk, pct)

  switch (leg.state) {
    case 'searching':
      return mk(`${name} searching`, TONES.wait)
    case 'downloading':
      return mk(pct != null ? `${name} ${pct}%` : `${name} downloading`, TONES.go)
    case 'blocked':
      // Finished, but the *arr will not import it. Needs Nate (or the reaper).
      return mk(`${name} blocked`, TONES.fail, leg.detail || `${name} import blocked`)
    case 'downloaded':
      // An ebook that's downloaded but not yet emailed is a real, distinct state:
      // it's on the shelf (so Place and the X4 can reach it) but not on the Kindle.
      return mk(`${name} downloaded`, TONES.done, leg.detail || `${name} downloaded`)
    case 'delivered':
      // Kindle deliveries carry the mail receipt in `kindle`; Audiobookshelf
      // deliveries say where it landed in `detail` (and may still carry a
      // secondary `kindle` receipt, which the detail panel shows after it).
      return mk(`${name} delivered`, TONES.done,
        [leg.detail, leg.kindle].filter(Boolean).join(' · ') || `${name} delivered`)
    case 'pending':
      return mk(`${name} syncing`, TONES.wait, leg.detail || `${name} sync pending`)
    case 'ready':
      return mk(`${name} synced`, TONES.done, leg.document_id ? `Place sync ready · ${leg.book_key || ''}`.trim() : 'Place sync ready')
    case 'failed':
      return mk(`${name} failed`, TONES.fail, leg.detail || leg.msg || `${name} failed`)
    default:
      return mk(`${name} ${leg.state}`, TONES.wait)
  }
}

// The sync leg speaks for itself: it is about the PAIR (Kindle + audio), not
// one copy, so it never reads as "Sync downloaded".
function syncBadge(leg, mk, pct) {
  const eta = Number(leg.eta_min)
  const etaTxt = Number.isFinite(eta) && eta > 0
    ? ` · about ${eta >= 90 ? `${Math.round(eta / 60)} h` : `${Math.round(eta)} min`} left`
    : ''
  switch (leg.state) {
    case 'queued':
      return mk('Sync queued', TONES.wait, leg.detail || 'Waiting its turn to transcribe the audiobook')
    case 'transcribing':
      return mk(pct != null ? `Syncing ${pct}%` : 'Syncing', TONES.go, `Transcribing the audiobook${etaTxt}`)
    case 'ready':
      return mk('Synced', TONES.done, leg.detail || 'Kindle and audiobook follow each other to the sentence')
    case 'failed':
      return mk('Sync failed', TONES.fail, leg.detail || 'Transcript failed')
    default:
      return mk(`Sync ${leg.state}`, TONES.wait)
  }
}

// The leg as the card should show it. Between the tap and the box's first
// stamp (up to a minute) the row has `sync_requested_at` but no leg yet; show
// it as queued so the tap visibly did something. A retry after a failure is a
// request newer than the failed stamp.
function effectiveSyncLeg(item) {
  const leg = item?.fulfillment?.sync
  const req = item?.sync_requested_at
  if (!req) return leg
  const newer = !leg || (leg.state === 'failed' && (!leg.at || Date.parse(req) > Date.parse(leg.at)))
  return newer ? { state: 'queued', at: req } : leg
}

const HAVE = new Set(['downloaded', 'delivered'])

// Sync is offered only when it can actually run: both copies are on the box,
// and nothing is queued, running or done already (a failure can be retried).
export function canSync(item) {
  if (!item || item.type !== 'book') return false
  const f = item.fulfillment
  if (!f || typeof f !== 'object') return false
  if (!HAVE.has(f.ebook?.state) || !HAVE.has(f.audiobook?.state)) return false
  const leg = effectiveSyncLeg(item)
  return !leg || leg.state === 'failed'
}

// All badges for an item, in a stable order so they don't shuffle between polls.
export function fulfillmentBadges(item) {
  const f = item?.fulfillment
  if (!f || typeof f !== 'object') return []
  return LEG_ORDER.map((k) => legBadge(k, k === 'sync' ? effectiveSyncLeg(item) : f[k])).filter(Boolean)
}

// True once every attempted leg has landed — used to decide whether the card
// shows a quiet "complete" treatment instead of individual pills.
export function isFullyFulfilled(item) {
  const badges = fulfillmentBadges(item)
  return badges.length > 0 && badges.every((b) => b.tone === TONES.done)
}

export function hasFulfillment(item) {
  return fulfillmentBadges(item).length > 0
}

// What the app optimistically stamps the moment Nate taps push, so the card
// shows something before the bridge's first 20s tick. The daemons overwrite
// each leg as it progresses; `place` only exists for books.
export function initialFulfillment(type) {
  const now = new Date().toISOString()
  if (type === 'book') {
    return {
      ebook: { state: 'searching', at: now },
      audiobook: { state: 'searching', at: now },
      place: { state: 'pending', at: now },
    }
  }
  return { download: { state: 'searching', at: now } }
}

export const FULFILLMENT_TONES = TONES
