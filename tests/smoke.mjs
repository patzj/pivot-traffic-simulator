// Smoke test: play every step of every quest to the end and fail on any console error or warning
// (the scene validator and CSP violations report there), uncaught error, failed or 4xx request,
// request to another site, or a font that didn't load. Runs over HTTP and from file://.
// Run: npm ci && npx playwright install chromium && npm test
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../../docs');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.txt': 'text/plain' };

const server = createServer(async (req, res) => {
  let p = resolve(ROOT, '.' + decodeURIComponent(new URL(req.url, 'http://x').pathname));
  try {
    if (p !== ROOT && !p.startsWith(ROOT + sep)) throw 0;
    if ((await stat(p)).isDirectory()) p = join(p, 'index.html');
    const body = await readFile(p);
    res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end() }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const problems = [];
function watch(page, where, origin) {
  const at = () => `${where} ${page.url().split('#')[1] || ''}`;
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${at()}: console ${m.type()}: ${m.text()}`) });
  page.on('pageerror', e => problems.push(`${at()}: uncaught: ${e.message}`));
  page.on('requestfailed', q => problems.push(`${at()}: failed: ${q.url()} ${q.failure()?.errorText}`));
  page.on('response', r => { if (r.status() >= 400) problems.push(`${at()}: HTTP ${r.status()}: ${r.url()}`) });
  page.on('request', q => { if (!q.url().startsWith(origin) && !/^(data|blob):/.test(q.url())) problems.push(`${at()}: other site: ${q.url()}`) });
}
const text = (page, id) => page.evaluate(i => document.getElementById(i)?.textContent || '', id);
async function until(page, ok, what) {
  for (let k = 0; k < 100; k++) { if (await ok()) return true; await page.clock.runFor(100); await new Promise(r => setTimeout(r, 30)) }
  problems.push(`${page.url()}: timed out waiting for ${what}`); return false;
}
async function fontsLoaded(page, where) {
  const bad = await page.evaluate(async () => { await document.fonts.ready;
    return [...document.fonts].filter(f => f.status !== 'loaded').map(f => `${f.family} ${f.status}`) });
  for (const f of bad) problems.push(`${where}: font not loaded: ${f}`);
}

const browser = await chromium.launch();
const runs = [
  { name: 'desktop', viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' },
  { name: 'phone, reduced motion', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' },
];
let steps = 0;
for (const run of runs) {
  const ctx = await browser.newContext({ viewport: run.viewport, reducedMotion: run.reducedMotion });
  const page = await ctx.newPage(); watch(page, run.name, BASE);
  await page.clock.install();
  await page.goto(BASE);
  const ids = await page.evaluate(() => (window.PIVOT_SCENES || []).map(s => s.id));
  if (!ids.length) problems.push(`${run.name}: no scenes loaded`);
  // Step 1's packets wait while its text types; the first press of the dialog's ▼ finishes the text and plays them.
  if (run.reducedMotion !== 'reduce' && await until(page, async () => /^Step 1 of/.test(await text(page, 'pos')), 'the first quest to start')) {
    await page.clock.runFor(500);
    if (await text(page, 'clock') !== '0.000 s') problems.push(`${run.name}: step 1's packets started before its text finished`);
    await page.click('#more'); await page.clock.runFor(500);
    if (await text(page, 'clock') === '0.000 s') problems.push(`${run.name}: ▼ did not start step 1's packets`);
    if (!(await text(page, 'pos')).startsWith('Step 1 of')) problems.push(`${run.name}: the first ▼ press left step 1`);
  }
  for (const id of ids) {
    await page.goto(`${BASE}index.html#${id}`);
    if (!await until(page, async () => /^Step 1 of \d+/.test(await text(page, 'pos')), `${id} to start`)) continue;
    const n = +(await text(page, 'pos')).match(/of (\d+)/)[1];
    for (let s = 1; s <= n; s++) {
      if (!(await text(page, 'pos')).startsWith(`Step ${s} of`)) { problems.push(`${run.name} ${id}: step ${s} not reached`); break }
      // The packets wait for the text: run fake time until it is typed, then until the sim clock stops.
      await until(page, () => page.evaluate(() => document.getElementById('dlg').classList.contains('ready')), `${id} step ${s} text to finish`);
      let last = '';
      await until(page, async () => { await page.clock.runFor(1500); const c = await text(page, 'clock'), same = c === last; last = c; return same }, `${id} step ${s} to finish`);
      steps++;
      if (s < n) await page.keyboard.press('ArrowRight');
    }
  }
  await fontsLoaded(page, run.name);
  await ctx.close();
}

// Opened straight from disk, the page must still load, pass its CSP and get its fonts.
{
  const ctx = await browser.newContext(), page = await ctx.newPage(); watch(page, 'file://', 'file://');
  await page.goto(pathToFileURL(join(ROOT, 'index.html')).href + '#ssh-local');
  await page.waitForFunction(() => /^Step 1 of/.test(document.getElementById('pos')?.textContent || ''), null, { timeout: 10000 })
    .catch(() => problems.push('file://: the first quest did not start'));
  await fontsLoaded(page, 'file://');
  await ctx.close();
}

await browser.close(); server.close();
if (problems.length) { console.error(`FAIL: ${problems.length} problem(s)\n  ` + [...new Set(problems)].join('\n  ')); process.exit(1) }
console.log(`OK: played ${steps} steps over HTTP and loaded from file://, with no errors or outside requests`);
