-- Opt-in Kindle <-> audiobook sync (the Sync button on a book card).
-- Cue stamps this when Nate asks; reading-sync's poller on the Beelink owns the
-- resulting fulfillment.sync leg. A separate column (not a write into the
-- fulfillment jsonb) so the app never races media-bridge, which also writes
-- fulfillment.
alter table public.recommendations add column if not exists sync_requested_at timestamptz;
