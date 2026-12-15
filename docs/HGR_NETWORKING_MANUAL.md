# Networking manual — HGR / Studium
Revision 0.10 · 15 December 2026 · Parts 46.15–46.38

This living manual teaches networking using HGR as a case study. Studium is the separate academic environment; HGR's infrastructure register is engineering evidence. Illustrations are conceptual unless explicitly labelled source-verified or live-verified.

## 1. Domains, DNS and ownership
A registrant holds registration rights; a registrar processes registration and renewal; a registry maintains the TLD database. DNS is separate from hosting and registration. TLD prices reflect registry fees, premiums, promotions, taxes and registrar costs, not inherent latency or security. A subdomain normally does not require its own registration.
A recursive resolver checks its cache and, when necessary, follows delegation from root to TLD to authoritative nameservers. A maps a name to IPv4; AAAA to IPv6; CNAME aliases a name; NS identifies authority; MX directs mail; TXT carries text such as verification or email policy; SOA describes zone authority. TTL is a cache lifetime, not a guaranteed propagation time. NXDOMAIN means a queried name does not exist, not that the parent is available to register.
```mermaid
flowchart TD
  U[Recursive resolver] --> R[Root]
  R --> T[UK or NET registry DNS]
  T --> A[Authoritative nameservers]
  A --> D[Requested DNS record]
```
Case: legacy Dynu DDNS routes for HGR and Logic & Philosophy share an IPv4 destination; both were reachable at the last successful public check. halieus.net and .com are registered; owner access unresolved. halieus.uk was displayed in the owner's Cloudflare cart at USD 5.30 initial and renewal; no purchase. Parent domain ownership does not imply every subdomain exists. Keep both legacy routes.

## 2. IP, ports and transport
IP addresses identify network interfaces; ports distinguish transport endpoints. TCP provides a reliable ordered byte stream; UDP provides datagrams without built-in delivery guarantees; QUIC builds reliable encrypted streams on UDP. HTTP is an application protocol; HTTPS uses TLS to protect traffic. WebSocket upgrades an HTTP connection (commonly HTTP/1.1) to bidirectional messaging; Socket.IO adds its own protocol, polling and reconnection.
HGR source: public HTTPS 443, HTTP 80 redirect, Nginx to local upstream 3000; bind/firewall not live-verified. SSH 22 is administration, not a player dependency. Proposed cloudflared uses outbound 7844 TCP or UDP. A tunnel is not proof of anonymity, security, or availability.
```mermaid
flowchart LR
  P[Players] --> E[Cloudflare edge]
  O[Oracle connector] -->|Outbound 7844| E
  O --> H[HGR local routing]
  O --> S[Separate study routing]
```

## 3. OCI network layers
VCN is a logical network; a subnet divides address ranges; VNIC connects an instance; route table selects next hop; internet gateway enables a public route. Security lists apply at subnet scope; NSGs apply to selected VNICs. Applicable allow rules combine; stateful flows track return traffic, stateless rules require explicit reciprocal allowance. OS firewall is another boundary. Verify both OCI and OS layers.
```mermaid
flowchart TD
  I[Internet] --> G[Gateway]
  G --> R[Route table]
  R --> N[Subnet and VNIC]
  L[Security list] -.rules.-> N
  S[NSG] -.rules.-> N
  N --> F[OS firewall]
  F --> A[Application]
```
Illustrative only. Actual VCN, NSGs, routes, shape, resource capacity and listener binds await authenticated audit.

## 4. Reverse proxy, CDN and security
A reverse proxy accepts a request for an origin and forwards it. A CDN caches eligible content near clients. WAF evaluates application requests; firewall controls network traffic. TLS must be validated across relevant hops, not just browser-to-edge. A proxy can change apparent client IP and scheme: validate peer identity and overwrite untrusted forwarding headers. Never rely on CORS alone for authorization or CSRF protection. Host-only cookies do not transfer across origins; SameSite is a site rather than origin concept. Service workers, local storage and push subscriptions are origin-specific. Keep private APIs, health, maintenance, Control and polling out of shared cache. Prefer explicit allowed hostnames and test internal route isolation.
HGR source has one-hop Express proxy trust, explicit CORS origins, host-only session cookie, an existing canonical origin, and origin-specific PWA scopes. A private-route trust-boundary concern is under review; no live exploit test or confirmation. Preserve Control bridge allowlists.

