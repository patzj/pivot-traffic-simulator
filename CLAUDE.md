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

Everything lives in `index.html`: the markup, the CSS, the inline SVG workspace, and one `<script>`.

### Scenes

`SC` is an array of scenes, one per tab. Each scene has these fields:

- `id`: the URL hash
- `g`: the tab group
- `tab`, `title`, `key`: display text
- `tl`: the tunnel label
- `dimW`: greys out the target
- `chips`: the processes and sockets inside each host
- `steps`: the steps of the scene

A chip is written as `{h:'A'|'P'|'W', s:slot 0-2, t:label, l:1 if listening}`.

### Steps

Each step has these fields:

- `h` / `x`: the heading and the explanation (HTML)
- `cmd`: the command
- `ca`: chips to add
- `la`: rows to add to the connection table, each as `[id, 'tun'|'loc'|'new', from, to, note]`
- `tun`, `blk`: show the tunnel or the "no route" arc. These carry forward to later steps.
- `rl`: chip label overrides
- `hl`: chips to highlight
- `f`: packet flights

A flight is written as `{p:[anchors], t:label, k:'tun'|'loc'|'new'|'data', x:1 if dropped, xt:drop text, par:1 to run with the previous flight}`.

Anchors are chip ids or fixed points:

- `Ae`, `Pl`, `Pr`, `We`: the cable ports
- `At`, `Wt`: the device tops
- `xA`, `xW`: points along the "no route" arc

### Functions and geometry

- Geometry constants: `HX`, `SY`, `FX`, `ARC`, in a 1000×450 viewBox.
- `stateAt()` builds a step's state by replaying the steps before it.
- `play()` animates the flights and fills the event list.
- `render()` redraws everything for the current step.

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
2. Split the code into `index.html`, `styles.css`, `engine.js` and `scenes/*.js`, with no framework. Keep these working:
   - hash routing
   - arrow-key stepping
   - `prefers-reduced-motion`
   - light and dark themes through `light-dark()` and `data-theme`
3. Improve the phone layout. The workspace currently scrolls sideways below 780 px.

## Verify

Check every change before you call it done:

1. Open `index.html` in a headless browser. Playwright is the tool for this; install it with `npx playwright install chromium` if it's missing.
2. For every scene id, open `index.html#<id>`, click through to the last step, and screenshot it mid-animation at 1280 px and at 390 px wide.
3. Look at the screenshots. Labels must not overlap the device cards, and the panels must not overflow.
4. Fail on any console error or uncaught page error.

SVG `<filter>` ids and HTML ids share one namespace, so never reuse an id. Shadows use CSS `filter: drop-shadow()`.
