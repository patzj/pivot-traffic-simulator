# Pivot traffic simulator

An interactive, step-through animation that shows how traffic moves through tunnels and port forwards when pivoting: SSH `-L`, `-D` (SOCKS) and `-R`, plus Meterpreter autoroute with `socks_proxy`, `portfwd` and `portfwd -R`. Packets move between three hosts in a network-simulator-style workspace. Alongside, an event list and a live table of TCP connections show who listens, who dials, and what each receiver sees.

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

- `index.html`: the markup, the SVG `<defs>` (grid, device icons, `#glow`) and empty SVG layers. It also holds a short inline script that applies the saved theme before first paint, and the `<script>` tags. The order of the scene tags is the order of the tabs.
- `styles.css`: all styles. Every colour is a `light-dark()` token on `:root`.
- `engine.js`: the geometry, the lab drawing, the router, the validator and the animation.
- `scenes/<id>.js`: one scene per file. Each file registers itself with `(window.PIVOT_SCENES ||= []).push({...})`.

To add a scene, add `scenes/<id>.js` and a `<script>` tag before `engine.js`.

### Scenes

Each scene has these fields:

- `id`: the URL hash
- `g`: the tab group
- `tab`, `title`, `key`: display text
- `tl`: the tunnel label. It must fit in the 120 px gap between cards.
- `app`: the event-list Type for `data` flights
- `cmp`: the scene's row in the comparison table, one string per column
- `dimW`: greys out the target
- `chips`: the processes inside each host
- `steps`: the steps of the scene

A chip is one process. It is written as `{h:'A'|'P'|'W', s:slot 0-2, t:process name, sk:second line, l:1 if sk is a listening socket, n:note under the chip}`. When one process has two roles, such as msfconsole running both a handler and `socks_proxy`, give it one chip per role and name both after the process (`msfconsole · handler`).

### Steps

Each step has these fields:

- `h` / `x`: the heading and the explanation (HTML)
- `cmd`: the command
- `ca`: chips to add
- `la`: rows to add to the connection table, each as `[id, 'tun'|'loc'|'new', from, to, note, [fromChip, toChip]]`. The last element names the two processes at the ends, and every row is drawn as a persistent, numbered wire between them. A `tun` row is drawn as the tunnel, with its glow on the cable and the `tl` label.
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

- **Geometry.** `HOST`, `NIC`, `SY`, `CY`, `CARD` and `ARC` describe the lab in a 1000×450 viewBox. `drawLab()` draws the cards, cables and ports from these constants.
- **`route()` and `expand()`.**
  - Paths to another host leave a chip from its side, run along a lane inside the card to the cable, and go out through the port.
  - Two chips on one host are joined by a short vertical link through the gap between them.
  - Wires and trails sit under the chips. Their ends are trimmed to the chip edges, so packets dock at the process.
  - The receiving chip flashes when a packet arrives or passes through.
- **`validate()`.** It runs on load and calls `console.error` in these cases:
  - a flight, `hl`, `rl` or wire uses a chip before it is added;
  - two chips share a slot;
  - a same-host link would cross another chip.
- **Rendering.**
  - `stateAt()` builds a step's state by replaying the steps before it.
  - `play()` animates the flights and fills the event list.
  - `render()` redraws everything for the current step.
- **Theme.** The Auto / Light / Dark buttons set or clear `data-theme` on `<html>` and store the choice in `localStorage` (`pivot-sim-theme`).

## Content rules

- Every explanation describes the mechanism: which process calls connect() or listen(), which socket the bytes cross, and what each receiver sees as the source.
- Every claim needs a primary source. Add new sources to the References section: man pages, RFCs, and the tools' own docs.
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
2. For every scene id, open `index.html#<id>`, click through to the last step, and screenshot it mid-animation at 1280 px and at 390 px wide, in both the light and the dark theme.
3. Look at the screenshots. Labels must not overlap the device cards, and the panels must not overflow.
4. Fail on any console error or uncaught page error. The scene validator reports through `console.error`, so stepping through every step also checks the scene data.
5. Check that hash routing, arrow-key stepping, reduced motion, and the theme switch (including after a reload) still work.

SVG `<filter>` ids and HTML ids share one namespace, so never reuse an id. Shadows use CSS `filter: drop-shadow()`.