## 5. Continuity, staging and rollback
Blast radius = scope affected by a failure. One parent registration can serve multiple independent apps; shared registrar, edge and host remain common failure domains. Use separate service users/data/secret scopes, host-only cookies and independent deploy/rollback. Maintain both Dynu routes until replacement acceptance; do not close shared ingress.
```mermaid
flowchart LR
  A[Local synthetic lab] --> B[Real isolated HGR fixture]
  B --> C[Approved staging tunnel]
  C --> D[Acceptance and rollback rehearsal]
  D --> E[Separately approved cutover]
```
Use synthetic data and disposable accounts. Verify HTTP, TLS, real Socket.IO polling/upgrades and reconnect, account/permission enforcement, negative origin and private route tests, PWA/push and Control, before/after measurements. Temporary navigation redirects only after acceptance; retain legacy APIs and deep links, do not send credentials in URLs. Rollback restores prior DNS/proxy/tunnel/firewall/unit config and verifies both legacy services and exact release identity. DNS caches may delay restoration.
Part 46.29: local synthetic HTTP policy model ran 14/14 tests. A second lab ran 18/18 checks with real isolated Nginx, trusted local TLS, WebSocket echo and two synthetic upstreams, including forwarded-header sanitisation and route rollback. Neither lab tests the actual HGR application, Socket.IO or Cloudflare. No live modification or purchase. Lagz offline.

## 6. Revision
1. What does a registrar do that a DNS provider does not?
2. Why can a domain change require sign-in again without deleting an account?
3. Why inspect both security lists and NSGs?
4. Why should a reverse proxy not trust arbitrary forwarded headers?
5. What is the difference between application rollback and network rollback?
Assessment 001: prior chat reported 3/3 correct; answers recorded in infrastructure register, reasoning not separately assessed. These revision prompts remain unmarked.

References: https://developers.cloudflare.com/dns/ ; https://developers.cloudflare.com/network/websockets/ ; https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/tunnel-with-firewall/ ; https://docs.oracle.com/en-us/iaas/Content/Network/Concepts/securityrules.htm ; HGR docs/DEPLOYMENT.md and deploy/oracle templates. Future chapters: diagnostics, performance baselines, actual OCI topology and recovery exercises.

## 7. Proxy trust and evidence (Part 46.30)
An upstream sees its immediate transport peer; a reverse proxy creates a separate connection. A loopback peer does not authenticate the original caller. Isolate private operations at ingress and independently authenticate them at the application boundary. CORS is not authorization; same-site sibling origins are not necessarily trusted. Validate host, scheme and client addresses from trusted proxies.

```mermaid
flowchart LR
  C[Client] --> P[Reverse proxy: public policy]
  P --> U[Upstream: immediate peer]
```
24/24 exact source-component checks and 5/5 inert local Nginx fixture checks passed. The latter reproduced immediate-peer ambiguity and verified ingress isolation in the fixture. This is not full HGR, Socket.IO or live security acceptance. At Part 46.30 the complete checkout and dependencies were unavailable and Lagz was offline; Part 46.31 recovered development access. Actual OCI configuration remains unverified. Both legacy public websites reachable on read-only recheck. No production changes or purchase.

Review: Why is loopback not proof of caller identity? How do component, fixture and end-to-end tests differ? Why independently protect private operations at multiple layers?

## 8. Authentication at the boundary (Part 46.31)
Authentication establishes caller identity; authorisation determines which operations are allowed. Sensitive deployment operations need independent access controls, even when reached over a local transport. Fail closed: absent, invalid or inaccessible credentials must deny privileged actions. Stage provisioning and rollback so legitimate administration remains available.

```mermaid
flowchart LR
  C[Public client] --> P[Public ingress policy] --> A[Player-facing services]
  D[Local deployer] --> B[Independent authentication] --> M[Approved operation]
```
Development access restored. Exact 4.9.3 baseline, three existing integration suites passed before and after local candidate, plus 16/16 new real HGR checks through loopback test proxy: account setup, cookie flags, Socket.IO polling and WebSocket, game creation and access protection. Simulated HTTPS metadata is not TLS validation. Typecheck, installer syntax and npm audit passed. Candidate local only; production, actual OCI and Cloudflare acceptance remain pending. No purchase or production change.

