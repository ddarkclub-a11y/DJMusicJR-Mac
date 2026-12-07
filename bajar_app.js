'use strict';
// Mete en web/ la app de DJ Music JR que va DENTRO del instalador de Mac.
// Baja de la web rjdj_linux.tar.gz + linux.json y solo la usa si la firma del autor es buena.
// Uso: node bajar_app.js            (desde la web)
//      node bajar_app.js paquete.tar.gz linux.json   (archivos locales, para probar)
const fs = require('fs'), path = require('path');
const { firmaOk, sha256, leerTarGz, pedir } = require('./comun');

(async () => {
  let tgz, info;
  if (process.argv[2]) { tgz = fs.readFileSync(process.argv[2]); info = JSON.parse(fs.readFileSync(process.argv[3], 'utf8').replace(/^﻿/, '')); }
  else {
    info = JSON.parse((await pedir('/descargas/linux.json?x=' + Date.now())).cuerpo.toString('utf8').replace(/^﻿/, ''));
    const r = await pedir('/descargas/rjdj_linux.tar.gz?x=' + Date.now(), { espera: 300000 }); if (r.estado !== 200) throw new Error('no se baja el paquete (' + r.estado + ')'); tgz = r.cuerpo;
  }
  if (sha256(tgz) !== String(info.sha256).toLowerCase()) throw new Error('el paquete no coincide con linux.json');
  if (!firmaOk(tgz, info.firma)) throw new Error('el paquete NO está firmado por el autor de DJ Music JR');
  const dst = path.join(__dirname, 'web'); fs.rmSync(dst, { recursive: true, force: true });
  let n = 0;
  for (const f of leerTarGz(tgz)) {
    if (!f.nombre.startsWith('rjdj/') || f.nombre.split('/').includes('..')) continue;
    const rel = f.nombre.slice(5); if (!(rel.startsWith('app/') || rel === 'version.txt')) continue;
    const d = path.join(dst, rel); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.writeFileSync(d, f.datos); n++;
  }
  const v = fs.readFileSync(path.join(dst, 'version.txt'), 'utf8').trim();
  if (+v !== +info.numero || !fs.existsSync(path.join(dst, 'app', 'index.html'))) throw new Error('paquete raro');
  fs.mkdirSync(path.join(__dirname, 'build'), { recursive: true }); fs.copyFileSync(path.join(dst, 'app', 'icono-512.png'), path.join(__dirname, 'build', 'icon.png'));
  console.log('App de DJ Music JR beta ' + v + ' lista (' + n + ' archivos, firma del autor comprobada)');
})().catch(e => { console.error('ERROR: ' + e.message); process.exit(1); });
