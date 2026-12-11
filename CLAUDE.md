# Pivot traffic simulator

An interactive, step-through animation that shows how traffic moves through tunnels and port forwards when pivoting: SSH `-L`, `-D` (SOCKS) and `-R`, plus Meterpreter autoroute with `socks_proxy`, `portfwd` and `portfwd -R`. It is dressed as a pixel-art RPG, "Pivot Quest". A hooded operator narrates each step from a dialog box. Envelope packets travel between three sprite hosts on a tiled world map. Alongside, an event log and a live table of TCP connections show who listens, who dials, and what each receiver sees.

It is a static site, hosted on GitHub Pages, with no build step.

## Example lab

| Host | Role | Addresses |
|---|---|---|
| kali | attacker | 203.0.113.10 |
| jump01 | dual-homed pivot | eth0 198.51.100.20, eth1 10.40.10.5 |
| ws01 | internal Windows target | 10.40.10.30 |

The internal network is 10.40.8.0/22, which the attacker cannot route to. The reachable side uses the RFC 5737 documentation ranges. Keep new scenes on this same lab so the scenes stay comparable.

## Code layout

There is no framework and no build step. The files load as classic `defer` scripts, not ES modules, so opening `index.html` straight from disk (`file://`) still works.

- `index.html`: the markup and the `<script>` tags. The order of the scene tags is the order of the tabs. The markup covers:
  - the header: the logo and the quest board (`#tabs`), side by side from 1200 px. The engine fills the board with one row per scene group (`g`), its buttons in equal columns.
  - the game window, which keeps the map, the narration, the command and the controls in view together:
    - the window bar, with the sim clock
    - the world map: the SVG floor pattern and its empty layers. It never grows past its design height (480 px); the floor tiles run past the viewBox, so a letterboxed map still shows floor around it.
    - the operator's dialog box: the portrait beside the step label and heading, then the text, then the terminal. The terminal is always there, with a title bar holding Copy; a step without a command says so.
    - the control bar: previous, Play, next, the step buttons, and Replay at the far end
  - From 1400 px the page widens to 1640 px, and the operator panel sits to the right of the map (at most 1000 px wide), with the control bar across both. Below that, the panel sits under the map. The target is a 1920×1080 screen showing the whole game window without scrolling.
  - the connection and event tables
  - the compendium
- `styles.css`: all styles. The page is light only: every colour is a plain token on `:root`, in a muted parchment palette.
- `engine.js`: the sprite ticker, the geometry, the world drawing, the router, the validator, the animation and the dialog box.
- `assets/sprites/<component>/<anim>/NN.png`: the sprite frames, at 320 px. Each animation has four frames; the character's `face_right` pose has one.
- `scenes/<id>.js`: one scene per file. Each file registers itself with `(window.PIVOT_SCENES ||= []).push({...})`.

To add a scene, add `scenes/<id>.js` and a `<script>` tag before `engine.js`.

### Scenes

Each scene has these fields:

- `id`: the URL hash
- `g`: the tab group
- `tab`, `title`, `key`: display text. `key` is at most 140 characters.
- `tl`: the tunnel label. It must fit in the 120 px gap between cards.
- `app`: the event-list Type for `data` flights
- `cmp`: the scene's row in the comparison table, one string per column
- `dimW`: greys out the target
- `chips`: the processes inside each host
- `steps`: the steps of the scene

A chip is one process. It is written as `{h:'A'|'P'|'W', s:slot 0-2, t:process name, sk:second line, l:1 if sk is a listening socket, n:note under the chip}`. When one process has two roles, such as msfconsole running both a handler and `socks_proxy`, give it one chip per role and name both after the process (`msfconsole · handler`).

### Steps

Each step has these fields:

- `h` / `x`: the heading and the explanation (HTML). `x` is at most 240 characters of plain text, so it fits the dialog box.
- `cmd`: the commands, one per line. Each line starts with the prompt of the shell it is typed into: `kali$`, `jump01$`, `msf >`, `meterpreter >` or `C:\>`, then a space. The prompt says where the command runs, so don't add "# on the pivot" comments. The dialog shows the prompts in their own column, and Copy leaves them out. A trailing `# comment` is shown muted.
- `ca`: chips to add
- `la`: rows to add to the connection table, each as `[id, 'tun'|'loc'|'new', from, to, note, [fromChip, toChip]]`. The last element names the two processes at the ends, and every row is drawn as a persistent, numbered wire between them. A `tun` row is drawn as the tunnel: a teal band with a moving centre line, and the `tl` label sits above each cable it rides.
- `blk`: shows the "no route" arc. It carries forward to later steps.
- `rl`: per-chip overrides, `{chipId: {t?, sk?, l?, n?}}`. These carry forward.
- `hl`: chips to highlight
- `f`: packet flights

A flight is written as `{p:[anchors], t:label, k:'tun'|'loc'|'new'|'data', x:1 if dropped, xt:drop text, par:1 to run with the previous flight, y:event type override}`.

Anchors are usually just chip ids, such as `['a1','a2','p1','w1']`. The router inserts the NIC ports between hosts. Name a fixed point only where the path must end or turn somewhere other than a process:

- `Ae`, `Pl`, `Pr`, `We`: the NIC ports. Use these for packets the kernel answers, such as an RST or an ICMP echo.
- `At`, `Wt`: the lane tops, where a "no route" attempt leaves a host
- `xA`, `xW`: points along the "no route" arc