Review: How does authentication differ from authorisation? What does fail closed mean? Why does a simulated proxy test not establish Cloudflare compatibility?

## 9. TLS, transport upgrade and rollback (Part 46.32)
TLS authenticates the endpoint and protects data in transit when certificates are verified. A reverse proxy can terminate TLS and open a separate upstream connection. Trusting a local test certificate in one process does not mean trusting arbitrary certificates or changing the system trust store. Engine.IO can start with HTTP polling then upgrade to WebSocket; a reconnect is a separate application recovery operation.

```mermaid
flowchart LR
  C[Client] -->|Verified HTTPS or WSS| P[TLS proxy]
  P -->|Separate loopback HTTP| H[HGR application]
```
The actual HGR integration suite passed through an isolated HTTPS proxy, including untrusted-certificate rejection, real transport upgrade and multiplayer recovery. A separate lifecycle rehearsal passed 12/12 checks, including preserving a disposable owner session across candidate activation and baseline restoration. Linux preflight fixture passed 8/8 checks. These are local results, not full installer, network or Cloudflare acceptance. A rollback must separately account for application, configuration, network and durable data. Oracle SSH authentication was denied; both legacy public routes still returned HTTP 200. No production change or purchase.

Review: Why is TLS termination different from end-to-end TLS? How does a transport upgrade differ from reconnecting to a game? Why does successful application rollback not prove network rollback?

## 10. Configuration validation and deployment transition (Part 46.33)
A configuration syntax check identifies invalid directives before a reload; it does not prove correct routing. A reload can activate new configuration while old workers drain. Preserve the exact previous configuration, verify health and each independent service after activation, and rehearse restoring the known-good configuration. Separate application, network, configuration and data rollback; test interrupted deployment without touching production.

```mermaid
flowchart LR
  A[Known-good configuration] --> B[Validate candidate]
  B -->|Valid| C[Isolated reload]
  B -->|Invalid| A
  C --> D[Verify both services]
  D -->|Failure| E[Restore previous configuration]
  E --> A
```
Part 46.33: actual Nginx on Windows passed real HGR TLS multiplayer integration, transport upgrade and recovery plus 5/5 access-boundary checks. Linux Nginx with synthetic independent upstreams passed 12/12 configuration rollback assertions; isolated Bash deployment guard passed 9/9 cases using mocked external actions. The full Linux HGR installer was not run. Platform and fixture results are not production acceptance. Oracle SSH authentication remains denied; both legacy public routes returned HTTP 200. No purchase or production change.

Review: Why is a syntax check insufficient to prove working routing? Why verify both services after a shared-proxy reload? What distinguishes an installer guard fixture from a complete installer rehearsal?

## 11. Host access, control plane and recovery (Part 46.34)
SSH authorises access to a particular operating system, not necessarily access to the cloud provider's control plane. The host can show running services, local listening interfaces, disk/memory and certificate state; VCN routing, security lists and NSGs require separate authorised cloud inventory. A listening socket does not establish external reachability. Never infer a complete firewall policy from one tool's status.

```mermaid
flowchart TD
  A[Cloud control plane: separate authorisation] --> B[VCN, subnet and network policy]
  B --> C[Compute host: SSH authorisation]
  C --> D[OS network and service configuration]
  D --> E[Application and persistent data]
```
Part 46.34: authorised host inventory recovered and both legacy services verified by public HTTPS. Installed configuration identity must be reconciled before replacement. In the isolated Linux recovery lab, actual systemd-analyze checked an adapted inert unit; 20/20 file recovery assertions passed. File recovery does not prove a service manager restart or full deployment. Preserve actual previous bytes, metadata, data and health evidence; restore all relevant layers and verify independently. Candidate regression checks passed on Lagz; OCI control-plane inspection, complete Linux installation and production approval remain pending. No production changes or purchase.

Review: Why does SSH access not imply cloud console authorisation? Why does a listening socket not prove public reachability? Why preserve the installed unit rather than rely on a repository template?

## 12. Transactional recovery (Part 46.35)
A deployment transaction records the known-good state before changes. A persisted recovery journal helps determine whether an interrupted activation needs restoration. A hash difference alone does not prove a semantic difference: compare the actual directives and normalised text, while preserving the original installed bytes.

