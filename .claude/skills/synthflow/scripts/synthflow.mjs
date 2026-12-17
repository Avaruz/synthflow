#!/usr/bin/env node
// SynthFlow CLI: renderiza pistas y SFX de "SynthFlow Studio" a WAV sin interfaz.
// Sin dependencias: lanza Edge/Chrome en modo headless y lo controla por CDP (WebSocket nativo de Node >= 22).
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SFX_TYPES = ['whoosh', 'impact', 'riser', 'uiclick', 'glitch', 'braaam'];

const USAGE = `Uso:
  node synthflow.mjs info  [opciones de pista]
  node synthflow.mjs track [opciones de pista] [--seconds N | --bars N] [--bits 16|24] [--fade] [--no-normalize] [--stems]
  node synthflow.mjs sfx   --type <${SFX_TYPES.join('|')}|all> [--pitch 0.5-1.8]

Opciones de pista:
  --genre lofi|synthwave   (por defecto lofi; fija BPM y cutoff del género antes de aplicar los tuyos)
  --seed N                 semilla del patrón (1000-9999 en la app; cualquier entero sirve)
  --bpm 60-145  --cutoff 400-12000  --wobble 0-100  --transpose -5..7
Comunes:
  --out DIR                carpeta de salida (por defecto ./synthflow-out)
  --html RUTA              HTML de la app; se recuerda en config.json para las siguientes veces
                           (sin --html: SYNTHFLOW_HTML, la ruta recordada, la raíz del proyecto o la carpeta actual)
  --browser RUTA           ejecutable de Edge/Chrome (por defecto se autodetecta)`;

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) throw new Error(`Argumento inesperado: ${a}`);
    const key = a.slice(2);
    if (['fade', 'no-normalize', 'stems'].includes(key)) opts[key] = true;
    else {
      const v = rest[++i];
      if (v === undefined) throw new Error(`Falta valor para --${key}`);
      opts[key] = v;
    }
  }
  return { cmd, opts };
}

// Ruta recordada del HTML: config.json en la carpeta del skill (específico de cada máquina, fuera de git).
const CONFIG = join(HERE, '..', 'config.json');

function readConfig() {
  try { return JSON.parse(readFileSync(CONFIG, 'utf8')); } catch { return {}; }
}

function findSynthflowHtml(dir) {
  try {
    const hit = readdirSync(dir).find(f => /^SynthFlow.*\.html$/i.test(f));
    return hit ? join(dir, hit) : null;
  } catch { return null; }
}

// Orden: --html (y se recuerda) > SYNTHFLOW_HTML > config.json > raíz del proyecto del skill > carpeta actual.
function findHtml(explicit) {
  if (explicit) {
    const path = resolve(explicit);
    if (!existsSync(path)) throw new Error(`No existe el HTML: ${path}`);
    writeFileSync(CONFIG, JSON.stringify({ ...readConfig(), html: path }, null, 2) + '\n');
    return path;
  }
  const candidates = [
    process.env.SYNTHFLOW_HTML,
    readConfig().html,
    // Si el skill vive dentro del proyecto: <proyecto>/.claude/skills/synthflow/scripts
    findSynthflowHtml(resolve(HERE, '..', '..', '..', '..')),
    findSynthflowHtml(process.cwd()),
  ].filter(Boolean);
  const hit = candidates.find(p => existsSync(p));
  if (!hit) throw new Error('No encuentro el HTML de SynthFlow; pasa --html <ruta> una vez y quedará recordada');
  return hit;
}

function findBrowser(explicit) {
  const candidates = [
    explicit,
    process.env.SYNTHFLOW_BROWSER,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ].filter(Boolean);
  const hit = candidates.find(p => existsSync(p));
  if (!hit) throw new Error('No encuentro Edge ni Chrome; usa --browser o SYNTHFLOW_BROWSER');
  return hit;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch(browserPath, url) {
  const profile = mkdtempSync(join(tmpdir(), 'synthflow-cdp-'));
  const proc = spawn(browserPath, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required',
    '--mute-audio', url,
  ], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    if (existsSync(portFile)) port = readFileSync(portFile, 'utf8').split('\n')[0].trim();
  }
  if (!port) throw new Error('El navegador no abrió el puerto de depuración');
  let page;
  for (let i = 0; i < 50 && !page; i++) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then(r => r.json()).catch(() => []);
    page = list.find(t => t.type === 'page' && t.url.startsWith('file:'));
    if (!page) await sleep(100);
  }
  if (!page) throw new Error('No encuentro la pestaña de la app');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  };
  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.error) throw new Error(r.error.message);
    if (r.result.exceptionDetails) {
      const d = r.result.exceptionDetails;
      throw new Error(`Error en la página: ${d.exception?.description || d.text}`);
    }
    return r.result.result.value;
  };
  const close = async () => {
    try { ws.close(); } catch {}
    proc.kill();
    await sleep(300);
    try { rmSync(profile, { recursive: true, force: true }); } catch {}
  };
  return { evaluate, close };
}

// Código que se inyecta en la página: captura las descargas en memoria en vez de guardarlas.
const PAGE_PRELUDE = `
  window.__sf = window.__sf || { files: [] };
  downloadBlob = (blob, filename) => { window.__sf.files.push({ blob, filename }); };
  showExportToast = () => {};
  true;
`;

