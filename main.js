'use strict';
// =====================================================================================
//  DJ Music JR para Mac (Electron). Gratis y sin tienda de Apple.
//   - Sirve la app SOLO para este ordenador (127.0.0.1) y la abre en su propia ventana (motor Chromium:
//     mesas MIDI, láser por Bluetooth y audio igual que en Windows).
//   - Se ACTUALIZA SOLA: baja la versión nueva de la web, comprueba la firma del autor y la usa al volver a abrir.
//   - La app es la misma que la de Linux (rjdj_linux.tar.gz). Este programa casi nunca cambia.
// =====================================================================================
const { app, BrowserWindow, Menu, session, shell, dialog } = require('electron');
const fs = require('fs'), path = require('path'), http = require('http');
const { WEB, firmaOk, sha256, leerTarGz, pedir } = require('./comun');

const PRUEBA = process.env.RJDJ_PRUEBA === '1';   // la usa GitHub al construir: abre, mira que no haya errores y se cierra
const PUERTOS = [47831, 47832, 47833];
const INCLUIDA = path.join(__dirname, 'web');                                    // la versión que trae el instalador
const VERSIONES = () => path.join(app.getPath('userData'), 'versiones');          // las que se bajan solas
const leerVersion = c => { try { return parseInt(fs.readFileSync(path.join(c, 'version.txt'), 'utf8').trim(), 10) || 0; } catch (e) { return 0; } };

app.setName('DJ Music JR');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('enable-experimental-web-platform-features');   // Web Bluetooth y Web Serial completos
if (!PRUEBA && !app.requestSingleInstanceLock()) app.quit();

// ---------------------------------------------------------------- qué versión se usa: la más nueva que esté entera
function carpetaApp() {
  let mejor = INCLUIDA, num = leerVersion(INCLUIDA);
  try {
    for (const x of fs.readdirSync(VERSIONES())) { if (!/^\d+$/.test(x)) continue; const c = path.join(VERSIONES(), x);
      if (+x > num && leerVersion(c) === +x && fs.existsSync(path.join(c, 'app', 'index.html'))) { mejor = c; num = +x; } }
  } catch (e) {}
  return { carpeta: path.join(mejor, 'app'), version: num };
}
let USO = null;

// ---------------------------------------------------------------- actualización automática (firmada por el autor)
async function bajarActualizacion() {
  const info = JSON.parse((await pedir('/descargas/linux.json?x=' + Date.now())).cuerpo.toString('utf8').replace(/^﻿/, ''));
  const n = parseInt(info.numero, 10); if (!(n > Math.max(USO.version, carpetaApp().version))) return false;
  const r = await pedir('/descargas/rjdj_linux.tar.gz?x=' + Date.now(), { espera: 180000 });
  if (r.estado !== 200 || sha256(r.cuerpo) !== String(info.sha256 || '').toLowerCase() || !firmaOk(r.cuerpo, info.firma)) throw new Error('la actualización no está firmada por DJ Music JR: no se instala');
  const tmp = path.join(VERSIONES(), '.bajando'); fs.rmSync(tmp, { recursive: true, force: true });
  for (const f of leerTarGz(r.cuerpo)) {
    if (!f.nombre.startsWith('rjdj/') || f.nombre.split('/').includes('..')) continue;
    const rel = f.nombre.slice(5); if (!(rel.startsWith('app/') || rel === 'version.txt')) continue;
    const dst = path.join(tmp, rel); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, f.datos);
  }
  if (leerVersion(tmp) !== n || !fs.existsSync(path.join(tmp, 'app', 'index.html'))) { fs.rmSync(tmp, { recursive: true, force: true }); throw new Error('paquete raro'); }
  const fin = path.join(VERSIONES(), String(n)); fs.rmSync(fin, { recursive: true, force: true }); fs.renameSync(tmp, fin);
  for (const x of fs.readdirSync(VERSIONES())) if (/^\d+$/.test(x) && +x < n && +x !== USO.version) fs.rmSync(path.join(VERSIONES(), x), { recursive: true, force: true });   // se guardan solo la abierta y la nueva
  return n;
}
async function vigilar() {
  for (;;) { let espera = 1800000;
    try { const n = await bajarActualizacion(); if (n && ventana && !ventana.isDestroyed()) ventana.webContents.executeJavaScript(`window.RafaDJ && RafaDJ.aviso && RafaDJ.aviso(${JSON.stringify('⬇ DJ Music JR se ha actualizado a la beta ' + n + ': lo nuevo sale la próxima vez que lo abras')})`).catch(() => {}); }
    catch (e) { espera = 180000; }   // sin internet o bloqueo: se vuelve a mirar en 3 min
    await new Promise(r => setTimeout(r, espera)); }
}