```mermaid
flowchart LR
  A[Snapshot baseline] --> B[Activate candidate] --> C[Verify health and identity]
  C -->|Pass| D[Accept]
  C -->|Failure| E[Restore baseline]
  B -->|Interruption| E
  E --> F[Verify restored state]
```
Part 46.35: all 17 installed service-unit directives and normalised text matched the repository template. Both legacy routes remained reachable and production identity unchanged. A separate Linux transaction prototype passed 17/17 tests, including abrupt child-process exits, restoring baseline application directory, configuration bytes and modes, and preserving disposable data. Service commands and health were simulated. Full installer integration, actual service manager, ownership/ACLs, concurrency, interrupted atomic writes and power-loss behaviour remain unverified. No production changes or purchase.

Review: Why can equivalent configuration files have different hashes? What should a journal record before activation? Why verify health before declaring recovery complete?

## 13. Filesystem metadata and locking (Part 46.36)
Recovery must restore not only file bytes but relevant owner, group, mode and extended attributes, including applicable ACLs. A cooperative lock prevents participating installers from acting on the same installation concurrently. Atomic file replacement reduces partial-write risk; process interruption tests do not establish power-loss durability.

```mermaid
flowchart TD
  A[Acquire lock and verify gates] --> B[Snapshot bytes and metadata]
  B --> C[Stage and replace]
  C --> D[Verify identity]
  D -->|Pass| E[Accept]
  D -->|Failure| F[Restore and verify]
```
Part 46.36: isolated installer-phase adapter passed 21/21 new tests and 17/17 retained recovery tests. Exact HGR idle checker reused; fixture identity checks, ownership, POSIX ACL, extended attributes, competing process and interrupted atomic replacement exercised. Service controls and health responses simulated, actual installer unchanged. Oracle host read-only health and both legacy routes verified. Actual systemd/installer, snapshot preparation interruption, power-loss and OCI control-plane inventory remain unverified. No production change or purchase.

Review: Why must rollback restore ownership and permissions as well as bytes? What does a cooperative lock protect against? Why can atomic replacement tests not prove power-loss recovery?

## 14. Interrupted snapshots and recovery (Part 46.37)
A recovery journal is useful only when it records a complete snapshot. Stage snapshot bytes and metadata before publishing the completed journal. An interrupted preparation must not authorise deployment. Recovery can also be interrupted; repeat recovery and verify baseline identity rather than assume it completed.

```mermaid
flowchart TD
 A[Prepare snapshot] --> B[Publish completed journal]
 B --> C[Activate and verify]
 C -->|Pass| D[Accept]
 C -->|Failure or interruption| E[Restore baseline]
 E --> F[Verify restored identity]
```
Part 46.37: actual Bash installer gate and identity sections were byte-matched and reused in the isolated activation harness. 25/25 new and 38/38 retained tests passed, including eight snapshot and seven recovery abrupt child-process exit cases and metadata restoration. Service operations and health inputs remained fixtures. Complete installer, real systemd, Linux application deployment and power-loss behavior remain unverified. Both legacy routes HTTP 200; no production modification or purchase.

Review: Why publish only complete snapshots? Why must recovery tolerate interruption? How does process termination differ from power loss?

## 15. Installer rehearsal and acceptance (Part 46.38)
An installer rehearsal exercises workflow and failure paths against controlled inputs. A release build and package check validate the artifact. Neither alone establishes real operating-system service acceptance.

```mermaid
flowchart TD
 A[Private installer rehearsal] --> B[85 laboratory cases passed]
 C[Actual candidate build and package] --> D[687 integrity inputs verified]
 B --> E[Real Linux service and OCI acceptance pending]
 D --> E
```
Part 46.38: 22/22 new and 63/63 retained routine-update fixture cases passed. The independent actual candidate package built and re-extracted successfully and verified all 687 integrity inputs. A refined private-path check found no prohibited runtime-record or credential paths; not a full secret audit. Linux service manager offline and cgroup mount read-only. Service operations and build commands were inert in the installer rehearsal, first-install/legacy import excluded. Real systemd acceptance, OCI inventory and production approval remain outstanding. Both legacy public routes returned HTTP 200; no production modification or purchase.

Review: How does package integrity differ from service acceptance? Why rehearse failure paths before deployment? Why does a simulated restart not establish systemd compatibility?
