# HGR Release Review ? owner validation guide

## 4.9.4 - Board details and update progress

1. Compare the [release notes](HGR_RELEASE_4.9.4.md) with the public 4.9.3 baseline. Require successful Windows and Linux checks on the same revision.
2. Check the release identity workflow and the manifest on main. Control must verify the newer version before offering the update.
3. Keep installation separate. Retain the previous application and durable stores, wait for idle rooms and require owner confirmation. Follow the [deployment guide](DEPLOYMENT.md) for installation and rollback.
4. Record hardware checks separately. The 4.9.9 platform audit remains mandatory.

## 4.9.3 · Tournament interface and player access

1. Compare [#302](https://github.com/elijahama/halieus-game-room/pull/302) with [4.9.2 on main](https://github.com/elijahama/halieus-game-room/commit/be77f59fac18777bc1b5ce783bddfa21ccc03682). The [4.9.2 identity check](https://github.com/elijahama/halieus-game-room/actions/runs/49002659979) succeeded. Its fingerprint is `hgr-4.9.2-b9ca7afe7468f103`. Confirm the new head, fingerprint, clean restoration and both CI jobs in the PR. Retain the original source until the owner authorises publication.
2. On publication, check the release identity workflow and the manifest on main once. Control requires a newer verified release. Record installation separately.
3. For authorised installation follow [deployment](DEPLOYMENT.md). Back up durable stores and the actual installed application, preserve secrets and sessions, verify restore access and wait for both idle-room checks. Keep the exact previous build available. Confirm health and the public fingerprint once on success.
4. If activation fails, let the guarded installer restore the previous application. Keep access closed if health or identity fails. A 4.9.2 server cannot enforce the new limits. Keep restricted accounts out of service until enforcement is restored. Never replace live game data with source files.
5. Record the physical checks in the [release notes](HGR_RELEASE_4.9.3.md) separately. No approval for deployment, new ratings, pilot expansion or 5.0 is implied.

## 4.9.2 · Replay and report update · 12 December 2026

The [release notes](HGR_RELEASE_4.9.2.md) describe the authorised source scope. The [reviewed 4.9.1 tree](https://github.com/elijahama/halieus-game-room/actions/runs/48995915155) passed Windows and Ubuntu. Keep that evidence separate from the versioned build.

[The first versioned run](https://github.com/elijahama/halieus-game-room/actions/runs/49000172094) passed Windows and failed the WHOT restart bounds on Ubuntu. The local resize trace reproduced a 1,366 px results container on a 390 px viewport. The new regression fails on the old transition rule and passes with the reduced-motion fix. Use the corrected revision for both platform checks.

1. Attach the exact 4.9.2 revision, clean restore, security audit, regression results and both platform results to [#301](https://github.com/elijahama/halieus-game-room/pull/301). Merge only the validated head.
2. Confirm the release identity workflow completed for the merged source. Compare the published manifest with the installed 4.9.1 checker. An alert or a successful packaging job alone cannot establish installation.
3. Before a separately authorised installation, complete the backup, room and rollback checks below. Record device acceptance separately. Preserve the mandatory 4.9.9 audit and both 5.0.0 acceptance decisions.

## 12 December 2026 · Recovery review on 4.9.1

**Proposed release scope** for 4.9.2 keeps Mega Board participant replays and reports, earlier checkpoints, navigation, integrity and privacy. Include the dependency remediation, gameplay corrections and verified mobile and Control repairs. Keep unaccepted pilot features off. The [recovery register](HGR_RECOVERY_REGISTER.md) separates source evidence from hardware and service acceptance. Main at `22b6c02443f2445aafb58efe51003f9612ec62e2` has fingerprint `hgr-4.9.1-24f586d997e97241`. The last recorded installation is 4.9.1. No fresh production probe was needed.

1. Review the integrated tree once. It incorporates #295, #299 and #300. Do not stack their overlapping copies. Resolve outstanding release findings and obtain explicit owner authority for main. Keep the deploy decision separate.
2. Once the 4.9.2 scope is accepted, use the existing release process for VERSION, package versions, cache identity and generated manifest. Run `npm ci`, `npm run prepare:release`, `npm run validate:release`, audit, typecheck, build and the entire Windows and Ubuntu workflow on the final revision. Record its SHA and generated fingerprint together. Never deploy a review fingerprint as the next version.
3. Before activation, verify an independent source restore, a recoverable previous application, and a protected backup of durable data using the [deployment procedure](DEPLOYMENT.md). Preserve owner edits, secrets, sessions, saves, account stores, histories, feedback and logs outside the staged application. Authorise the exact revision and maintenance window. Do not launch interactive shells on the owner machine.
4. Use the existing guarded installer and both idle-room gates. Abort on an active room, identity drift, unreadable staging or failed backup. Check local service health and exact version plus fingerprint before reopening. Confirm the public identity once after activation. An update notification alone is insufficient.
5. On failure keep the original diagnostics, let the installer restore the previous application, and verify its recorded identity before reopening. Do not overwrite live data with a source bundle. If automatic restoration fails, keep access restricted and escalate for owner recovery. Record the actual outcome before promoting a tag or responding to feedback.

## 4.8.1 production stability patch — 11 November 2026

4.8.0 was merged in PR #246 after Windows/Ubuntu CI passed and preserved as protected tag v4.8.0. Its Oracle activation failed and automatically restored 4.7.14. This 4.8.1 candidate preserves every 4.8 tournament, spectator-layout and gameplay fix while correcting the two findings below. Source validation is not a claim of successful production activation.

- **Archive memory:** the existing 4.7.14 service repeatedly exhausted its JavaScript heap before the update began. A short CPU sample identified full-archive reads in account statistics and progression; the live archive contained 192 files totalling 133,618,113 bytes. Both consumers now share file-metadata-validated compact summaries. Only one full archive is parsed at a time per directory, replay/board payloads are discarded, and unchanged files are not reparsed. Replacements/deletions invalidate the index immediately. Damaged files retain history's best-effort policy and progression's last verified snapshot.
- **Measured regression:** a synthetic 192-file, 134.4 MB archive used 147 MiB of heap before the fix and 32 MiB afterward. The same check covers twelve concurrent readers, multiple accounts, exact counts/awards, replacement, deletion, malformed data and recovery under a 96 MiB heap budget. No private production archive was copied into tests.
- **Installation permissions:** the one-time deployment runner's private 077 umask was inherited by application extraction. The service user then failed to enter the application directory (systemd 200/CHDIR). The canonical installer now normalizes application creation to 022 and checks that the actual service user can read the compiled entry point before announcing maintenance or stopping production. Credentials and private job records keep explicit restricted permissions; both idle-room gates and rollback remain mandatory.
- **Operational record:** 4.8.0 never passed production acceptance. The failed installer restored the exact 4.7.14 identity. A diagnostic inspector-cleanup expression caused one additional service restart while no game rooms were present; it was distinct from the pre-existing heap crashes. The diagnostic endpoint ended with that process. Do not repeat that cleanup expression.
- **Validation/activation:** focused regressions and the new memory case are required, followed by the normal Windows/Ubuntu CI and guarded Oracle update. Record the final source fingerprint and actual production result separately. Retain physical PWA and later tournament milestones as open.



## 4.8.0 release activation — 11 November 2026

The owner greenlit the update and then instructed: “So lets get this update running.” This supersedes the earlier default-off development checkpoint. VERSION is now 4.8.0. Solo single/double elimination is available to ordinary signed-in accounts by default; the existing HGR_SOLO_TOURNAMENT_ALPHA=0 remains an explicit opt-out. Guild single/double elimination includes the owner-approved original-player third game after a 1–1 fixture split. This delivers the 4.8 format milestone; separate tournament standings/reports/replays and full 5.0 owner acceptance remain later work.

- **End-to-end evidence:** the assembled source server created real isolated accounts through owner invitations; normal account cookies authenticated HTTP and real Socket.IO clients. Both Solo formats and both Guild formats completed, including both Grand Final resets and a 1–1 third-game decision in each Guild format. All 32 boards ended through authenticated game:start/game:forfeit; no winner or receipt was injected. All four champions and exact receipts survived a full server restart. Explicit Solo opt-out also passed. These are deterministic forfeit matches, not a claim of completed human playtesting.
- **Screenshot correction:** desktop spectators retain a legible square board and a vertically scrollable page. Full-height player cards and the bankrupt spectator section are checked together at 1280×720, 1536×864 and 2048×1152, with five/eight active players. A remaining legacy 120px property cap is removed with matching specificity; colour groups use one column inside each card so expanded property labels remain readable. No smaller fonts or replacement artwork.
- **Other integrated repairs:** Bus Ticket expiry/counts, property access/readability, theme selection and verified shuffle, progression refresh, complete retained ranked history, season honours, chronological Inbox/read receipts, maintenance return, Control laptop authorization and hidden launchers.
- **Maintenance timer edge:** a callback one millisecond before the wall-clock deadline previously returned without rearming, leaving reopening to the five-second recovery watchdog. It now rearms the remaining deadline. A deterministic early-callback test proves no early reopening and a persisted reopen at the deadline; the real-clock check awaits the durable change event with a two-second timeout instead of assuming a fixed 200ms delay.
- **Control cache identity:** the release generator now updates Control HTML asset cache tags from VERSION, and verifier mutation coverage rejects stale Control consumers. This fixes the 4.7.15 tag caught during final 4.8 CI.
- **CI dependency repair:** hosted runners already supplied Chromium system libraries; Ubuntu's optional-font apt mirror failed DNS. Install the pinned Playwright Chromium browser without re-running apt. Keep the full browser suite, Windows/Ubuntu matrix, type checks, builds and high/critical audit gate.
- **Release state:** source candidate in PR #246; actual merge and production activation must be recorded separately with exact SHA/fingerprint. Deployment preserves the existing two idle-room gates, isolated build, persistent data and automatic rollback. The source identity is generated from VERSION and RELEASE.json. No production success is implied by this source entry.
- **Remaining device acceptance:** physical Android/iPad PWA background/resume, closed-app push and cross-device recovery remain explicitly unclaimed.


## Operating rule (effective 4.7.8 onward)
Every pushed source version and every **actually deployed** Oracle release receives a concise owner-facing review covering: source/production version and immutable fingerprint; changed features and where to find them; what correct behaviour looks like; what to troubleshoot; game/account safety tests; known limitations; rollback/issue link; and separate *source merged*, *production verified*, and *owner-device accepted* statuses. Never describe a GitHub merge alone as a website deploy.

### 4.7.8 ? In-app Control update notification
- **Source:** PR #194 merged after Windows + Ubuntu CI; live status remains separately verified.
- **Where:** HGR Control, trigger an approved Update only in a safe maintenance opportunity. Use existing operation receipt history for failure auditing.
- **Expect:** 12px genuine progress bar in floating notification; 9px in minimised notification, percentage exactly from server; old failed attempts remain truthful; Start/Restart/Close show no Update bar.
- **Troubleshoot:** stale Control JS/CSS cache, mobile minimisation visibility, stuck percent vs actual operation receipt, accidental fake 100%, font/overflow, mislabeled lifecycle action. Capture screen + exact release fingerprint and operation receipt (no secrets).
- **Limits:** Android native OS push does not permit arbitrary HTML progress bars.

### 4.7.9 ? Android notification source icons (candidate, not yet live)
- **Where:** Android status bar next to the clock, and the expanded push notification, on Android Chrome/Brave and an installed HGR/Control PWA.
- **Expect:** general HGR notices use canonical H status silhouette; Control update uses approved H/cog; Mega Board invite uses approved M; other games' expanded notification uses approved game art with H fallback badge. No newly created logo.
- **Troubleshoot:** solid-colour opaque status square, wrong badge after switching app, cache/service-worker scope mis-match, missing game ID, launcher accidentally changed, notification tap failing to return to the correct area, multiple popups/repeated invites, OS permission denied, PWA vs browser differences.
- **Security:** never interpolate arbitrary image URL/game ID supplied by push; preserve Control-only scope and private link restrictions.
- **Acceptance:** CI verifies code and PNG transparency, **not** actual Android presentation. Test with opt-in sample push and real invitation after safe Oracle release and capture phone screenshots.

Both versions require independently checked /health fingerprint and zero-active-room protection before deployment; a phone acceptance cannot be asserted from source tests. Owner-reported issues should link to the version/fingerprint and exact UI location rather than a generic bug description.

### 4.7.10 ? Precise scheduled maintenance and public countdown (source candidate)

- **Owner report:** A previously chosen maintenance start/end did not execute as expected; the owner manually reopened the public site from the backend. The incident's exact persisted window, room count and service timeline have not yet been recovered, so **do not assert a proven root cause**.
- **Source repair:** Preserve exact start/end IANA zone conversion, persisted UTC deadline and zero-live-room protection. Add a periodic server watchdog alongside the existing exact timer; additionally reconcile overdue gates on owner status and public HTML reads. No extra duration preset, forced game eviction or scheduled software deploy.
- **Where to test:** Control > Operations > Maintenance. Schedule a safe short future window while all games are empty. Confirm the owner schedule state, endpoint time zones, automatic HTTP 503 at start, the public countdown, return to HTTP 200 at the exact end, and no manual reopening required. Check that Control stays available throughout.
- **What to troubleshoot:** Incorrect IANA zone or DST interpretation; active or residual rooms causing Waiting for rooms; missing persisted schedule; scheduler not ready or persistence failure; old PWA cache; proxy serving HTTP 200 instead of server 503; client clock skew; timer reaching 00:00 without an uncached public-status API confirmation; manual closure without an end. Capture the chosen start/end zones, Control schedule status, room count, server release fingerprint and screenshots without exposing credentials.
- **Important:** An explicit manual close without an end time cannot truthfully show a reopening countdown. The visitor page must say no automatic end is set. For scheduled closures the countdown uses server time and verifies a successful public response before redirecting.
- **Acceptance gates:** Real-timer/watchdog test, server restart recovery, 320px/390px/820px closed-page browser tests, full regression, build, Windows/Ubuntu CI, owner-controlled safe deployment and final public fingerprint. A source PR alone does **not** prove the failed production schedule has been repaired.

### Mega Board trade response feedback and alignment — focused source candidate
- **Bug:** Accepted trade gets a visible notice, while recipient rejection, reject-all and proposer cancellation only update lastTradeResult/activity. Participants with their Trade panel closed may see nothing. The trade-result banner lacked centre-alignment styling.
- **Correction:** Add distinct 3.3–3.5-second declined/cancelled notifications through the existing game-state queue (no new socket protocol, no gameplay impact). Retain real status in the Trade panel; centre banner heading/detail and single-line notice text on mobile, tablet and desktop.
- **Acceptance:** 2-player and 3/4-way reject, manual cancel and reject-all with authoritative ledger unchanged. Test actor/proposer/spectator visibility and avoid duplicate delayed announcements. Confirm 320/390/820px text centre without overflow.
- **Stage:** Source candidate only, not yet production or actual-device verified. Keep tournament PR #198 isolated.

### Trade editor design coherence — source candidate

- **Owner request:** Old deal editor is visually inferior to the redesigned Player Options; the rejected-deal feedback and attached uncentred text should be corrected in the same audited UI batch.
- **Expected structure:** Player Details-inspired header, clear selection count, player identity tokens and checked cards, compact grouped offer editors, accessible asset transfer selects, status strip, fixed-clear primary Send button. 320/390px one-column, 820px two-column player choices, no clipping/extra scrollbars.
- **Behaviours to verify:** Recipient selection, cash and destination mapping, 2–4 participant cards, pending approval, Decline/Cancel/Reject all, no inadvertent trade completion, room state stays server-owned. Declined result appears in-game, centred and readable.
- **Gate:** Branch/CI and live phone acceptance distinct. Game and tournament changes are out of scope.


### Counter-offer negotiation — staged on PR #206 trade-redesign branch

- Owner requested a Counter offer action when receiving a deal. The editable draft is copied from the pending two-, three-, or four-person offer, with the rejected recipient taking proposer authority without needing to own the active turn. Back restores original unmodified offer.
- Server `game:trade-counter` accepts only an exact current pending ID and original human invited participants, rejects duplicate/stale/cross-room/wrong-role/invalid cash or assets, and replaces old offer atomically with a new pending offer and reset accepted-player set. Reuse multi-leg validation and expiry/turn protection. No transfers until every invited participant accepts.
- New response status in server game history and visible counter-offer notice; no new manual outcome or trust in browser-provided account privilege. AI auto-negotiation intentionally out of scope.
- Dedicated counter lifecycle tests and client controls gate required; source CI, merge, zero-room-safe Oracle deployment and actual on-phone multiplayer acceptance are separate statuses.

### 4.7.11 — Trade negotiation release (candidate, not yet live)

- **Scope:** Integrate the separately reviewed 4.7.10 follow-ups for Mega Board Trade interface based on Player Details, centred rejected/cancelled/auto-declined notices, editable 2–4-player Counter offers, and visible live deal intent as soon as a valid recipient is selected.
- **Visible text:** “[Player] wants to make a deal with [recipient(s)]” when only preparing, and “[Player] has proposed a deal to [recipient(s)]” after actual submission. The minimised status remains readable. Only a real submitted offer enters the approval queue; a draft never moves money/assets or becomes match history.
- **Acceptance gate:** Windows/Ubuntu CI, typecheck/build, 2/3/4-player live preview & counter-offer runtime tests; real multiplayer/mobile receive/reject/counter/accept/cancel and spectator/fullscreen review; real room continuity and PWA refresh. Confirm the fully generated release manifest and same version/fingerprint on browser, server, Control and /health.
- **Safety:** Keep the exact canonical HGR artwork and approved fonts. Do not interrupt active rooms. 4.7.11 source-merging, GitHub release-identity bot success, Oracle deployment and owner-device confirmation are distinct statuses. If a gate fails, do not call it deployed; use existing 4.7.10 production as rollback reference.


### 4.7.12 — Adaptive Mega Board asset portfolio (release candidate)

- Scope: Mega Board player cards dynamically apportion available desktop rail space by owned asset count. Owned spaces display in fixed canonical colour-group order (brown, light blue, pink, orange, red, yellow, green, dark blue), then stations and utilities; full sets collapse into accessible Full set disclosures and strict majorities into Majority set. Opening a disclosure shows every underlying owned space, mortgage, development and depot. No property, game rule, rent, score or turn model has been altered.
- Source: independently validated draft PR #217. Reconciled 4.7.11 source identity from PR #220 matches live /health fingerprint hgr-4.7.11-d4d73fde73ab4539. This 4.7.12 release requires its own exact manifest, Windows/Ubuntu CI, regression, build, Oracle package preflight and zero-active-room gate.
- Owner visual review: In a Mega Board practice room, give one player one property and another multiple. Verify appropriate shared space, grouping, majority/full disclosure expansion, the spectator roster, portrait Players drawer, no clipping and original privacy.
- Exclusions: separate spectator fullscreen PR #207; game theme geometry issue #218; Gamer Score #201 and #203; per-game notification badges #219; Noughts and Crosses multiplayer and tournament bracket work are separate incomplete batches. Preserve canonical artwork.
- Rollback: do not deploy with active rooms or unverifiable occupancy. Preserve live 4.7.11 as rollback. Any failed build, health mismatch or game-safe gate aborts activation or reverts; source merged, production and physical owner acceptance are separate statuses.

### 4.7.13 — canonical public address repair (release candidate, not deployed)

- Owner confirmed only https://halieus.remotewire.net exists as the HGR public URL. The earlier health API's play.halieus.net value came from a stale configured PUBLIC_APP_URL, not a second website. 4.7.13 adapts the effective public origin and CORS values away from the retired host, fixes Windows/server production defaults, removes the unused obsolete Nginx sample while preserving the existing canonical Oracle Nginx and TLS/Certbot setup, and keeps valid localhost dev origins.
- Source fix PR #222, locally validated via TypeScript, release identity, full regression and production build. This release increments VERSION and all generated consumers as one auditable unit. It does not include unrelated spectator PR #223, Gamer Score PR #224, or unfinished 4.8 Guild knockout draft PR #225.
- Gate: exact Windows/Ubuntu CI for this release, complete verified Oracle packaging, zero-active-room pre-activation, post-activation live /health version/fingerprint and publicAppUrl=https://halieus.remotewire.net. If the persisted private Oracle /etc/halieus-game-room/halieus.env still references the former host, an authorized owner maintenance action must correct PUBLIC_APP_URL and CLIENT_ORIGINS without exposing or replacing secrets. No production claim until public /health is verified. Previous 4.7.12 fingerprint hgr-4.7.12-2aed8094bbb4159b remains rollback baseline.

### 4.7.14 — Visible available-release notice within Control (release candidate)

- **Owner request:** Before clicking Update, Control must visibly announce when a newer HGR software release is available. This is separate from the existing update-progress toast and Android push notifications.
- **Source:** The isolated Control-notice candidate PR #234, with a verified read-only server release check and a persistent accessible banner below the Control header. A newer merged GitHub main RELEASE.json is compared with actual running APP_VERSION and RELEASE_FINGERPRINT. An unmerged tournament PR, mismatched same-version fingerprint, unavailable GitHub or an older branch never counts as a release.
- **Visible result:** The banner shows current public website version and verified newer release, and Review update takes the owner to Operations > Update. No automatic download, restart, installation, server closure or implied 100% completion. The existing updater and its zero-room/owner authorization gate remain unchanged.
- **Current baseline:** Oracle /health was independently verified on 4.7.13 with fingerprint hgr-4.7.13-22ede3abb5021b36 and canonical URL https://halieus.remotewire.net. Until 4.7.14 is actually deployed, this is not a live feature. When installed and main is the same version, no new-update notice should appear.
- **Tests:** Unit/HTTP-contract version classification, admin-only access, stale/unverified states, caching, Playwright 390px/1440px and target navigation, TypeScript, Control overview asset versioning, full standard regression, release manifest/hash, production build/Oracle ZIP, and both GitHub CI operating systems. Source tests are separate from phone/Brave PWA acceptance.
- **Exclusions:** 4.8 Solo/Guild tournament drafts, broader notifications, controls, game scoring, original launcher-family H, and any change to milestone 4.8/4.85/4.9/4.95/5.0/5.05 goals. Preserve the previous 4.7.13 source/archive as rollback; never deploy over active games.

### Post-reopening stale maintenance page — visitor recovery candidate

- **Observed:** After the Game Room was manually reopened, some visitors still saw the prior maintenance screen until they refreshed. This is a real gap in the 4.7.10 HTML: without a scheduled deadline, the visitor script returned without polling reopening status.
- **Expected after repair:** No refresh necessary. Open 503 notice with no countdown, reopen the public site from an owner-approved test flow, and observe the page return to HTTP 200 automatically after the authoritative server confirms `closed=false`. Re-test a scheduled countdown page restored from mobile/PWA background or browser back-forward history: server open should take priority even if the old displayed deadline has not yet elapsed.
- **Failure modes:** If status remains `closed=true`, user stays on the page; offline/error/HTTP 503 must show retrying, never falsely claim access. Only a fresh JSON public-status response can authorise navigation. Validate main PWA navigation bypasses stale HTTP cache; the owner Control PWA remains untouched.
- **Scope/gates:** Browser test at 320/390/820px, manual closure test, early reopening pageshow, Windows/Ubuntu CI, source fingerprint and real-device checks. No new schedules, forced game closure, owner sign-in changes or unrelated tournament code. **Live 4.7.10 is not proof this candidate is installed.**
