# HGR Network Infrastructure Reform — Part 46

15 December 2026. Status: owner requirements and discovery; no production cutover authorised.

## Owner requirements
- Prioritise network infrastructure reform over new feature development; preserve critical fixes and existing 5.0 milestones.
- Preferred canonical player hostname: play.halieus.net (H-A-L-I-E-U-S). Verify registration availability, DNS control and costs for halieus.net before purchase or configuration.
- Preserve halieus.remotewire.net as a backwards-compatible entry point. Existing accounts, credentials, restrictions, rankings, history, saves and legitimate reconnect rights must remain intact.
- Maintain technical documentation and a sanitised CV/portfolio case study with evidence of actual work and results.

## Proposed architecture — pending selection
Cloudflare edge security, TLS, DNS and an isolated Tunnel to the existing Oracle Nginx/Node/Express/Socket.IO origin. Retain authoritative persistent data on Oracle. Alternative hosting and proxy options remain subject to assessment.

## Stage gates
1. Read-only inventory: DNS authority for both domains, TLS, origin, firewall, ports, trusted proxies, Control bridge, health/release identity, backup and restore access. Measure baseline latency, disconnects and availability.
2. Confirm ownership/availability and approve domain cost. Set up isolated staging without changing the live route.
3. Validate HTTP, Socket.IO polling/upgrades, reconnect, accounts and restrictions, invites, PWA, push, maintenance, Control and release receipts. Exclude authenticated/API/socket traffic from edge caching; cache only verified safe public assets.
4. Maintain both hosts during testing. Existing accounts remain on one authoritative store. Cross-domain cookies, service workers, local storage and push subscriptions are origin-specific: test reauthentication, PWA migration and notification re-enrolment. Never pass session credentials in redirect URLs. Preserve safe deep links and query parameters. Test temporary navigation redirects first; no blanket redirect of API, WebSocket or Control endpoints until compatibility is proven.
5. Compare baseline and staging performance, security and reliability. Verify backups, idle-room gates, old route rollback, and independent admin recovery. Obtain explicit cutover approval.
6. Cut over in a controlled maintenance window; verify local and public release identity, real multiplayer, restricted accounts, existing bookmarks and physical devices. Retain legacy HTTPS and tested rollback. Permanent redirects only after acceptance.
7. Record actual outcomes, limitations and residual risks before resuming normal feature development.

## Portfolio and CV evidence
Maintain dated architecture decisions, before/after topology, sanitised configuration examples, test results, measurable latency/reliability/security outcomes, migration and rollback records, and source commit/PR links. Do not expose private user data, credentials, origin addresses or sensitive admin topology. Distinguish planned, implemented, tested and production-accepted work. Publish a portfolio-safe case study only after review. Link it from the CV project entry; do not claim a completed migration before acceptance.

Current CV wording: "Leading a staged network infrastructure redesign for a real-time multiplayer platform, covering DNS and TLS migration, reverse proxy security, WebSocket compatibility, service continuity and rollback planning."

## Open decisions
- Domain availability and renewal costs; authority to redirect legacy hostname.
- Final network provider and topology; no new subdomains other than the preferred play hostname are approved.
- Whether existing Control endpoints remain on their current origin or migrate separately.
- Actual production version, baseline measurements, migration window, acceptance and CV file update.

No live infrastructure, production data, branding or release version is changed by this documentation.