### Engine

- **Sprites.**
  - Any element with `data-spr="<component>/<anim>"` shows that animation, and one ticker (`TICK`, 140 ms) advances them all.
  - `data-still` pins frame 00, and `data-once` plays an animation once and holds its last frame. `setSpr()` changes an element's animation.
  - With reduced motion the ticker never starts, so every sprite rests on frame 00.
- **Geometry.** `HOST`, `NIC`, `SY`, `CY`, `CARD` and `ARC` describe the lab in a 1000×480 viewBox. The chip slots in `SY` are 44 units apart, so a link between two processes on one host has room to show. `drawLab()` draws the cards, device sprites, cables and ports from these constants.
- **Cables and connections.** A cable is the physical link: a thin muted line, with a small hollow port at each NIC. It stays quiet so the connections drawn over it stand out. Each connection is a coloured line with a square where it docks on each process; the tunnel is the bold teal band.
- **`route()` and `expand()`.**
  - Paths to another host leave a chip from its side, run along a lane inside the card to the cable, and go out through the port.
  - Two chips on one host are joined by a short vertical link through the gap between them.
  - Wires and trails sit under the chips. Their ends are trimmed to the chip edges, so packets dock at the process.
  - The receiving chip flashes when a packet arrives or passes through.
  - Device sprites follow the traffic. The host that holds a packet's destination shows `receive`, any other host the packet is inside shows `transmit`, and `dimW` shows the target as `disconnected`.
- **`validate()`.** It runs on load and calls `console.error` in these cases:
  - a flight, `hl`, `rl` or wire uses a chip before it is added;
  - two chips share a slot;
  - a same-host link would cross another chip;
  - a `key` is over 140 characters, or an `x` is over 240;
  - a command line doesn't start with one of the prompts.
- **Rendering.**
  - `stateAt()` builds a step's state by replaying the steps before it.
  - `play()` animates the flights and fills the event list.
  - `render()` redraws everything for the current step.
- **Dialog box.**
  - `fitDialog()` measures every step of the current quest. The text block gets the height of the longest text, so the terminal always starts at the same place, and the terminal is only as tall as its command. The dialog gets the height of the largest step, so the control bar never moves. It runs on every scene change and on resize.
  - The portrait plays `connect_cable` on the step where a `tun` row first appears, `type` on any other step with a `cmd`, and `face_right` otherwise.
  - `say()` types the explanation over a transparent full copy in `#sx`, which keeps the box's size and gives screen readers the whole text.
  - The ▼ button, or a click on the text, finishes the typing; pressing ▼ again goes to the next step.
- **Fonts.**
  - VT323: everything you read, including body text, headings, buttons, tabs, tables, code and every SVG label. Its digits stay clear, which matters for IPs and ports. It has one weight, so `<b>` is drawn as a gold marker stroke.
  - Press Start 2P: only the logo, the panel name tags and the compendium heading, never below 12 px and never in the SVG.
  - SVG labels are measured, so `start()` waits for the fonts, for 2.5 s at most.

## Content rules

- Every explanation describes the mechanism: which process calls connect() or listen(), which socket the bytes cross, and what each receiver sees as the source.
- Keep text short. Each explanation is two or three sentences, and the validator enforces the limits.
- Every claim needs a primary source: man pages, RFCs, and the tools' own docs.
- The References section lists only the core sources, one short line each. Add one only for a new tool.
- Keep the "authorized testing only" note.

## Roadmap

1. Add scenes for:
   - `chisel`: SOCKS over HTTP/WebSocket
   - `socat`: a relay
   - `sshuttle`
   - `ligolo-ng`: a TUN interface, so raw packets such as ICMP and SYN scans do cross the tunnel, unlike every SOCKS technique

   Add a "carries raw IP?" column to the comparison table.
2. Improve the phone layout. The workspace currently scrolls sideways below 780 px.

## Verify

Check every change before you call it done:

1. Open `index.html` in a headless browser. Playwright is the tool for this; install it with `npx playwright install chromium` if it's missing.
2. Serve the repo over HTTP (for example with `python3 -m http.server`), so that a missing sprite shows up as a 404. Then, for every scene id, open `index.html#<id>`, click through to the last step, and screenshot it mid-animation at 1280 px and at 390 px wide.
3. Look at the screenshots. Labels must not overlap the device cards, the panels and tables must not overflow, and the terminal and the control bar must stay put through every step of a quest. At 1920×960 the whole game window must be on screen at load; at 1440×800 and 1536×730 it must fit the screen.
4. Fail on any console error, uncaught page error, or failed or 4xx request. The scene validator reports through `console.error`, so stepping through every step also checks the scene data.
5. Check that these still work:
   - hash routing and arrow-key stepping
   - the ▼ button: the first press finishes the typing, the second goes to the next step
   - Play/Pause and Copy
   - the quest board: one row per scene group, in scene order
   - reduced motion: the text shows at once, and every sprite rests on frame 00
6. Check the type:
   - no element renders in a font other than VT323 or Press Start 2P
   - Press Start 2P appears only on the logo, the name tags and the compendium heading, at 12 px or more

SVG `<filter>` ids and HTML ids share one namespace, so never reuse an id. Shadows use CSS `filter: drop-shadow()`.
