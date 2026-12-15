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

## Part 46.19 — DNS and domain discovery, 15 December 2026
- Verisign RDAP confirmed halieus.net registered (expiry 10 Dec 2027; Wild West Domains) and halieus.com registered (expiry 11 Sep 2027; GoDaddy). The owner explicitly states both registrations are theirs. This supersedes the assumption that a new domain must be purchased; registrar account access, registrant identity and DNS authority remain to be verified. Prior third-party association with .net remains unresolved. Do not change nameservers, buy or contact third parties. Preserve play.halieus.net as preferred.
- halieusgame.net and halieusgameroom.net returned 404 on retry; candidate .uk/.co.uk/.games registry endpoints also returned 404. These are provisional no-record findings, not guaranteed availability. Standard annual USD register/renew price research: .uk/.co.uk 5.30, .com 11.17, .net 11.86, .games 29.20; confirm checkout and renewal if needed. Alternatives are now contingency only.
- Public DNS returned legacy A record with TTL 120 seconds and parent NS records operated by Dynu (TTL 21600). Do not publish origin address in portfolio. Account-level DNS authority still unverified. Public /health returned online, 4.9.3, hgr-4.9.3-94b2a4af99ef0321, zero active rooms, uptime 186761 seconds; matches published release. Point-in-time public check, not authenticated Oracle/firewall verification or authority to cut over.
- Evidence: https://rdap.verisign.com/net/v1/domain/halieus.net ; https://rdap.verisign.com/com/v1/domain/halieus.com ; https://dns.google/resolve?name=remotewire.net&type=NS ; https://halieus.remotewire.net/health .
- CV evidence: registry verification, DNS provider discovery, TTL interpretation and public production fingerprint verification completed. No new domain purchase, infrastructure change or internal server access.
## Integrated learning programme
Owner requests practical networking tuition and assessment logging, with a separate future study project alongside Logic & Philosophy. HGR remains a practical case study, not the study platform itself. Teach theory, implementation, validation, troubleshooting and interview relevance. Curriculum: DNS/domains; addressing/ports; TCP/UDP/QUIC; HTTP/TLS; reverse proxies; CDN; tunnelling; WebSockets; firewalls/WAF; diagnostics; resilience; automation; architecture.
Assessment 01, 15 December 2026: 3/3 observed correct. Q1 domain change requires database move? Answer: No, existing server can remain. Q2 Cloudflare role? Answer: edge networking and security layer. Q3 why cannot simply configure play.halieus.net? Answer: authority over parent domain required. Reasoning not separately assessed; retain raw responses, not inferred reasoning. Lesson 02: registrant/registrar/registry distinction; TLD prices reflect wholesale fees, premiums, promotions and registrar costs, not inherent network performance. Assessment pending. Continue learning records in separate study project when established; link HGR case study evidence.

## Part 46.20 — Account evidence and DNS authority, 15 December 2026
- Historical private correspondence confirms an attempted Cloudflare zone setup in August 2026, incomplete nameserver activation and a September re-add request; Dynu Google sign-in was recorded in August. No domain purchase receipt found in targeted searches of three Gmail accounts and Outlook. Do not publish private correspondence, account identifiers or credentials. Historic setup is not proof of registration or current DNS authority.
- Public recursive DNS: halieus.net currently answers with ns1.shenvalleyonline.net and ns2.shenvalleyonline.net; halieus.com with ns63.domaincontrol.com and ns64.domaincontrol.com. Both NS response TTLs 3600s. play.halieus.net A query returns NXDOMAIN (DNS status 3). halieus.net MX points to its apex; halieus.com has Google mail exchangers. Existing services and all DNS records must be inventoried before any delegation change. No evidence of active Cloudflare delegation. Sources: https://dns.google/resolve?name=halieus.net&type=NS ; https://dns.google/resolve?name=halieus.com&type=NS ; https://dns.google/resolve?name=play.halieus.net&type=A ; https://dns.google/resolve?name=halieus.net&type=MX ; https://dns.google/resolve?name=halieus.com&type=MX .
- Registrar dashboard access remains unverified; current browser access unavailable from this conversation, and no authenticated registrar, Dynu, Cloudflare or Oracle inspection performed. Read-only inspection requires owner sign-in. Do not change nameservers, transfer, purchase or create DNS records. Existing 4.9.3 public production proof from Part 46.19 retained; private OCI VCN/subnet/security rules, actual TLS and Nginx configuration and network baseline still open.
- Owner approved Studium as separate study project; HGR remains the engineering case study. Keep assessment evidence distinct from actual production outcomes; no separate project creation verified. CV evidence now includes historical configuration reconciliation, public DNS delegation checks, NXDOMAIN diagnosis and mail dependency identification.
- Next: verify account-level rights via Cloudflare dashboard, GoDaddy domain portfolio, .net reseller account, Dynu DDNS dashboard and Oracle console. Inventory zone records and dependencies before any change. Existing domain ownership remains an unresolved claim until verified.

## Part 46.21 — Cloudflare dashboard evidence
Part 46.21: owner supplied Cloudflare dashboard screenshots showing a stale halieus.net view returning HTTP 404 and the selected account Domains overview showing no data. Consistent with prior incomplete onboarding and Cloudflare's documented automatic deletion of free zones pending over 28 days (https://developers.cloudflare.com/dns/zone-setups/troubleshooting/pending-nameservers/). Exact deletion cause not yet verified in Audit Logs; other accounts not ruled out. Registrar ownership and DNS authority remain unverified. Inspect registrar portfolio first; no re-add, purchase, transfer or nameserver change authorised. No production modification.

## Part 46.22 — GoDaddy portfolio inspection
Owner screenshot of the signed-in GoDaddy Domain Portfolio, GoDaddy Domains tab, displays 'No registered domains'. This is evidence for the selected account only, not proof of non-ownership across other accounts or resellers. External Domains tab and alternate account portfolios remain unchecked. Prior RDAP evidence unchanged: .com registered via GoDaddy, .net via Wild West Domains; owner statement remains unverified. Next inspect External Domains (DNS management does not prove registration), then Dynu account and historical account/order records. No purchases, transfers, DNS edits or production changes authorised.

## Part 46.23 — Dynu account evidence and shared-address dependency
Part 46.23 — Owner-provided authenticated Dynu DDNS dashboard screenshot shows two managed hostnames, halieus.remotewire.net and logicphilo.mywire.org, pointing to the same IPv4 destination. This corroborates earlier public DNS evidence and identifies a shared-address dependency requiring read-only virtual-host/service inventory before any origin or firewall change. It does not prove both services run on the same application process or ownership of halieus.net or halieus.com. Preserve both hostnames and Studium/Logic & Philosophy continuity. Do not publish screenshot account identifiers, client IP or origin IP in portfolio records. Use secure interactive sign-in or least-privilege access; never request passwords or private keys in chat. No DNS or production changes authorised.
