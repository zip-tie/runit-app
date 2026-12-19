#!/usr/bin/env node
// Captures a PNG screenshot of the running desktop app (`npm run app -- --remote-debugging-port=9345`)
// or a Chrome tab over CDP:
//   npm run shot [-- <file.png>] [--port N] [--eval "<js>"]
// `--eval` runs in the page first (e.g. clicking a tab), prints its return value, waits two animation
// frames for React to paint, writes `<tmpdir>/runit-shot.png` (or <file.png>) and prints its path.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const takeOpt = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args.splice(i, 2)[1];
};
const port = Number(takeOpt('--port') ?? 9345);
const script = takeOpt('--eval');
const file = args[0] ?? join(tmpdir(), 'runit-shot.png');

let targets;
try {
  targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
} catch {
  console.error(`No app on port ${port}: start it with npm run app -- --remote-debugging-port=${port}`);
  process.exit(1);
}
const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools:'));
if (!page) {
  console.error('The app has no page open.');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let next = 0;
const pending = new Map();
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  const done = pending.get(msg.id);
  if (!done) return;
  pending.delete(msg.id);
  if (msg.error) done.reject(new Error(msg.error.message));
  else done.resolve(msg.result);
};

const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++next;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

if (script) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression: script,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (exceptionDetails) {
    console.error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    ws.close();
    process.exit(1);
  }
  if (result.value !== undefined) console.log(JSON.stringify(result.value));
  await send('Runtime.evaluate', {
    expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))',
    awaitPromise: true,
  });
}

const { data } = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(file, Buffer.from(data, 'base64'));
ws.close();
console.log(file);
