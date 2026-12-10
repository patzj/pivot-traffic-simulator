# Pivot traffic simulator

An interactive animation that shows how traffic moves through SSH and Meterpreter tunnels and port forwards. Packets travel between an attacker, a dual-homed pivot and an internal target, while an event list and a TCP connection table show who listens, who dials, and what each receiver sees as the source.

It covers:

- `ssh -L`, `ssh -D` with proxychains, and `ssh -R`
- Meterpreter autoroute with `socks_proxy`, `portfwd`, and `portfwd -R`

The example lab uses documentation and private address ranges. Use these techniques only on systems you own or are authorized to test.

## Run locally

Open `index.html` in a browser. There is no build step, and it works straight from disk (`file://`) because the scripts are classic, deferred scripts rather than ES modules.

The code is split into `index.html` (markup), `styles.css`, `engine.js` (drawing, routing, animation) and one file per technique in `scenes/`. The header has an Auto / Light / Dark theme switch; Auto follows your system setting.

## Deploy

1. In the repo, open Settings → Pages.
2. Under Source, choose "Deploy from a branch".
3. Set the branch to `main` and the folder to `/ (root)`, then save.

The site is published at `https://<user>.github.io/<repo>/`.

## License

[MIT](LICENSE)
