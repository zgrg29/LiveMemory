import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const [profile, corpus, output, permission = 'denied', ...flags] = process.argv.slice(2);
if (!output || !['granted', 'denied', 'prompt'].includes(permission)) {
  throw new Error('Usage: node run.mjs PROFILE CORPUS OUTPUT {denied|granted|prompt} [install] [all] [local-only|cloud-only] [en-only] [2x] [cancel]');
}
const [port] = (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split(/\r?\n/);
if (!/^\d+$/.test(port)) throw new Error('Invalid DevTools port');
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = targets.find(entry => entry.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(entry.url));
if (!target) throw new Error('Open the loopback probe in the isolated profile');
const socket = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
socket.addEventListener('message', message => {
  const reply = JSON.parse(message.data);
  pending.get(reply.id)?.(reply);
});
await new Promise((accept, reject) => {
  socket.addEventListener('open', accept, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
async function send(method, params) {
  const ticket = ++id;
  try {
    const response = await new Promise((accept, reject) => {
      const timeout = setTimeout(() => reject(new Error(`CDP timeout: ${method}`)), 12000);
      pending.set(ticket, reply => { clearTimeout(timeout); accept(reply); });
      socket.send(JSON.stringify({ id: ticket, method, params }));
    });
    if (response.error) throw new Error(response.error.message);
    return response.result;
  } finally { pending.delete(ticket); }
}
async function evaluate(expression) {
  const reply = await send('Runtime.evaluate', { expression, returnByValue: true, userGesture: true });
  if (reply.exceptionDetails) throw new Error(reply.result.description);
  return reply.result.value;
}
const state = () => evaluate('JSON.parse(document.querySelector("#output")?.textContent || "null")');
async function waitFor(predicate, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  do {
    const snapshot = await state();
    if (snapshot && predicate(snapshot.records)) return snapshot;
    await delay(350);
  } while (Date.now() < deadline);
  return state();
}

const languages = { en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
try {
  await send('Page.reload', { ignoreCache: true });
  await delay(500);
  if (!await waitFor(records => records.length === 1 && records[0].type === 'ready', 8000)) {
    throw new Error('Probe page did not load');
  }
  await send('Browser.setPermission', {
    origin: new URL(target.url).origin, permission: { name: 'microphone' }, setting: permission,
  });
  await evaluate('document.querySelector("#check").click()');
  const base = await waitFor(records => records.filter(row => row.type === 'availability').length === 3
    || records.some(row => row.type === 'exception'), 8000);
  if (flags.includes('install')) {
    for (const [index, language] of Object.values(languages).entries()) {
      await evaluate(`document.querySelector("#language").value = ${JSON.stringify(language)};
        document.querySelector("#install").click()`);
      await waitFor(records => records.filter(row => row.type === 'installed'
        || row.operation === 'install').length > index, 45000);
      await writeFile(output, JSON.stringify(await state(), null, 2));
    }
  }
  const { root } = await send('DOM.getDocument');
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
  const clips = JSON.parse(await readFile(resolve(corpus, 'corpus.json'), 'utf8'));
  const modes = flags.includes('local-only') ? ['local'] : flags.includes('cloud-only') ? ['cloud'] : ['cloud', 'local'];
  const rate = flags.includes('2x') ? 2 : 1;
  const selected = clips.filter(clip => (flags.includes('all') || clip.file.endsWith('-0.wav'))
    && (!flags.includes('en-only') || clip.language === 'en'));
  if (!selected.length) throw new Error('No S1 fixtures matched');
  for (const clip of selected) {
    if (!/^(zh|ja|en)-[0-2]\.wav$/.test(clip.file)) throw new Error('Unexpected S1 fixture');
    const contents = await readFile(resolve(corpus, clip.file));
    if (createHash('sha256').update(contents).digest('hex') !== clip.sha256) {
      throw new Error(`S1 fixture digest changed: ${clip.file}`);
    }
  }
  for (const mode of modes) {
    for (const clip of selected) {
      await send('DOM.setFileInputFiles', { nodeId, files: [resolve(corpus, clip.file)] });
      const count = (await state()).records.length;
      await evaluate(`document.querySelector("#language").value = ${JSON.stringify(languages[clip.language])};
        document.querySelector("#mode").value = "${mode}";
        document.querySelector("#rate").value = "${rate}"; document.querySelector("#run").click()`);
      if (flags.includes('cancel')) {
        await waitFor(records => records.slice(count).some(row =>
          row.type === 'audio-start' || row.type === 'finished'), 5000);
        await evaluate('document.querySelector("#cancel").click()');
      }
      const snapshot = await waitFor(records => records.slice(count).some(row =>
        row.type === 'finished' || row.operation === 'recognize'));
      await writeFile(output, JSON.stringify(snapshot, null, 2));
      const events = snapshot.records.slice(count);
      console.log(mode, clip.file, events.map(row => row.code ?? row.type).join(','));
      if (!events.some(row => row.type === 'finished' || row.operation === 'recognize')) {
        throw new Error(`Timed out without a terminal event: ${mode} ${clip.file}`);
      }
    }
  }
  if (!base.secureContext) throw new Error('Probe did not run in a secure context');
} finally { socket.close(); }