// ---------------------------------------------------------------- servidor solo para este ordenador
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.ico': 'image/x-icon', '.gif': 'image/gif',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm', '.onnx': 'application/octet-stream' };
function contestar(res, estado, tipo, cuerpo) { res.writeHead(estado, { 'Content-Type': tipo, 'Content-Length': cuerpo.length, 'Cache-Control': 'no-cache' }); res.end(cuerpo); }
async function pasar(req, res, datos) {   // textos traducidos: los da la web
  try { const r = await pedir(req.url, { metodo: datos ? 'POST' : 'GET', datos, tipo: req.headers['content-type'], espera: 25000 }); contestar(res, r.estado, r.tipo, r.cuerpo); }
  catch (e) { contestar(res, 503, 'application/json', Buffer.from('{"ok":false}')); }
}
function servidor(req, res) {
  const host = String(req.headers.host || '').split(':')[0];
  if (host !== 'localhost' && host !== '127.0.0.1') { res.writeHead(403); return res.end(); }   // que ninguna web ajena use este servidor
  const ruta = decodeURIComponent(req.url.split('?')[0]);
  if (req.method === 'POST') {
    if (!ruta.startsWith('/api/traducir_ui')) { res.writeHead(404); return res.end(); }
    const tr = []; let n = 0; req.on('data', x => { n += x.length; if (n > 200000) req.destroy(); else tr.push(x); }); req.on('end', () => pasar(req, res, Buffer.concat(tr))); return;
  }
  if (ruta === '/rjdj-id') return contestar(res, 200, 'text/plain', Buffer.from('rjdj'));
  if (ruta === '/api/puente_estado') return contestar(res, 200, 'application/json', Buffer.from('{"ok":true,"emparejado":false}'));
  if (ruta === '/rjdj-version') {
    return pedir('/descargas/version.json').then(r => { const v = JSON.parse(r.cuerpo.toString('utf8').replace(/^﻿/, '')).version; return parseInt(String(v).split(' ').pop(), 10) || 0; }).catch(() => 0)
      .then(ultima => contestar(res, 200, 'application/json', Buffer.from(JSON.stringify({ actual: USO.version, ultima, mac: true }))));
  }
  if (ruta.startsWith('/api/textos_ui')) return pasar(req, res, null);
  let f = path.normalize(path.join(USO.carpeta, ruta)); if (!f.startsWith(USO.carpeta)) { res.writeHead(403); return res.end(); }
  fs.stat(f, (e, st) => {
    if (!e && st.isDirectory()) f = path.join(f, 'index.html');
    fs.readFile(f, (e2, d) => { if (e2) { res.writeHead(404); return res.end(); } contestar(res, 200, TIPOS[path.extname(f).toLowerCase()] || 'application/octet-stream', d); });
  });
}
function arrancarServidor() {
  return new Promise((ok, ko) => { let i = 0;
    const probar = () => { if (i >= PUERTOS.length) return ko(new Error('los puertos ' + PUERTOS.join(', ') + ' están ocupados'));
      const p = PUERTOS[i++], s = http.createServer(servidor); s.once('error', probar); s.listen(p, '127.0.0.1', () => ok(p)); };
    probar(); });
}

// ---------------------------------------------------------------- permisos: mesas MIDI, micro, Bluetooth (láser), USB/serie (luces)
const PERMITIDOS = new Set(['midi', 'midiSysex', 'media', 'audioCapture', 'bluetooth', 'hid', 'serial', 'usb', 'fullscreen', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'storage-access', 'persistent-storage', 'speaker-selection']);
function permisos(ses) {
  ses.setPermissionRequestHandler((wc, p, cb) => cb(PERMITIDOS.has(p)));
  ses.setPermissionCheckHandler((wc, p) => PERMITIDOS.has(p));
  ses.setDevicePermissionHandler(() => true);
  ses.on('select-hid-device', (e, d, cb) => { e.preventDefault(); cb(d.deviceList[0] ? d.deviceList[0].deviceId : ''); });
  ses.on('select-serial-port', (e, lista, wc, cb) => { e.preventDefault(); cb(lista[0] ? lista[0].portId : ''); });
  ses.on('select-usb-device', (e, d, cb) => { e.preventDefault(); cb(d.deviceList[0] ? d.deviceList[0].deviceId : undefined); });
}
// el buscador de Bluetooth: la app ya pide solo los aparatos que le valen (láser); se elige el primero que aparezca
function bluetooth(wc) {
  let cb = null, reloj = 0;
  wc.on('select-bluetooth-device', (e, lista, callback) => {
    e.preventDefault();
    if (cb !== callback) { cb = callback; clearTimeout(reloj); reloj = setTimeout(() => { if (cb) { cb(''); cb = null; } }, 25000); }
    if (lista.length && cb) { const c = cb; cb = null; clearTimeout(reloj); setTimeout(() => c(lista[0].deviceId), 600); }
  });
}

