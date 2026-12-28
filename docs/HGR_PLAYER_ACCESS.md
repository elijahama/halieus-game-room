# Player access

## Owner guide

In **Owner settings → Invites**, open **Starting access** before generating a single-use invite. Choose a preset, then change any switch. **On** lets a player use that feature when the ordinary game rules allow it. The invite saves the choices on the server and applies them when the player registers. A new invitation starts with full access again.

In **Owner settings → Players**, open **Player access** beneath a player, adjust the switches, then choose **Save access**. **Discard changes** restores the saved choices. **Full access** followed by **Save access** removes all limits. A player can see their own limits in **Profile**.

| Preset | Initial settings |
| --- | --- |
| Full access | All normally available player features |
| Play only | Create, join and spectate across games. Communication, history, tournaments, Guilds, feedback and Couch pairing are off. |
| Watch only | Spectate allowed games. Starting and joining rooms and other optional features are off. |

### What the switches cover

- Room actions control hosting, joining, spectating and new Couch pairing. A game switch covers new room entry and viewing for that title. Tic-Tac-Toe remains a gated Couch pilot.
- Communication controls sending room chat, Guild messages, friend requests and game invitations or requests. The friend switch also covers accepting requests. Players can still decline a friend request or remove a contact. Disabling sending does not hide incoming messages.
- Guild access covers the Guild routes. Both tournament formats require tournament and Mega Board access. Guild fixtures also require Guild access.
- History covers stored game replays, reports from history and the ranked match list. Personal statistics, already downloaded files and end-of-game reports are separate. Feedback controls new submissions.

### Boundaries

If Tournament Mode or Mega Board access is off, open **Profile**, expand **Limited account** and select **Check my Solo entries**. Only your own open registrations appear. Choose **Withdraw** and confirm to leave before seeding. Cancelling the prompt keeps your place. If another tab switches accounts, reopen Profile before trying again. If the host seeds the bracket while the prompt is open, the entry stays in the bracket. The list contains no other players or match records. This action cannot cancel a tournament you host, withdraw from a seeded fixture or restore permission to enter.

For Ayo, Spar, Blackjack, Poker, WHOT, Ludo, Cheat, Dominoes, Hidden Dictator, Word Board, Anagrams Race, Word Game and Password, sign in to the original account on the device holding the saved seat. The server checks the account and the saved token. A second tab can recover the same seat. It cannot claim an extra one. An existing guest seat still uses its token.

Limits follow a signed-in player account. They do not identify a person playing as a guest or under another account. Existing matches, recovery, withdrawal and sign-out remain available. Restricting an account will not eject a player, close a room or erase data. Finish active fixtures before revoking access to tournament management.

Only the owner can set limits. Owner and administrator accounts cannot be limited. Remove player limits before promoting an account. Existing accounts and invitations without limits retain normal access. The server checks new requests and socket actions against the current saved policy. Open screens refresh on the existing 20-second heartbeat while connected. Server checks still apply if a browser has stale controls.

### Verification

Run `npm run test:accounts:rejections` for account registration, permissions, direct requests, ongoing socket changes and persisted limits. Run `npm run test:browser:account-workspace` for invite and player switches, keyboard use, role visibility and responsive layout. Run `npm run test:tournaments:independent-nav` for tournament navigation, draft separation, membership refresh and board access.
