# Growth engine: ownership audit

| Overlap | Decision | Reason |
| --- | --- | --- |
| Composer | Keep the brief, script, selected hook and exact platform review; retire the second generic publishing caption editor | One reviewed payload goes to Buffer, not a second copy to reconcile. |
| Scheduling | Delegate execution to Buffer; remove manual "mark scheduled" | A calendar entry is a plan, not evidence that Buffer accepted a job. |
| Inbox | Delegate connected comment collection to Buffer Community; keep one engagement record | Read comments, not suggestions; use native reads or the existing read-only sweep for gaps and DMs. |
| Reply drafts | Keep contextual drafts; skip Buffer suggestions | The workspace knows the offer, source post, prior contacts and approved resource. |
| Analytics | Delegate collection to Buffer and native snapshots; keep attribution and decisions | Only the workspace can join each observation to a brief, selected hook and next experiment. |
| Cross-post status | Delegate to Buffer; remove the separate queue mirror from Studio | Display the accepted job, errors and live link on the actual version. Manual evidence remains for older, non-Buffer posts. |

No data migration deletes old captions, manual evidence or history. The [Community API](https://developers.buffer.com/types/EngagementType.html) is experimental; its direct-message type is not supported. No engagement mutation is allowed. Auto-send is a scoped permission for recording externally verified deliveries, not a sender.

## Implementation and acceptance

1. Extend contracts and existing services, not a second queue. Test creator-only opt-in, mismatched post/text/channel, repeat recipients, immutable receipts and locked publish payloads against the in-memory API.
2. Preserve Buffer observations at 24, 72 and 168 hours per target. Test stale or missing measurements, retry, partial publication and duplicate checkout evidence.
3. Reuse the Studio drawer from a weekly calendar and a per-platform learning panel. Test the draft-to-review path, missing denominators and platform isolation.
4. Use a warm rose ground, glass edges, dark ink and a light waveform driven by observed data. Check keyboard access, 390px and 1440px empty renders, workspace tests, lint and production build.

## Client boundary

One deployment per client: separate Mongo database and DB credentials, API and dashboard origin, session key, creator and agent keys, webhook recipients, worker timers, OAuth token files, Buffer organization/channel allowlist and checkout credentials. Provision a blank profile and their own resources and campaigns. Never select a tenant from a browser-supplied field. Use distinct hostnames (cookies are not port-scoped) and tailnet ACLs. A second deployment must not reuse the first client's cache, private files or default credentials.

## Host setup and limits

- Run the existing Buffer sync and measurement dispatch jobs. Add comma-separated Buffer channel IDs to `BUFFER_COMMUNITY_CHANNELS` in the host's Buffer environment to opt in to experimental Community comment reads (up to five pages per sync). Unsupported channels still need the read-only sweep. No reply mutation, AI suggestion import or DM API.
- Enable `THREADS_DISCOVERY=1` for **both** the OAuth service and pull job. Reauthorize with `threads_keyword_search` once the app has permission. Set `THREADS_HANDLE`, pipe-delimited `THREADS_SEARCH_TERMS` on the host. Discovery drafts are questions only, never resource pitches. Search runs once per UTC day on pull. The first page per term feeds up to 12 fresh, previously unseen handles; pairs become reviewable 30 minutes apart. These are editable templates, not model inference or delivery.
- Campaign opt-in requires a saved active rule, exact HTTPS post URLs, delivery method `DM` and exactly the selected resource URL in the template. Only creator-authenticated intake (including connectors) can qualify a comment. The server checks the rule again at receipt time. An external ID is an attestation by the authenticated agent, not independently verified by the platform. No permission here can cause a message to be sent.
- In Brand & Revenue, assign an existing Stripe promotion code to one video. The creator configures the 50% offer in Stripe; this reader does not create or validate discount percentages. Run `node dist/worker/stripe-reader.js` from the built server on a host timer with `STRIPE_READ_KEY` (restricted checkout and promotion reads), `GROWTH_OS_CREATOR_KEY` and `GROWTH_OS_API`. No webhook or public port. The rolling 30-day pull accepts only paid, completed live sessions, imports no customer details or revenue, and deduplicates by checkout ID. Use the stored session ID to follow up in Stripe. The API also needs `STRIPE_READ_KEY`: it verifies each checkout directly before creating a lead, including manual entry.
- Buffer refreshes daily. For each confirmed sent target the worker keeps the first nonempty measurement in [24,48), [72,96) and [168,192) hours after `sentAt`. It never backfills missed windows. Checkpoint labels mark thresholds, not exact sampling times. The raw observation and read timestamps stay attached. Buffer can return zero for unsupported counts, so ambiguous zeros are excluded, unlike explicit TikTok export zeros.
- Hook results compare arithmetic mean views (TikTok, Threads) or impressions (X) at one checkpoint. At least two formats must have three distinct measured posts each. Ties have no winner. Weekly summaries use the previous seven complete dates of 24h measurements, not planned posts. Briefs cite the underlying Buffer post IDs, measured times and values.
- Settings reports host configuration, not job health. The API process needs the same opt-ins and visibility of the configured Buffer key and Threads token file as the workers. No keys are sent to the browser. Auto-send authorizes exact drafts and external receipt logging only; no sender is connected.
- Set the same `GROWTH_OS_CLIENT_ID` (lowercase slug, e.g. `client_a`) for a separate API and dashboard instance. This suffixes the Mongo database, isolates local storage and offline caches, and selects `private/<slug>` in local mode. Use the separate deployment boundaries above. No host changes or provisioning are part of this PR.