function applyTrackOptions(o) {
  const num = (k, lo, hi) => {
    if (o[k] === undefined) return 'undefined';
    const n = Number(o[k]);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`--${k} debe estar entre ${lo} y ${hi}`);
    return String(n);
  };
  const genre = o.genre ?? 'lofi';
  if (!['lofi', 'synthwave'].includes(genre)) throw new Error('--genre debe ser lofi o synthwave');
  const seed = o.seed === undefined ? 'undefined' : String(parseInt(o.seed, 10));
  return `
    selectGenre(${JSON.stringify(genre)});
    { const v = ${num('bpm', 60, 145)}; if (v !== undefined) state.bpm = v; }
    { const v = ${num('cutoff', 400, 12000)}; if (v !== undefined) state.cutoff = v; }
    { const v = ${num('wobble', 0, 100)}; if (v !== undefined) state.wobble = v; }
    { const v = ${num('transpose', -5, 7)}; if (v !== undefined) state.transpose = v; }
    { const v = ${seed}; if (v !== undefined) state.seed = v; }
    generatePatternFromSeed(state.seed);
  `;
}

const SUMMARY = `({
  genre: state.genre, seed: state.seed, bpm: state.bpm, cutoff: state.cutoff,
  wobble: state.wobble, transpose: state.transpose,
  chords: state.pattern.progression.map(c => c.name),
  leadMelody: state.pattern.leadMelody,
  secondsPerBar: +(60 / state.bpm * 4).toFixed(3),
})`;

async function pullFiles(evaluate, outDir) {
  const count = await evaluate('window.__sf.files.length');
  const saved = [];
  for (let i = 0; i < count; i++) {
    const name = await evaluate(`window.__sf.files[${i}].filename`);
    const size = await evaluate(`(async () => { window.__sf.cur = new Uint8Array(await window.__sf.files[${i}].blob.arrayBuffer()); return window.__sf.cur.length; })()`);
    const CHUNK = 3 * 1024 * 1024;
    const parts = [];
    for (let off = 0; off < size; off += CHUNK) {
      const b64 = await evaluate(`(() => { const s = window.__sf.cur.subarray(${off}, ${off + CHUNK}); let bin = ''; for (let j = 0; j < s.length; j += 0x8000) bin += String.fromCharCode.apply(null, s.subarray(j, j + 0x8000)); return btoa(bin); })()`);
      parts.push(Buffer.from(b64, 'base64'));
    }
    const path = join(outDir, name);
    writeFileSync(path, Buffer.concat(parts));
    saved.push({ file: path, bytes: size });
  }
  await evaluate('window.__sf.files = []; window.__sf.cur = null; true');
  return saved;
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (!['info', 'track', 'sfx'].includes(cmd)) { console.error(USAGE); process.exit(cmd ? 2 : 0); }

  const html = findHtml(opts.html);
  const outDir = resolve(opts.out ?? 'synthflow-out');
  const app = await launch(findBrowser(opts.browser), pathToFileURL(html).href);
  try {
    // Esperar a que la app haya inicializado (DOMContentLoaded crea los puntos del secuenciador).
    for (let i = 0; i < 100; i++) {
      const ready = await app.evaluate(`typeof state !== 'undefined' && document.readyState === 'complete' && state.pattern.progression.length > 0`).catch(() => false);
      if (ready) break;
      await sleep(100);
    }
    await app.evaluate(PAGE_PRELUDE);

    let result;
    if (cmd === 'info') {
      await app.evaluate(applyTrackOptions(opts));
      result = await app.evaluate(SUMMARY);
    } else if (cmd === 'track') {
      await app.evaluate(applyTrackOptions(opts));
      const bits = String(opts.bits ?? '16');
      if (!['16', '24'].includes(bits)) throw new Error('--bits debe ser 16 o 24');
      if (opts.seconds && opts.bars) throw new Error('Usa --seconds o --bars, no ambos');
      const durMode = opts.bars ? 'bars' : 'seconds';
      const seconds = Number(opts.seconds ?? 30);
      const bars = parseInt(opts.bars ?? '8', 10);
      if (!(seconds > 0 && seconds <= 600)) throw new Error('--seconds debe estar entre 1 y 600');
      if (!(bars > 0 && bars <= 128)) throw new Error('--bars debe estar entre 1 y 128');
      await app.evaluate(`
        Object.assign(state.customExport, { format: 'wav${bits}', durationMode: '${durMode}', seconds: ${seconds}, bars: ${bars}, isRendering: false });
        document.getElementById('expFadeCheck').checked = ${!!opts.fade};
        document.getElementById('expNormalizeCheck').checked = ${!opts['no-normalize']};
        document.getElementById('expStemsCheck').checked = ${!!opts.stems};
        true;
      `);
      const summary = await app.evaluate(SUMMARY);
      summary.durationSeconds = await app.evaluate('getTargetExportDurationSeconds()');
      await app.evaluate('runCustomStudioExport()');
      mkdirSync(outDir, { recursive: true });
      result = { ...summary, files: await pullFiles(app.evaluate, outDir) };
    } else {
      const types = opts.type === 'all' ? SFX_TYPES : [opts.type];
      if (!types.every(t => SFX_TYPES.includes(t))) throw new Error(`--type debe ser uno de: ${SFX_TYPES.join(', ')}, all`);
      const pitch = Number(opts.pitch ?? 1);
      if (!(pitch >= 0.5 && pitch <= 1.8)) throw new Error('--pitch debe estar entre 0.5 y 1.8');
      await app.evaluate(`state.sfxPitch = ${pitch}; true`);
      for (const t of types) await app.evaluate(`downloadSingleSFX(${JSON.stringify(t)})`);
      mkdirSync(outDir, { recursive: true });
      result = { pitch, files: await pullFiles(app.evaluate, outDir) };
    }
    if ((cmd === 'track' || cmd === 'sfx') && result.files.length === 0) {
      throw new Error('La app no produjo ningún archivo (revisa la consola de la app abriéndola en un navegador)');
    }
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await app.close();
  }
}

main().catch(err => { console.error(`ERROR: ${err.message}`); process.exit(1); });
