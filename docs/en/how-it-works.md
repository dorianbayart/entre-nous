# How it works
[Français](../fonctionnement.md)

Entre Nous connects one person's devices: what you copy on one, you paste on another. Everything
is encrypted on the sending device and decrypted on the receiving one; in between, a **relay
server** passes along data it can't read, or the devices exchange the content **directly** when
they're on the same network.

- [The building blocks](#the-building-blocks)
- [Sending through the relay server](#sending-through-the-relay-server)
- [Local mode: direct on the same network](#local-mode-direct-on-the-same-network)
- [Pairing a device](#pairing-a-device)
- [Removing a device](#removing-a-device)
- [History, expiry, note](#history-expiry-note)
- [Relay protocol](#relay-protocol)

Security (algorithms, keys, what the server sees) is covered in detail on [the Security page](security.md).

## The building blocks

```mermaid
flowchart LR
  subgraph Appareils["Your devices (one group)"]
    Mac["Mac app<br/>Swift + WKWebView"]
    Android["Android app<br/>Capacitor"]
    Desk["Linux / Windows app<br/>Tauri"]
    PWA["Web app (PWA)<br/>iPhone, browsers"]
  end
  subgraph Serveur["Relay server (one Docker container)"]
    Proxy["TLS reverse proxy<br/>(Traefik, Caddy, nginx)"]
    Node["Node.js<br/>HTTP + WebSocket /ws"]
    Redis[("Redis<br/>in RAM")]
    Proxy --> Node --> Redis
  end
  Mac <-- "Encrypted WebSocket (TLS)<br/>content already encrypted" --> Proxy
  Android <--> Proxy
  Desk <--> Proxy
  PWA <--> Proxy
  Mac <-. "Direct WebRTC<br/>(same network)" .-> Android
```

- **A single core** (`web/src/core/`, TypeScript, no DOM): cryptography, protocol, groups,
  transfers. It runs in the browser, in the apps (which ship the same interface) and in Node
  for the tests.
- **The native apps** add what a browser can't do:

  | | Key storage | Clipboard | Extras |
  |---|---|---|---|
  | Mac | Keychain (a single entry) | watched, written without a tap | menu bar icon, drag and drop onto the icon, notifications |
  | Linux, Windows | encrypted file, key in the system keyring | watched, written without a tap | system tray icon, notifications |
  | Android | encrypted with a Keystore key | written without a tap | "Share → Entre Nous", invitation links |
  | Web app | the browser's IndexedDB | "Send clipboard" button, Ctrl+V | nothing to install |

- **The relay** is deliberately simple: it stores encrypted chunks in memory, notifies the
  connected devices, and deletes everything when it expires. It also serves the home page, the
  web app and the downloadable apps.

## Sending through the relay server

This is the default path: it works everywhere (4G, hotel Wi-Fi, corporate network), without
opening any port on your router, and the receiving device can be off when you send.

```mermaid
sequenceDiagram
  autonumber
  participant M as Mac (sends)
  participant R as Relay server
  participant P as Phone (receives)
  Note over M: Cmd+C: the Mac reads the clipboard
  Note over M: random key for the item<br/>content split into 1 MiB chunks, each one encrypted<br/>key wrapped for each device in the group
  M->>R: item.create (signed announcement, encrypted header, envelopes)
  R-->>P: “item” event (the item appears, with its progress)
  loop each chunk
    M->>R: encrypted chunk (second connection, reserved for files)
    R-->>P: “progress” event
  end
  M->>R: item.commit (upload complete)
  P->>R: chunk.get (when copying, or right away on Mac and Android)
  R->>P: encrypted chunks
  Note over P: opens its envelope, decrypts the chunks<br/>and writes the clipboard
```

- **An item** = an announcement signed by the sender, an encrypted header (type, name, size,
  short text, and the preview: thumbnail, size in pixels, the length of a video or an audio file, a PDF's first page and number of pages, the start of a text),
  one envelope per device, and the content's chunks.
- **Previews**: the chunks can be read in any order. So a video or an audio file plays while it arrives: the
  device decrypts only the chunks the player needs (an MP4's index, often at the end, then the
  rest), keeps a few in memory and fetches the next ones ahead; jumping ahead goes straight
  to the right chunk (for an MP3, from its table of contents or its bitrate; for Opus or FLAC, from the position written
  in the file). A PDF reads its table (often at the end
  of the file), then the chunks of the pages shown. A text reads only its first one.
- **During the upload**, the item is already visible everywhere, and the upload's progress shows
  above the history; a device can start downloading before the end, following the upload as it
  goes (its progress shows in the item). Copying, however, waits for the upload to finish.
- **Connection drop** (sleep, network): the upload resumes with the missing chunks as soon as the
  connection is back, as long as the app stays open and the item hasn't expired.
- **Offline device**: the item waits for it on the relay until it expires (24 h by default); the
  device sees it when the app is opened. The same goes for the automatically shared clipboard:
  each copy is sent right away, even when no other device is connected.

## Local mode: direct on the same network

When two devices in the group are on the same network, content goes **straight from one to the
other** over WebRTC. There's nothing to set up. The sender uploads the encrypted chunks to the relay
**at the same time**, for the devices that are absent or on another network: the direct link makes
receiving faster, it doesn't avoid the copy on the relay.

![On the same Wi-Fi, content goes direct; elsewhere, through the relay, always encrypted](../images/reseau-en.svg)

```mermaid
sequenceDiagram
  autonumber
  participant P as Phone
  participant R as Relay server
  participant M as Mac
  Note over P,M: same Wi-Fi
  M->>R: item.create (the announcement always goes through the relay)
  R-->>P: “item” event
  Note over P: immediately prepares a direct link
  P->>R: signal (WebRTC offer, encrypted with the group key)
  R-->>M: signal
  M->>R: signal (answer + local addresses)
  R-->>P: signal
  P-)M: WebRTC data channel (local addresses only)
  P->>M: request for chunk n
  M->>P: chunk n (the same encrypted chunk as on the relay)
  Note over P: same decryption as through the relay
```

- **No STUN or TURN server**: only local network addresses are exchanged, so the link can only
  be made locally, never through a third party or across the internet.
- **The relay puts the devices in touch**: it passes along the messages that let them find each other (encrypted,
  never stored) and keeps the history and the group's state. It's still needed in local mode,
  at least for the announcements.
- **What goes over the link**: exactly the same encrypted chunks as on the relay, served by the
  device that sent the item (it keeps them in memory as long as it's open).
- **If the link fails** (different network, guest Wi-Fi that isolates devices, firewall), the
  relay silently takes over. A download starts through the relay and switches to direct as soon
  as the link is ready.
- **Throughput**: up to 20–30 MB/s between two computers, 7–10 MB/s from a phone on Wi-Fi to a
  Mac (measured in November 2026), versus your router's upload speed through the relay.

### Local network only

A group setting so that **content doesn't leave the local network**, text included. The encrypted
announcement (name, type, size) and the shared note still go through the relay:

```mermaid
flowchart LR
  M["Mac<br/>(keeps the content)"] -- "encrypted announcement only<br/>(no content, no thumbnail)" --> R["Relay server"]
  R -- announcement --> P["Phone, same network"]
  R -- announcement --> T["Tablet, elsewhere"]
  M == "content, direct (WebRTC)" ==> P
  T -. "“Only available while ‘Mac’ is connected to the same network”" .- T
```

- The relay receives **no chunk** of the content: only the encrypted announcement.
- An item is only available while its sender is open on the same network; elsewhere, it's shown
  as unavailable, with no buttons.
- Once the setting is turned off, the sender can hand a local item over to the server, manually,
  with "Send to server". It's never automatic: some content must never leave the network.

## Pairing a device

```mermaid
sequenceDiagram
  autonumber
  participant A as Device in the group
  participant R as Relay server
  participant B as New device
  Note over A: “Invite a device”:<br/>random invitation secret (256 bits)
  A->>A: QR code https://relay/app/#p=secret
  Note over B: scans the QR code<br/>(the #p=… fragment is never sent to the server)
  A->>R: pair.join (channel derived from the secret)
  B->>R: pair.join (same channel)
  B->>R: pair.send (its profile: name, public key,<br/>encrypted with a key derived from the secret)
  R-->>A: forwarded
  A->>R: pair.send (group secret and state, encrypted the same way)
  R-->>B: forwarded
  Note over A,B: B is a member: it publishes its prekey<br/>and joins the group's room
```

- An invitation is valid for **15 minutes, for a single device**. Any member can invite.
- No account: a group is nothing more than a secret shared by its devices. A device can belong
  to several independent groups.
- On iPhone, an invitation opened in Safari first offers to add the web app to the Home Screen
  (its storage is separate from Safari's, so you then scan from the app), or to go on in Safari
  without installing it.

## Removing a device

```mermaid
sequenceDiagram
  autonumber
  participant A as Removing device
  participant R as Relay server
  participant B as Remaining devices
  participant X as Removed device
  Note over A: new group secret
  A->>R: items.move (the history moves to the new room)
  A->>R: “rotation” item (new secret, wrapped<br/>for the remaining devices only)
  R-->>B: rotation
  Note over B: switch to the new room, keep the history
  A->>R: room.purge (the old room keeps only the rotation)
  X->>R: reconnects to the old room
  Note over X: can't open the rotation:<br/>removes itself from the group
```

- The remaining devices **keep the history**; the removed device can no longer read anything sent
  afterwards, nor the history (moved out of its reach).
- A group reduced to a single device is dissolved.
- A device that was off during a rotation doesn't receive the new secret: it has to be paired
  again.

## History, expiry, note

- **Shared history**: each item stays available on every device until it expires; any device
  can copy it, save it, or delete it for everyone.
- **Group settings** (any member can change them): retention time (10 min, 1 h, 24 h by
  default, 7 or 30 days, capped by the server), history size (1, 10 by default or unlimited, capped by the server), maximum size for
  automatic sharing, local network only.
- **Expiry**: the relay deletes an item at the set time, and it disappears from the local
  history at that very second. Files received by the desktop apps are deleted at the same moment.
- **Live note**: a text field synced as you type, encrypted like everything else. "Send" turns
  it into a history item, leaving the note in place.
- **Read receipts**: once an item has fully reached a device, then when the person opens,
  copies or saves it, that device sends a receipt to the relay (`item.ack`). It is encrypted
  with the item's key: only the devices that can read the item can read it. The relay keeps it
  with the item (it expires and changes room with it) and passes it on to the group (`ack`
  event). A receipt made offline is sent at the next connection. "All" means the devices the
  item was encrypted for, but its sender, as long as they are still in the group: every device
  shows the same ticks.
- **Pins**: pinning or unpinning an item sends its state to the relay (`item.pin`), encrypted
  with the item's key and the same size either way: the relay can't tell which items are
  pinned. It keeps it with the item and passes it on to the group (`pin` event); the latest
  change wins.
- **History size**: the devices enforce it, since only they know what is pinned. Every device
  online deletes the unpinned items beyond the N latest, at each new item and when it connects;
  an item sent through a file request while no device is online is deleted at the next
  connection.
- **Limits the relay enforces**, whatever the apps do, set on each server (by default, those of the
  free version):
  - the retention time (`MAX_TTL`);
  - the space of each group (`MAX_GROUP_STORAGE`): the announced size is reserved as soon as the item
    is created, then the bytes received are counted. Headers, the note, share links and file requests
    count too, and deleted content counts as long as a link keeps it. Beyond that, the relay answers
    `full`; a 1 MB margin lets texts and key changes through;
  - the number of items: `MAX_ITEMS` + `MAX_PINS`, pinned ones included. The relay can't tell what is
    pinned, but it knows which items never were: the oldest of those are deleted first.
- **Number of pins** (`MAX_PINS`): enforced by the devices, within the total number of items above.

## Share links

A share link opens an item of the history to someone outside the group, in a browser, with no
account (`https://<relay>/s/#<secret>`).

1. The device that creates the link draws a secret; it sends the relay the identifier derived from
   it, the item's encrypted header and the item's key sealed with the secret (`share.create`).
2. The `/s/` page reads the secret after the `#`, asks for the link (`share.open`), opens the key,
   then reads the chunks on demand (`share.chunk`): a video plays while it downloads, as in the app.
3. The relay keeps the chunks as long as the item or one of its links exists. An item deleted from
   the group, or expired, stays readable through its links until they end; its links follow it when
   the history moves to another room (a device removed).

The link only exists on the device that created it, with the second secret that changes its
lifetime (`share.expire`) or deletes it (`share.delete`).

## File requests

A file request lets someone outside the group send files to the group, from a browser, with no
account (`https://<relay>/r/#<secret>`).

1. The device that creates the request draws a secret and a key pair (X-Wing, like the devices'
   prekeys). The private key goes into the group's encrypted state: every device can open what
   arrives, and manage the request. It sends the relay the identifier derived from the secret, and
   the public key with the message, sealed with the secret (`drop.create`).
2. The `/r/` page reads the secret after the `#`, opens the request (`drop.open`), then, for each
   pick of files, makes the previews, encrypts the content with a random key and encrypts that key
   for the request's public key (`drop.item`, `chunk.put`, `drop.commit`). Several files picked at
   once make a folder.
3. The relay puts the item in the group's room, with the group's retention; the devices receive it
   like the others. The request follows the group when the history moves to
   another room (a device removed).

Any device of the group changes the lifetime or the message (`drop.update`) or deletes the request
(`drop.delete`).

## Relay protocol

WebSocket on `/ws`. JSON requests `{ rid, op, … }`, responses `{ rid, ok, … }`, events
`{ ev, … }`; chunks travel as binary frames. A device opens one connection for messages and a
second one, reserved for chunks, so that a large upload never holds up anything else.

| Operations | Purpose |
|---|---|
| `hello` | joins a room (opaque identifier derived from the group secret) |
| `state.put`, `prekey.put` | group state (encrypted, versioned), devices' public prekeys |
| `item.create`, `chunk.put`, `chunk.have`, `item.commit`, `chunk.get` | sending and reading an item |
| `item.delete`, `items.clear`, `items.shorten` | deletion, shortened retention (`items.trim` stays for older versions) |
| `note.put` | live note (latest version only) |
| `item.ack` | receipt of an item (encrypted), kept with it |
| `item.pin` | whether an item is pinned (encrypted), kept with it |
| `item.publish` | a local item sent to the server |
| `signal` | WebRTC connection setup (forwarded, never stored) |
| `items.move`, `room.purge`, `room.delete` | removing a device, dissolving a group |
| `pair.join`, `pair.send`, `pair.leave` | temporary pairing channel |
| `share.create`, `share.expire`, `share.delete` | share link: creation, lifetime, deletion (by its creator) |
| `share.open`, `share.chunk` | opening a link and reading its chunks, without a room |
| `drop.create`, `drop.update`, `drop.delete` | file request: creation, lifetime and message, deletion (by a device of the group) |
| `drop.open`, `drop.item`, `chunk.put`, `drop.have`, `drop.commit` | a request's page: sending an item to the group, without a room |

Events: `item`, `progress`, `ack`, `presence`, `state`, `prekey`, `note`, `deleted`, `refresh`,
`gone`, `signal`, `pair`, `pair.peer`.

Limits: 200 requests/s per connection, 32 connections per IP address, 1 MiB chunks.
The relay never logs content or room identifiers.
