# Pivot traffic simulator

Pivot Quest is an interactive, pixel-art animation that shows how traffic moves through SSH and Meterpreter tunnels and port forwards. A hooded operator narrates each step, RPG-style, while envelope packets travel along pixel cables between an attacker, a dual-homed pivot and an internal target. Alongside, an event list and a TCP connection table show who listens, who connects, and which address each receiver sees.

It covers:

- `ssh -L`, `ssh -D` with proxychains, and `ssh -R`
- Meterpreter autoroute with `socks_proxy`, `portfwd`, and `portfwd -R`

The example lab uses documentation and private address ranges. Use these techniques only on systems you own or are authorized to test.

## Run locally

Open `docs/index.html` in a browser. There is no build step, and it works straight from disk (`file://`) because the scripts are classic deferred scripts. Browsers block ES modules opened from disk.

The site is in `docs/`, the only folder GitHub Pages publishes:

- `docs/index.html`: the markup
- `docs/styles.css`: the styles. The page uses a light, muted pixel-art theme only.
- `docs/engine.js`: drawing, routing, sprite animation and the dialog box
- `docs/scenes/`: one file per technique
- `docs/assets/sprites/`: the sprite frames, as lossless WebP
- `docs/assets/fonts/fonts.css`: the two pixel fonts, inlined so the page loads nothing from other sites

Outside it, `tests/` holds a smoke test that plays every quest in headless Chromium.

## Test

```sh
cd tests
npm ci
npx playwright install chromium
npm test
```

GitHub Actions runs the same test on every pull request.

## Deploy

1. In the repo, open Settings → Pages.
2. Under Source, choose "Deploy from a branch".
3. Set the branch to `main` and the folder to `/docs`, then save.

GitHub Pages serves it at the domain in `docs/CNAME`. A fork without that file gets the usual github.io address.

## License

[MIT](LICENSE)
