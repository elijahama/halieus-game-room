# Halieus Game Room 4.9.2

## Replay and report update · 12 December 2026

### For players

- From Mega Board history, participants can revisit turns and highlights and download a report in text or JSON. A partial replay is labelled. Older games cannot recover events they never recorded.
- Mega Board keeps the purchase decision open through eligible property sales. Compact boards fit longer property names and multiple pieces more reliably.
- Poker has clearer turn and seat controls on small screens. Ayo preserves seeds during long relays. WHOT shows shared results and keeps restart in reach when resizing with reduced motion. Blackjack protects private totals and Hidden Dictator recovers unfinished votes.
- Control gives owners more detail on update progress, availability and the outcome of an operation. Scheduled reopening respects the current maintenance window.

### Rules and privacy

The recent 240 replay checkpoints can be supplemented by up to 1,024 earlier checkpoints, limited to 512 KiB in total and 8 KiB per earlier frame. Identical states can be combined. Public playback excludes private decks, chat and recovery keys. Only an authorised game save can restore play.

Solo and Guild results retain separate board receipts. Beta scoring rules and Couch pilot restrictions stay in place. The update keeps the existing launcher artwork and game data. It includes the Engine.IO, ws and qs dependency repairs recorded in the [recovery register](HGR_RECOVERY_REGISTER.md).

### Release and installation

[Review #301](https://github.com/elijahama/halieus-game-room/pull/301) records the source and validation evidence. Control requires a newer version, a matching fingerprint on main and a successful release identity workflow for the corresponding source. The published RELEASE.json is authoritative if packaging regenerates the identity.

Publication allows Control to offer an update. Installation requires separate authorisation, a safe pause in play, a protected backup of durable data and a recoverable previous application. Follow the [deployment procedure](DEPLOYMENT.md) and [release checks](HGR_RELEASE_REVIEWS.md). Record health, fingerprint and restoration evidence independently.

Physical Android alerts, touch layouts, longer replay coverage, human finals and pilot recovery remain open for acceptance. The [milestones](HGR_DELIVERY_BATCHES_AND_TOURNAMENT_ROADMAP.md) remain unchanged.
