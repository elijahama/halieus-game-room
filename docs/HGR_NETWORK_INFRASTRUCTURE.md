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

## Part 46.18 — discovery evidence, 15 December 2026

**Domain gate: blocked.** The preferred hostname remains play.halieus.net, not a live canonical address. Public evidence associates halieus.net with an existing US investment adviser: https://riafirst.com/rias/halieus-investment-advisors-284482/ (profile lists May 2026 filing). Direct Verisign RDAP and public DNS resolver requests were inaccessible through the research interface; exact registry status, ownership and transfer willingness are unverified. Treat the name as occupied unless authoritative evidence proves otherwise. No purchase or contact authorised. Alternative names must be verified and owner-approved.

Standard .net annual register/renew prices checked today: Cloudflare USD 11.86/11.86 (https://pricing.registrar.cloudflare.com/); Porkbun USD 12.52/12.52 (https://tldbench.com/registrar/porkbun, dated 14 Dec). Not a quote for this occupied domain. Indicative GBP 10–15 annual allowance for an available standard name, subject to exchange/tax/checkout; existing Oracle costs excluded. Cloudflare Free is proposed, not purchased: https://developers.cloudflare.com/waf/get-started/ and https://developers.cloudflare.com/network/websockets/.

**Repository audit** — main baseline 4.9.3, source only:
- server/src/platform/publicOrigin.ts explicitly retires both HTTP and HTTPS play.halieus.net; tests/runtime-public-origin-canonical.mjs enforces mapping to the existing public origin, checks Windows and Oracle environment defaults and Nginx configuration. Keep all guards until verified domain control. Use a gated canonical-origin transition and update regression expectations in an isolated candidate.
- server/src/index.ts normalises PUBLIC_APP_URL and allowed origins, configures Express trust proxy as one hop and Socket.IO CORS. Review trust boundary, forwarded scheme and client address, rate limiting, cookie/CSRF/CORS and socket origin checks before inserting a proxy. Do not blindly widen trust or permit arbitrary origins.
- deploy/oracle/nginx-halieus.remotewire.net.conf defines HTTP-to-HTTPS, TLS reverse proxy, WebSocket upgrades and timeout. Actual running configuration is unverified. Canonical provisioning uses Nginx/Certbot; routine installer must not rewrite networking.
- docs/DEPLOYMENT.md requires exact local health version/fingerprint, separate durable data, guarded rollback and backup. docs/HGR_CONTROL_TAILSCALE_RETIREMENT.md confirms existing outbound Control bridge and loopback-only agent; preserve authentication and independent recovery.
- Live health and public DNS requests could not be retrieved through research interface. No authenticated Oracle inspection or performance measurement performed. Live firewall, TLS expiry, DNS provider/control, running version and network baseline remain open.

**Legacy transition proposal:** If legacy TLS and origin routing are under owner control, retain existing Nginx host and use allowlisted browser navigation redirects only after new host acceptance. Preserve safe path/query for deep links; no session tokens in URLs. Keep old API, sockets, push, Control and PWA routes compatible until old clients are retired. Use temporary 302 for browser GET navigation first; permanent 301 after acceptance and rollback decision. If legacy DNS can be proxied under authorised Cloudflare zone control, edge redirects are an alternative (https://developers.cloudflare.com/rules/url-forwarding/); otherwise use existing origin or request provider support. Do not attempt to transfer the parent remotewire.net zone. Cross-origin sign-in/PWA/push re-enrolment must be tested.

**CV evidence:** domain research, cost comparison, source dependency audit and migration risk identification completed; live audit and implementation not completed. Portfolio wording must describe discovery/planning rather than successful deployment. Record this documentation PR as evidence, with sensitive configuration redacted from public case study. No CV file edited.

Next gate: choose an available owner-approved hostname or obtain legitimate permission for preferred domain, then complete read-only Oracle/DNS verification and establish isolated baseline before any cutover.
