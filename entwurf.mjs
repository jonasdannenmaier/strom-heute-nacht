// Strompreis-Alarm als ENTWURF in Buffer anlegen (X, und Instagram, wenn verbunden). Postet nie selbst.
// Gründer-Ja 02.12.2026 (über Zentrale -a6): Alarm-Beiträge entstehen automatisch als Entwurf, gepostet wird nach Freigabe
// (in Buffer unter „Entwürfe“ öffnen und teilen).
//
// Aufruf:  node entwurf.mjs [JJJJ-MM-TT]   (braucht ausgabe/alarm-<Tag>.json von alarm.mjs)
// Umgebung: BUFFER_API_KEY (nie ausgeben), BILD_BASIS (öffentliche Adresse von bilder/), X_KONTO, IG_KONTO, TROCKEN=1
//
// Sicherheit: Liefert Buffer etwas anderes als einen Entwurf zurück (z. B. „scheduled“), wird der Beitrag sofort wieder
// gelöscht und der Lauf endet rot. Der Entwurf trägt zusätzlich einen Termin 7 Tage später, falls Buffer ihn doch einplant.
//
// Rückgabe: 0 angelegt oder schon da · 3 Auffälligkeit · 1 Fehler
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
const berlin = (ms, opt) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...opt }).format(ms);
const istTag = (ms) => berlin(ms, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('.').reverse().join('-');
const auffaellig = (grund) => { console.error(`AUFFÄLLIG: ${grund}`); process.exit(3); };

const tag = process.argv[2] ?? istTag(Date.now());
const TROCKEN = process.env.TROCKEN === '1';
const X_KONTO = (process.env.X_KONTO || 'jonas_ampena').toLowerCase();
const IG_KONTO = (process.env.IG_KONTO || 'getampena').toLowerCase();
const BILD_BASIS = (process.env.BILD_BASIS || '').replace(/\/$/, '');
const SCHLUESSEL = (process.env.BUFFER_API_KEY || '').trim();

const marke = join(hier, 'entwuerfe', `${tag}.json`);
if (existsSync(marke)) { console.log(`${tag}: Alarm-Entwurf schon angelegt (${marke}).`); process.exit(0); }
const k = JSON.parse(readFileSync(join(hier, 'ausgabe', `alarm-${tag}.json`), 'utf8'));
if (k.tag !== tag) auffaellig(`Alarm-Daten gehören zu ${k.tag}, nicht zu ${tag}`);
if (!BILD_BASIS.startsWith('https://')) auffaellig('BILD_BASIS fehlt oder ist nicht https');
const bildUrl = `${BILD_BASIS}/${k.bild}`;

console.log(`${tag}: Alarm-Entwurf. Spitze ${k.spitze_ct} ct um ${k.spitze_um}. Bild ${bildUrl}`);
console.log(k.text);
if (TROCKEN && !SCHLUESSEL) { console.log('TROCKEN ohne Schlüssel: nichts angelegt.'); process.exit(0); }
if (!SCHLUESSEL) auffaellig('BUFFER_API_KEY fehlt');

async function buffer(query, variables = {}) {
  const r = await fetch('https://api.buffer.com', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SCHLUESSEL}` },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(`Buffer ${r.status}: ${JSON.stringify(j.errors ?? j).slice(0, 400)}`);
  return j.data;
}
const ORGS = `query { account { organizations { id } } }`;
const KANAL_LISTE = `query K($organizationId: OrganizationId!) { channels(input: { organizationId: $organizationId }) { id name service type isDisconnected isLocked } }`;
const ERSTELLEN = `mutation P($input: CreatePostInput!) { createPost(input: $input) {
  ... on PostActionSuccess { post { id dueAt status } }
  ... on MutationError { message } } }`;
const LOESCHEN = `mutation D($input: DeletePostInput!) { deletePost(input: $input) { __typename } }`;

// Bild öffentlich erreichbar?
let ok = false;
for (let v = 1; v <= (TROCKEN ? 2 : 12) && !ok; v++) {
  try { const r = await fetch(bildUrl, { cache: 'no-store' }); ok = r.ok && /image\/jpeg/.test(r.headers.get('content-type') || ''); } catch { /* weiter */ }
  if (!ok) await new Promise((f) => setTimeout(f, 10000));
}
if (!ok && !TROCKEN) auffaellig(`Bild nicht öffentlich erreichbar: ${bildUrl}`);

const orgs = (await buffer(ORGS)).account.organizations;
if (orgs.length !== 1) auffaellig(`Buffer hat ${orgs.length} Organisationen; erwartet ist genau eine`);
const kanaele = (await buffer(KANAL_LISTE, { organizationId: orgs[0].id })).channels;
const finde = (dienste, konto) => kanaele.find((c) => dienste.includes(String(c.service).toLowerCase()) && String(c.name).toLowerCase().replace(/^@/, '') === konto && !c.isDisconnected && !c.isLocked);
const x = finde(['twitter', 'x'], X_KONTO);
if (!x) auffaellig(`X-Konto „${X_KONTO}“ nicht in Buffer`);
const ig = finde(['instagram'], IG_KONTO);
const termin = new Date(Date.now() + 7 * 86400000).toISOString();
const bild = [{ image: { url: bildUrl } }];
const auftraege = [{ wo: 'x', input: { channelId: x.id, text: k.text, assets: bild, schedulingType: 'automatic', mode: 'customScheduled', dueAt: termin, saveToDraft: true, aiAssisted: false } }];
if (ig && String(ig.type).toLowerCase() !== 'profile') {
  auftraege.push({ wo: 'instagram', input: { channelId: ig.id, text: k.text, assets: bild, schedulingType: 'automatic', mode: 'customScheduled', dueAt: termin, saveToDraft: true, metadata: { instagram: { type: 'post', shouldShareToFeed: true } }, aiAssisted: false } });
}
if (TROCKEN) { for (const a of auftraege) console.log('TROCKEN, würde als Entwurf anlegen:', a.wo, JSON.stringify({ ...a.input, text: '…' })); process.exit(0); }

const ergebnis = { tag, art: 'alarm-entwurf', spitze_ct: k.spitze_ct, spitze_um: k.spitze_um, bild: bildUrl, text: k.text, entwuerfe: [] };
let fehler = 0;
for (const a of auftraege) {
  try {
    const d = (await buffer(ERSTELLEN, { input: a.input })).createPost;
    if (!d?.post) { fehler++; console.error(`${a.wo}: Buffer lehnt ab: ${d?.message ?? 'ohne Grund'}`); continue; }
    if (d.post.status !== 'draft') {
      fehler++;
      console.error(`${a.wo}: Buffer meldet „${d.post.status}“ statt Entwurf, lösche sofort.`);
      try { await buffer(LOESCHEN, { input: { id: d.post.id } }); console.error(`${a.wo}: gelöscht.`); } catch (e) { console.error(`${a.wo}: LÖSCHEN FEHLGESCHLAGEN (${e.message}), Beitrag ${d.post.id} von Hand in Buffer löschen!`); }
      continue;
    }
    ergebnis.entwuerfe.push({ wo: a.wo, id: d.post.id, status: d.post.status });
    console.log(`${a.wo}: Entwurf ${d.post.id}`);
  } catch (e) { fehler++; console.error(`${a.wo}: ${e.message}`); }
}
if (ergebnis.entwuerfe.length) { mkdirSync(dirname(marke), { recursive: true }); writeFileSync(marke, JSON.stringify(ergebnis, null, 1), 'utf8'); }
process.exit(fehler ? 1 : 0);
