// Strompreis-Alarm: baut aus boerse.json (Ampena-Datendienst, Day-Ahead DE-LU, Viertelstunden) ein Bild 1080 x 1350
// im Stil von „Strom heute Nacht“ (Gründer „passt“ 18.11.2026) plus Beitragstext. Postet nichts; entwurf.mjs legt daraus
// einen Buffer-Entwurf an (Gründer-Ja 02.12.2026: Alarm nur als Entwurf, gepostet wird nach Freigabe).
//
// Aufruf:  node alarm.mjs 2026-12-02     (Abend dieses Tages bis Folgetag 22 Uhr)
// Umgebung: BROWSER = Pfad zu Chrome/Edge (sonst Edge unter Windows)
// Rückgabe: 0 gebaut · 2 Preise unvollständig · 4 keine Spitze (unter SCHWELLE_CT), kein Alarm
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
const BROWSER = process.env.BROWSER || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : 'google-chrome');
const BOERSE = 'https://rfbllozwzvzteliquhbs.supabase.co/storage/v1/object/public/ladepunkte/boerse.json';
const SCHWELLE_CT = 50;                 // ab hier Alarm (Viertelstunde)

const berlin = (ms, opt) => new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', ...opt }).format(ms);
const stunde = (ms) => Number(berlin(ms, { hour: 'numeric', hourCycle: 'h23' }).replace(/\D/g, ''));
const uhr = (ms) => berlin(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const komma = (x, n = 1) => x.toFixed(n).replace('.', ',');
const istTag = (ms) => berlin(ms, { year: 'numeric', month: '2-digit', day: '2-digit' }).split('.').reverse().join('-');

const tag = process.argv[2] ?? istTag(Date.now());
const datei = await (await fetch(BOERSE, { cache: 'no-store' })).json();
if (datei.zone !== 'DE-LU' || datei.einheit !== 'EUR/MWh') { console.error('boerse.json unerwartet'); process.exit(2); }

const viertel = datei.punkte.filter(([, v]) => v != null).map(([ms, v]) => ({ ms, ct: v / 10 }));
const proStunde = new Map();
for (const q of viertel) { const h = q.ms - (q.ms % 3600000); const e = proStunde.get(h) ?? []; e.push(q.ct); proStunde.set(h, e); }
const reihe = [...proStunde].filter(([, v]) => v.length === 4).sort((a, b) => a[0] - b[0]).map(([ms, v]) => ({ ms, ct: v.reduce((a, x) => a + x, 0) / 4 }));

const start = reihe.findIndex((r) => istTag(r.ms) === tag && stunde(r.ms) === 18);
if (start < 0 || reihe.length < start + 29) { console.error('Preise bis morgen 22 Uhr noch nicht vollständig.'); process.exit(2); }
const fenster = reihe.slice(start, start + 29);          // 18 Uhr bis Folgetag 22 Uhr
const nacht = fenster.slice(4, 15);                        // 22 bis 8 Uhr
let best = 0, bestSum = Infinity;
for (let i = 0; i + 3 <= nacht.length; i++) { const s = nacht[i].ct + nacht[i + 1].ct + nacht[i + 2].ct; if (s < bestSum) { bestSum = s; best = i; } }
const guenstig = bestSum / 3, von = stunde(nacht[best].ms), bis = (stunde(nacht[best + 2].ms) + 1) % 24;
const morgen = viertel.filter((q) => q.ms >= fenster[6].ms && q.ms < fenster[28].ms + 3600000);
const spitze = morgen.reduce((a, q) => (q.ct > a.ct ? q : a));
if (!Number.isFinite(spitze.ct) || spitze.ct > 150) { console.error(`AUFFÄLLIG: Spitze ${spitze.ct} ct/kWh unplausibel`); process.exit(3); }
if (spitze.ct < SCHWELLE_CT) { console.error(`Keine Spitze: höchstens ${komma(spitze.ct)} ct.`); process.exit(4); }
// Teuer-Fenster nur am Folgetag (ab 0 Uhr): sonst zählt ein teurer Abend heute mit (03.12.2026: „morgen 18–20 Uhr“ statt 7–20 Uhr)
const teuer = fenster.slice(6).filter((r) => r.ct >= 0.6 * spitze.ct);
const teuerVon = stunde(teuer[0].ms), teuerBis = (stunde(teuer[teuer.length - 1].ms) + 1) % 24;
// Kein Vergleich mit früheren Spitzen: Viertelstunde (seit 10/2025) gegen Stundenwerte ist nicht gleichartig (Zentrale -a6, 02.12.2026).
const vergleich = '';

const max = Math.max(...fenster.map((r) => r.ct));
const balken = fenster.map((r, i) => {
  const h = Math.max(6, Math.round((r.ct / max) * 324));
  const an = i >= 4 + best && i < 4 + best + 3, rot = r.ct >= 0.6 * spitze.ct;
  const farbe = an ? '#1b4fe0' : rot ? '#e0412b' : 'rgba(11,18,32,.13)';
  const zeig = stunde(r.ms) % 3 === 0;
  return `<div class="b"><i style="height:${h}px;background:${farbe}"></i><span class="${an ? 'an' : rot ? 'rot' : ''}">${zeig ? stunde(r.ms) : ''}</span></div>`;
}).join('');
const wtag = berlin(spitze.ms, { weekday: 'long' });
const datum = berlin(spitze.ms, { weekday: 'long', day: 'numeric', month: 'long' });
const mark = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="40" viewBox="0 0 51 60"><path d="M0 0 H15 V34 A8.5 8.5 0 0 0 23.5 42.5 H28 V57.5 H23.5 A23.5 23.5 0 0 1 0 34 Z" fill="#0b1220"/><path d="M51 60 H36 V26 A8.5 8.5 0 0 0 27.5 17.5 H23 V2.5 H27.5 A23.5 23.5 0 0 1 51 26 Z" fill="#0b1220"/></svg>`;
const schrift = pathToFileURL(join(hier, 'schrift')).href;

const html = `<!doctype html><html lang="de"><meta charset="utf-8"><style>
@font-face{font-family:AHead;src:url(${schrift}/ArchivoHeadline.ttf)}@font-face{font-family:ASemi;src:url(${schrift}/ArchivoSemi.ttf)}
@font-face{font-family:AText;src:url(${schrift}/ArchivoText.ttf)}@font-face{font-family:ALight;src:url(${schrift}/ArchivoLight.ttf)}
@font-face{font-family:AKicker;src:url(${schrift}/ArchivoKicker.ttf)}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1080px;height:1350px;overflow:hidden}
body{background:linear-gradient(180deg,#eef1f5 0%,#e4e9f0 100%);color:#0b1220;font-family:AText,sans-serif;-webkit-font-smoothing:antialiased;padding:84px 84px 0}
.kicker{font-family:AKicker;font-size:25px;letter-spacing:.16em;color:#b4321f;text-transform:uppercase}
h1{font-family:AHead;font-weight:normal;font-size:92px;line-height:98px;letter-spacing:-3px;margin-top:26px}
.preis{margin-top:22px;display:flex;align-items:baseline;gap:18px}
.preis strong{font-family:ALight;font-weight:normal;font-size:170px;line-height:170px;letter-spacing:-6px;color:#e0412b}
.preis span{font-family:ASemi;font-size:36px;line-height:44px;color:#434d61}
.nacht{margin-top:18px;font-family:ASemi;font-size:44px;letter-spacing:-.6px}.nacht b{font-weight:normal;color:#1b4fe0}
.karte{margin-top:34px;background:#fff;border-radius:44px;padding:40px 36px 26px;box-shadow:0 30px 80px rgba(11,18,32,.09),0 6px 18px rgba(11,18,32,.05)}
.reihe{display:flex;align-items:flex-end;gap:6px;height:360px}
.b{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}
.b i{display:block;width:100%;border-radius:7px}
.b span{font-family:ASemi;font-size:22px;color:#5a6478;margin-top:10px;height:26px}.b span.an{color:#1b4fe0}.b span.rot{color:#e0412b}
.satz{margin-top:30px;font-family:ASemi;font-size:34px;line-height:44px;letter-spacing:-.4px}
.fuss{position:absolute;left:84px;right:84px;bottom:60px;display:flex;align-items:center;justify-content:space-between}
.marke{display:flex;align-items:center;gap:16px;font-family:ASemi;font-size:36px;letter-spacing:-.6px}
.quelle{font-size:21px;line-height:28px;color:#5a6478;text-align:right}
</style><body>
<div class="kicker">Strompreis-Alarm · ${datum}</div>
<h1>Morgen ${uhr(spitze.ms)}&nbsp;Uhr</h1>
<div class="preis"><strong>${komma(spitze.ct)}</strong><span>Cent je kWh<br>an der Börse</span></div>
<p class="nacht">Heute Nacht ${von}–${bis} Uhr: <b>${komma(guenstig)} ct</b></p>
<div class="karte"><div class="reihe">${balken}</div></div>
<p class="satz">${vergleich ? vergleich + ' ' : ''}Mit dynamischem Tarif: heute Nacht laden.<br>Morgen ${teuerVon}–${teuerBis}&nbsp;Uhr nicht.</p>
<div class="fuss"><div class="marke">${mark}Ampena</div><div class="quelle">Börsenpreis Deutschland, ohne Netzentgelt, Steuern, Abgaben<br>Daten: ${datei.quelle} (${datei.lizenz})</div></div>
</body></html>`;

const aus = join(hier, 'ausgabe'); mkdirSync(aus, { recursive: true });
const bilder = join(hier, 'bilder'); mkdirSync(bilder, { recursive: true });
const htmlPfad = join(aus, `alarm-${tag}.html`), pngPfad = join(aus, `alarm-${tag}.png`), jpgPfad = join(bilder, `alarm-${tag}.jpg`);
writeFileSync(htmlPfad, html, 'utf8');
execFileSync(BROWSER, ['--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1080,1350', '--virtual-time-budget=3000', `--screenshot=${pngPfad}`, pathToFileURL(htmlPfad).href], { stdio: 'ignore' });

const sharp = (await import('sharp')).default;
const meta = await sharp(pngPfad).metadata();
if (meta.width !== 1080 || meta.height !== 1350) { console.error(`Bild hat ${meta.width} x ${meta.height}`); process.exit(3); }
await sharp(pngPfad).flatten({ background: '#eef1f5' }).jpeg({ quality: 92, mozjpeg: true }).toFile(jpgPfad);

const text = `Strompreis-Alarm für ${wtag} ⚡\n${uhr(spitze.ms)} Uhr: ${komma(spitze.ct)} ct/kWh an der Börse.${vergleich ? ' ' + vergleich : ''}\nHeute Nacht ${von}–${bis} Uhr: ${komma(guenstig, 0)} ct.\nMit dynamischem Tarif: E-Auto heute Nacht laden, morgen ${teuerVon}–${teuerBis} Uhr nicht.\nBörsenpreis ohne Netzentgelt/Steuern · Quelle ${/SMARD/i.test(datei.quelle) ? 'SMARD' : 'Energy-Charts'}`;
writeFileSync(join(aus, `alarm-${tag}.txt`), text, 'utf8');
const k = { tag, spitze_ct: +spitze.ct.toFixed(2), spitze_um: uhr(spitze.ms), nacht_von: von, nacht_bis: bis, nacht_ct: +guenstig.toFixed(2), bild: `bilder/alarm-${tag}.jpg`, teuer_von: teuerVon, teuer_bis: teuerBis, euro_40kwh_nacht: +(guenstig * 0.4).toFixed(2), euro_40kwh_spitze: +(spitze.ct * 0.4).toFixed(2), zeichen: [...text].length, stand: datei.stand, text };
if (k.zeichen > 280) { console.error(`Text hat ${k.zeichen} Zeichen`); process.exit(3); }
writeFileSync(join(aus, `alarm-${tag}.json`), JSON.stringify(k, null, 1), 'utf8');
console.log(JSON.stringify(k, null, 1));
