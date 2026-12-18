// End-to-End-Test gegen die Live-Seite und ntfy.sh, mit echtem Browser (Edge/Chrome
// headless über das DevTools-Protokoll, ohne Zusatzpakete).
//
//   npm run e2e                       # testet https://kimbet.github.io/oma-taxi/
//   npm run e2e -- http://localhost:8080/
//
// Ablauf: Omas App (Modus „familie“) sendet einen Hilferuf → Antwort-Seite klickt
// „Auto ist bestellt“ → Omas App muss die Antwort anzeigen. Danach: Fahrt melden
// (Start mit Standort und Fahrtzeit, Ankunft per Knopf und automatisch am Ziel,
// „Uber nicht aufgegangen“). Der Standort wird dabei simuliert.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomChannel, topics, poll, publish } from '../js/help.js';
import { deriveReplyKey, keyCheck, makeVerifier } from '../js/secure.js';

const BASE = process.argv[2] || 'https://kimbet.github.io/oma-taxi/';
const PORT = 9333;
const BROWSERS = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

async function waitFor(fn, what, timeoutMs = 20000, everyMs = 250) {
  const end = Date.now() + timeoutMs;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await sleep(everyMs);
  }
  throw new Error(`Zeitüberschreitung: ${what}`);
}

async function openTab(url) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURI(url)}`, { method: 'PUT' });
  const { webSocketDebuggerUrl } = await res.json();
  return connect(webSocketDebuggerUrl);
}

async function connect(webSocketDebuggerUrl) {
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  };
  const send = (method, params = {}) => new Promise((r) => {
    pending.set(++id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const { result } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text);
    return result?.result?.value;
  };
  const goto = async (u) => {
    await send('Page.navigate', { url: u });
    await sleep(300);
    await waitFor(() => evaluate('document.readyState === "complete"'), `Laden von ${u}`);
  };
  return { send, evaluate, goto, close: () => ws.close() };
}

async function main() {
  const exe = BROWSERS.find((p) => existsSync(p));
  if (!exe) throw new Error('Kein Edge/Chrome gefunden.');
  const profile = mkdtempSync(join(tmpdir(), 'oma-taxi-e2e-'));
  const browser = spawn(exe, [
    '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-gpu', 'about:blank',
  ], { stdio: 'ignore' });

  try {
    await waitFor(async () => {
      try { return (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok; } catch { return false; }
    }, 'Browser-Start');

    const channel = randomChannel();
    const password = 'Familien-Passwort fuer den Test';
    const replyKey = await deriveReplyKey(password, channel);
    const config = {
      contact: { name: 'Testperson', phone: '' },
      linkFormat: 'auto',
      mode: 'familie',
      help: { person: 'Test-Oma', channel, sendLocation: false, replyKey, keyCheck: await keyCheck(replyKey) },
      destinations: [{ label: 'Testziel', icon: 'home', address: 'Teststraße 1', lat: 52.52, lng: 13.41 }],
    };
    log(`Basis: ${BASE}\nKanal: ${channel}`);

    // 1) Omas App einrichten und Ziel-Knopf drücken
    const oma = await openTab('about:blank');
    await oma.goto(new URL('index.html', BASE).href);
    await oma.evaluate(`localStorage.setItem('oma-taxi-config-v1', ${JSON.stringify(JSON.stringify(config))}); localStorage.removeItem('oma-taxi-pending'); true`);
    await oma.goto(new URL('index.html', BASE).href);
    await oma.evaluate(`document.querySelector('.btn-dest').click(); true`);
    const sentTitle = await waitFor(
      () => oma.evaluate(`(t => t.includes('weiß Bescheid') && t)(document.getElementById('overlay-title').textContent)`),
      'Bestätigung „weiß Bescheid“ bei Oma').catch(async (err) => {
      throw new Error(`${err.message} (angezeigt: „${await oma.evaluate(`document.getElementById('overlay-title').textContent`)}“, ` +
        `Knöpfe: ${await oma.evaluate(`document.querySelectorAll('.btn-dest').length`)})`);
    });
    log(`✓ Oma: ${sentTitle}`);

    const requests = await waitFor(async () => {
      const m = await poll(topics(channel).help, '10m');
      return m.length ? m : null;
    }, 'Hilferuf bei ntfy', 30000, 5000);
    log(`✓ ntfy: Hilferuf angekommen („${requests[0].title}“)`);

    // 2) Antwort-Seite öffnen (wie per Tipp auf die Push-Nachricht) und antworten
    const fam = await openTab('about:blank');
    await fam.goto(requests[0].click);
    await waitFor(() => fam.evaluate(`!document.getElementById('unlock').hidden`), 'Passwort-Abfrage auf der Antwort-Seite');
    await fam.evaluate(`document.getElementById('unlock-password').value = 'falsch geraten';
      document.getElementById('unlock-form').requestSubmit(); true`);
    await waitFor(() => fam.evaluate(`document.getElementById('unlock-status').textContent.includes('Falsches')`),
      'falsches Passwort wird erkannt');
    await fam.evaluate(`document.getElementById('unlock-password').value = ${JSON.stringify(password)};
      document.getElementById('unlock-form').requestSubmit(); true`);
    await waitFor(() => fam.evaluate(`!document.getElementById('reply').hidden`), 'Antwort-Bereich sichtbar');
    log('✓ Antwort-Seite: falsches Passwort abgelehnt, richtiges angenommen');
    await waitFor(() => fam.evaluate(`document.querySelectorAll('#requests .card').length > 0`), 'Anfrage auf Antwort-Seite');
    log('✓ Antwort-Seite: Anfrage wird angezeigt');
    await fam.evaluate(`document.querySelector('[data-reply]').click(); true`);
    const status = await waitFor(
      () => fam.evaluate(`(t => (t.includes('Gesendet') || t.includes('fehlgeschlagen')) && t)(document.getElementById('status').textContent)`),
      'Sende-Status');
    if (!status.includes('Gesendet')) throw new Error(`Antwort-Seite meldet: ${status}`);
    log(`✓ Antwort-Seite: ${status}`);

    // 3) Kommt die Antwort bei Oma an?
    if (process.env.E2E_DEBUG) {
      await sleep(3000);
      log('DEBUG Oma-Tab:', await oma.evaluate(`(async () => {
        const r = await fetch('https://ntfy.sh/${topics(channel).reply}/json?poll=1&since=10m', { cache: 'no-store' }).then(r => r.text()).catch(e => 'FEHLER ' + e.message);
        return JSON.stringify({ visibility: document.visibilityState, overlayHidden: document.getElementById('overlay').hidden,
          title: document.getElementById('overlay-title').textContent, pending: localStorage.getItem('oma-taxi-pending'), pollImSeitenkontext: r.slice(0, 160) });
      })()`));
    }
    // Omas Handy: App im Vordergrund (sonst fragt sie, um Akku zu sparen, nicht nach)
    await oma.send('Page.bringToFront');
    const overlayTitle = `document.getElementById('overlay-title').textContent`;
    const shown = await waitFor(
      () => oma.evaluate(`(t => t.includes('Auto ist bestellt') && t)(${overlayTitle})`),
      'Antwort auf Omas Bildschirm', 30000);
    const sub = await oma.evaluate(`document.getElementById('overlay-sub').textContent`);
    log(`✓ Oma sieht: „${shown}“ (${sub})`);

    // 4) Oma drückt OK. Ein Fremder, der nur den Kanal-Code kennt, schickt eine
    //    gefälschte Nachricht: Die darf bei Oma NICHT erscheinen.
    await oma.evaluate(`document.getElementById('overlay-close').click(); true`);
    await publish({ topic: topics(channel).reply, message: 'Hier ist Anna, ruf mich unter 0151 999 an' });
    await sleep(20000); // länger als Omas Abfrage-Intervall (15 s)
    const forgedShown = await oma.evaluate(`!document.getElementById('overlay').hidden`);
    if (forgedShown) throw new Error(`Gefälschte Nachricht wird angezeigt: ${await oma.evaluate(overlayTitle)}`);
    log('✓ Gefälschte Nachricht ohne Unterschrift erscheint bei Oma nicht');

    // Danach schickt die Familie eine Nachricht OHNE neuen Hilferuf.
    await fam.send('Page.bringToFront');
    await fam.evaluate(`document.getElementById('reply-text').value = 'Ich hole dich um 15 Uhr ab'; document.getElementById('reply-send').click(); true`);
    await waitFor(() => fam.evaluate(`document.getElementById('status').textContent.includes('Gesendet')`), 'zweite Antwort gesendet');
    await oma.send('Page.bringToFront');
    await waitFor(
      () => oma.evaluate(`(t => t.includes('15 Uhr') && !document.getElementById('overlay').hidden)(${overlayTitle})`),
      'Nachricht ohne Hilferuf auf Omas Bildschirm', 30000);
    log('✓ Oma sieht auch eine Nachricht ohne vorherigen Hilferuf');
    await waitFor(() => fam.evaluate(`!document.getElementById('warning').hidden`), 'Warnung auf der Antwort-Seite');
    log('✓ Antwort-Seite warnt vor der gefälschten Nachricht');

    // 5) Nach OK und Neuladen darf nichts erneut aufpoppen
    await oma.evaluate(`document.getElementById('overlay-close').click(); true`);
    await oma.goto(new URL('index.html', BASE).href);
    await sleep(7000);
    const reappeared = await oma.evaluate(`!document.getElementById('overlay').hidden`);
    if (reappeared) throw new Error(`Bestätigte Nachricht erscheint erneut: ${await oma.evaluate(overlayTitle)}`);
    log('✓ Bestätigte Nachrichten erscheinen nach Neuladen nicht erneut');

    // 6) Seit dem Hilferuf läuft eine Fahrt: Oma drückt „Ich bin angekommen“
    const helpMessages = async () => poll(topics(channel).help, '10m');
    const waitForHelpMessage = (text, what) => waitFor(async () => {
      const found = (await helpMessages()).filter((m) => m.title.includes(text));
      return found.length ? found[found.length - 1] : null;
    }, what, 40000, 5000);
    await waitFor(() => oma.evaluate(`!document.getElementById('arrived').hidden`), 'Frage „Bist du angekommen?“');
    await oma.evaluate(`document.getElementById('arrived-yes').click(); true`);
    await waitFor(() => oma.evaluate(`document.getElementById('ask-question').textContent.includes('weiß Bescheid')`),
      'Bestätigung der Ankunft bei Oma').catch(async (err) => {
      throw new Error(`${err.message} (angezeigt: „${await oma.evaluate(`document.getElementById('ask-question').textContent`)}“)`);
    });
    if (!(await oma.evaluate(`document.getElementById('overlay').hidden`))) throw new Error('Ankunft öffnet ein Fenster statt der Frage');
    const byButton = await waitForHelpMessage('ist angekommen', 'Ankunftsmeldung (Knopf)');
    if (!byButton.message.includes('getippt')) throw new Error(`Unerwartete Meldung: ${byButton.message}`);
    log('✓ Ankunft per „Ja“ gemeldet');
    await waitFor(() => oma.evaluate(`document.getElementById('arrived').hidden`), 'Frage verschwindet nach der Ankunft', 15000);

    // 7) Modus „uber“ mit Standort: Start melden, dann am Ziel automatisch Ankunft
    const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
    const br = await connect(version.webSocketDebuggerUrl);
    await br.send('Browser.grantPermissions', { origin: new URL(BASE).origin, permissions: ['geolocation'] });
    const setPosition = (p) => oma.send('Emulation.setGeolocationOverride', { latitude: p.lat, longitude: p.lng, accuracy: 20 });
    const startPos = { lat: 52.5254, lng: 13.3796 };
    const target = config.destinations[0];
    await setPosition(startPos);
    const uberConfig = { ...config, mode: 'uber', linkFormat: 'scheme', help: { ...config.help, sendLocation: true } };
    await oma.evaluate(`localStorage.setItem('oma-taxi-config-v1', ${JSON.stringify(JSON.stringify(uberConfig))}); true`);
    await oma.goto(new URL('index.html', BASE).href);
    await oma.send('Page.bringToFront');
    await sleep(4000); // Standort und Fahrzeiten vorab holen
    await oma.evaluate(`document.querySelector('.btn-dest').click(); true`);
    await fam.send('Page.bringToFront'); // Uber ist „offen“: Omas App im Hintergrund
    const started = await waitForHelpMessage('bestellt eine Fahrt', 'Fahrt-Start bei ntfy');
    for (const part of ['Ziel: Testziel', 'Fahrtzeit: ca.', 'Standort: https://www.google.com/maps?q=52.5254,13.3796']) {
      if (!started.message.includes(part)) throw new Error(`Fahrt-Start ohne „${part}“: ${started.message}`);
    }
    log(`✓ Fahrt-Start gemeldet: ${started.message.split('\n')[1]}`);
    await setPosition({ lat: target.lat + 0.0005, lng: target.lng });
    await oma.send('Page.bringToFront'); // Oma öffnet die App am Ziel
    const auto = await waitFor(async () => {
      const found = (await helpMessages()).filter((m) => m.title.includes('ist angekommen') && m.message.includes('Automatisch'));
      return found[0] || null;
    }, 'automatische Ankunftsmeldung', 45000, 5000);
    log(`✓ Ankunft am Ziel automatisch erkannt (${auto.message.split('\n')[1]})`);

    // 8) Uber geht nicht auf (Seite bleibt sichtbar): Familie wird informiert
    await oma.evaluate(`document.querySelector('.btn-dest').click(); true`);
    await waitFor(() => oma.evaluate(`document.getElementById('overlay-title').textContent.includes('nicht aufgegangen')`),
      'Hinweis „Uber ist nicht aufgegangen“', 15000);
    await waitForHelpMessage('nicht aufgegangen', 'Meldung „Uber nicht aufgegangen“');
    log('✓ „Uber ist nicht aufgegangen“ an die Familie gemeldet');
    br.close();

    // 9) Einrichtung ist mit dem Familien-Passwort geschützt
    const locked = { ...uberConfig, security: await makeVerifier(password) };
    await oma.evaluate(`localStorage.setItem('oma-taxi-config-v1', ${JSON.stringify(JSON.stringify(locked))}); true`);
    await oma.goto(new URL('einrichten.html', BASE).href);
    const lockState = await oma.evaluate(`[!document.getElementById('lock').hidden, document.getElementById('unlocked').hidden]`);
    if (!lockState[0] || !lockState[1]) throw new Error('Einrichtung ist nicht gesperrt');
    await oma.evaluate(`document.getElementById('unlock-password').value = 'falsch geraten';
      document.getElementById('unlock-form').requestSubmit(); true`);
    await waitFor(() => oma.evaluate(`document.getElementById('unlock-status').textContent.includes('Falsches')`),
      'Einrichtung lehnt falsches Passwort ab');
    if (!(await oma.evaluate(`document.getElementById('unlocked').hidden`))) throw new Error('Einrichtung trotz falschem Passwort offen');
    await oma.evaluate(`document.getElementById('unlock-password').value = ${JSON.stringify(password)};
      document.getElementById('unlock-form').requestSubmit(); true`);
    await waitFor(() => oma.evaluate(`!document.getElementById('unlocked').hidden &&
      document.querySelector('[name=contactName]').value === 'Testperson'`), 'Einrichtung mit richtigem Passwort offen');
    log('✓ Einrichtung: gesperrt, falsches Passwort abgelehnt, richtiges öffnet sie');
    log('\nERGEBNIS: alles funktioniert');
    oma.close();
    fam.close();
  } finally {
    browser.kill();
    await sleep(500);
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Browser hält evtl. noch Dateien */ }
  }
}

main().catch((err) => {
  console.error(`\nFEHLER: ${err.message}`);
  process.exit(1);
});