// ---------------------------------------------------------------- ventana y menú (en Mac hace falta para copiar/pegar)
let ventana = null; const errores = [];
function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'DJ Music JR', submenu: [{ role: 'about', label: 'Acerca de DJ Music JR' }, { type: 'separator' }, { role: 'hide', label: 'Ocultar DJ Music JR' }, { role: 'hideOthers', label: 'Ocultar otros' }, { role: 'unhide', label: 'Mostrar todo' }, { type: 'separator' }, { role: 'quit', label: 'Salir de DJ Music JR' }] },
    { label: 'Edición', submenu: [{ role: 'undo', label: 'Deshacer' }, { role: 'redo', label: 'Rehacer' }, { type: 'separator' }, { role: 'cut', label: 'Cortar' }, { role: 'copy', label: 'Copiar' }, { role: 'paste', label: 'Pegar' }, { role: 'selectAll', label: 'Seleccionar todo' }] },
    { label: 'Ver', submenu: [{ role: 'reload', label: 'Volver a cargar' }, { role: 'togglefullscreen', label: 'Pantalla completa' }, { role: 'resetZoom', label: 'Tamaño real' }, { role: 'zoomIn', label: 'Ampliar' }, { role: 'zoomOut', label: 'Reducir' }] },
    { label: 'Ventana', submenu: [{ role: 'minimize', label: 'Minimizar' }, { role: 'zoom', label: 'Zoom' }, { role: 'front', label: 'Traer todo al frente' }] },
    { label: 'Ayuda', submenu: [{ label: 'Web de DJ Music JR', click: () => shell.openExternal(WEB) }] }]));
}
async function abrir() {
  USO = carpetaApp();
  let puerto; try { puerto = await arrancarServidor(); } catch (e) { if (PRUEBA) { console.log('PRUEBA MAL: ' + e.message); app.exit(1); } dialog.showErrorBox('DJ Music JR no puede arrancar', e.message); return app.quit(); }
  permisos(session.defaultSession); menu();
  ventana = new BrowserWindow({ width: 1440, height: 900, show: false, title: 'DJ Music JR', backgroundColor: '#07040d', webPreferences: { backgroundThrottling: false, spellcheck: false } });
  bluetooth(ventana.webContents);
  ventana.webContents.on('console-message', e => { const m = String(e.message || ''); if (/Uncaught|unhandled/i.test(m)) errores.push(m.slice(0, 200)); });
  ventana.webContents.on('render-process-gone', (e, d) => errores.push('la ventana se ha cerrado sola: ' + (d && d.reason)));
  ventana.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });   // los enlaces se abren en el navegador
  ventana.once('ready-to-show', () => { ventana.maximize(); if (!PRUEBA) ventana.show(); });
  ventana.on('closed', () => { ventana = null; });
  await ventana.loadURL('http://localhost:' + puerto + '/');
  if (PRUEBA) return prueba();
  vigilar();
}
// ---------------------------------------------------------------- prueba al construir (GitHub, en un Mac de verdad)
async function prueba() {
  await new Promise(r => setTimeout(r, 9000));
  let r = {}; try { r = await ventana.webContents.executeJavaScript(`({ platos: !!(window.RafaDJ && RafaDJ.decks && RafaDJ.decks.A), audio: !!(window.RafaDJ && RafaDJ.AC), midi: typeof navigator.requestMIDIAccess === 'function', bt: !!navigator.bluetooth, sampler: !!window.Sampler, ritmos: !!window.Ritmos })`); } catch (e) { r = { error: String(e) }; }
  if (process.env.RJDJ_FOTO) { try { fs.writeFileSync(process.env.RJDJ_FOTO, (await ventana.webContents.capturePage()).toPNG()); } catch (e) {} }
  r.version = USO.version; r.errores = errores.slice(0, 5); const bien = !r.error && r.platos && r.audio && r.midi && !errores.length;
  console.log((bien ? 'PRUEBA BIEN ' : 'PRUEBA MAL ') + JSON.stringify(r)); app.exit(bien ? 0 : 1);
}

app.on('second-instance', () => { if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.focus(); } });
app.on('window-all-closed', () => app.quit());   // al cerrar la ventana se cierra el programa (como en Windows)
app.whenReady().then(abrir);
