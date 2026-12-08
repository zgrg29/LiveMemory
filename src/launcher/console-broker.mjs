import {spawn} from 'node:child_process';
import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {createConnection, createServer} from 'node:net';
import {dirname, join} from 'node:path';

const pipeName = pid => `\\\\.\\pipe\\LiveMemory-console-${pid}`;
const nonce = () => randomBytes(32).toString('hex');
const PIPE_TIMEOUT = 8000;
const DPAPI_TIMEOUT = 20000;

function capabilityPath(env, pid, id) {
  if (!env.LOCALAPPDATA || !Number.isSafeInteger(pid) || pid < 1 || typeof id !== 'string' || !/^[a-f0-9]{32}$/.test(id)) {
    throw new Error('CONSOLE_BROKER_LOCATION');
  }
  return join(env.LOCALAPPDATA, 'LiveMemory', 'runtime', `console-${pid}-${id}.dpapi`);
}

// DPAPI CurrentUser binds the rendezvous key to the Windows account. The
// PowerShell command is fixed and neither argv nor the environment carries keys.
function protect(operation, data, tempDir) {
  const methods = {protect: 'Protect', unprotect: 'Unprotect'};
  const script = `$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$b=[Convert]::FromBase64String([Console]::In.ReadToEnd())
$r=[Security.Cryptography.ProtectedData]::${methods[operation]}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::Out.Write([Convert]::ToBase64String($r))`;
  const root = process.env.SystemRoot ?? 'C:\\Windows';
  return new Promise((resolve, reject) => {
    const child = spawn(join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
      {windowsHide: true, env: {...process.env, TEMP: tempDir, TMP: tempDir}, stdio: ['pipe', 'pipe', 'ignore']});
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, DPAPI_TIMEOUT);
    child.stdout.setEncoding('ascii');
    child.stdout.on('data', chunk => { output += chunk; });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0 && output) resolve(Buffer.from(output, 'base64'));
      else reject(new Error(timedOut ? 'CONSOLE_BROKER_DPAPI_TIMEOUT' : 'CONSOLE_BROKER_DPAPI'));
    });
    child.stdin.end(data.toString('base64'));
  });
}

function readLine(socket, onLine) {
  socket.setEncoding('ascii');
  const timer = setTimeout(() => socket.destroy(), PIPE_TIMEOUT);
  timer.unref();
  socket.once('close', () => clearTimeout(timer));
  let pending = '';
  socket.on('data', chunk => {
    pending += chunk;
    if (pending.length > 1024) return socket.destroy();
    const end = pending.indexOf('\n');
    if (end < 0) return;
    const line = pending.slice(0, end);
    pending = pending.slice(end + 1);
    if (pending) return socket.destroy();
    try { onLine(line); } catch { socket.destroy(); }
  });
}

function proof(key, challenge) {
  return createHmac('sha256', key).update('LiveMemory console request ').update(challenge).digest();
}

function encryptLink(key, challenge, link) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(challenge, 'ascii'));
  const body = Buffer.concat([cipher.update(link, 'ascii'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function decryptLink(key, challenge, line) {
  const data = Buffer.from(line, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(challenge, 'ascii'));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('ascii');
}

export async function startConsoleBroker({env, tempDir, issueLink}) {
  if (process.platform !== 'win32') return null;
  const pid = process.pid;
  const id = randomBytes(16).toString('hex');
  const path = capabilityPath(env, pid, id);
  const key = randomBytes(32);
  const encrypted = await protect('protect', key, tempDir);
  const sockets = new Set();
  const listener = createServer(socket => {
    socket.on('error', () => {});
    if (sockets.size >= 32) return socket.destroy();
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
    const challenge = nonce();
    readLine(socket, line => {
      const provided = Buffer.from(line, 'hex');
      if (!/^[0-9a-f]{64}$/.test(line) || !timingSafeEqual(provided, proof(key, challenge))) {
        return socket.destroy();
      }
      socket.removeAllListeners('data');
      socket.end(encryptLink(key, challenge, issueLink()) + '\n');
    });
    socket.write(challenge + '\n');
  });
  let wroteCapability = false;
  const close = () => {
    for (const socket of sockets) socket.destroy();
    listener.close();
    try { if (wroteCapability) rmSync(path, {force: true}); } catch { /* the blob is DPAPI protected */ }
  };
  await new Promise((resolve, reject) => {
    listener.once('error', reject);
    listener.listen(pipeName(pid), resolve);
  });
  try {
    mkdirSync(dirname(path), {recursive: true});
    writeFileSync(path, encrypted, {flag: 'wx'});
    wroteCapability = true;
  } catch (error) {
    close();
    throw error;
  }
  return {id, close};
}

export async function requestConsoleLink({env, tempDir, pid, id, url}) {
  if (process.platform !== 'win32') return null;
  const encrypted = readFileSync(capabilityPath(env, pid, id));
  if (encrypted.length > 4096) throw new Error('CONSOLE_BROKER_LOCATION');
  let key;
  try {
    key = await protect('unprotect', encrypted, tempDir);
  } catch (error) {
    if (error?.message !== 'CONSOLE_BROKER_DPAPI_TIMEOUT') throw error;
    key = await protect('unprotect', encrypted, tempDir);
  }
  if (key.length !== 32) throw new Error('CONSOLE_BROKER_DPAPI');
  return new Promise((resolve, reject) => {
    const socket = createConnection(pipeName(pid));
    let challenge;
    socket.on('error', reject);
    socket.once('close', () => reject(new Error('CONSOLE_BROKER_CLOSED')));
    readLine(socket, line => {
      if (!challenge) {
        if (!/^[0-9a-f]{64}$/.test(line)) return socket.destroy();
        challenge = line;
        socket.write(proof(key, challenge).toString('hex') + '\n');
        return;
      }
      const link = new URL(decryptLink(key, challenge, line));
      if (!/^#lm_bootstrap=[A-Za-z0-9_-]{43}$/.test(link.hash)) return socket.destroy();
      const href = link.href;
      link.hash = '';
      if (link.href !== url || link.protocol !== 'http:' || link.hostname !== '127.0.0.1') {
        return socket.destroy();
      }
      resolve(href);
      socket.destroy();
    });
  });
}
