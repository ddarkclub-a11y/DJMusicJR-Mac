'use strict';
// DJ Music JR para Mac — piezas comunes: firma del autor, descomprimir el paquete y pedir a la web.
// La app (los archivos de la ventana) es la MISMA que la de Linux: viene en rjdj_linux.tar.gz, firmado por el autor.
const crypto = require('crypto'), zlib = require('zlib'), https = require('https'), tls = require('tls');

const WEB = 'https://rjdj.rjdj.workers.dev', HOST = 'rjdj.rjdj.workers.dev';
// clave PÚBLICA del autor: solo se instala lo que él ha firmado (la privada nunca sale de su PC)
const CLAVE_PUBLICA = '<RSAKeyValue><Modulus>z7X+dbSc8BV0HSG5XJ6cfzE+d8kKxAs0y/vvFZPviJR7h6DPTcxHcKR8etuVFU7lG1+6aCzwT2FpdVYO6sXuIigbpfml36UBAu1is7MOiPWZWVqGl+4ATv+kEb1S9c30uk0SOoE+EejiSA3R6H0IAwsGlR/Xp3fJpuTNphULS3IRZ5b0Ak0kfFDfhtk8Xp6BsMdUNodbkO40pnajSvUV852UQBibBZwN8HSXnngH4az6866RyprbXtZUBR9CKyDy0c85eYJX/yp5JBP59ErvKbK7I1Kv4Dul/l4SulSE3I24IPMDz7mhUPYYz7xVWcWjzqOZihp6GKMvbgPtvEPOrhSYnXtwmXWXeienyrltOe0xPbeFdLquE2YbOwhe2BTYolX8O3jtqZ6fihGK1DVRyrSYqzhNVficIlXdgK9uGg2L+Cq9s8/W8l8lE5ybY+o2p5WwciLjT2zCPjeR5GuFYxZtAf9GA5G1/jwVt5PNArt2RkBQtkCxqbynMfKkueJl</Modulus><Exponent>AQAB</Exponent></RSAKeyValue>';

const b64url = s => s.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function claveNode() {
  const m = /<Modulus>([^<]+)<\/Modulus>.*<Exponent>([^<]+)<\/Exponent>/s.exec(CLAVE_PUBLICA);
  if (!m || m[1].startsWith('__')) return null;
  return crypto.createPublicKey({ key: { kty: 'RSA', n: b64url(m[1]), e: b64url(m[2]) }, format: 'jwk' });
}
// RSA PKCS#1 v1.5 + SHA-256 (igual que construir_linux.py y el lanzador de Linux)
function firmaOk(datos, firmaB64) {
  const k = claveNode(); if (!k || !firmaB64) return false;
  try { return crypto.verify('sha256', datos, { key: k, padding: crypto.constants.RSA_PKCS1_PADDING }, Buffer.from(firmaB64, 'base64')); } catch (e) { return false; }
}
const sha256 = d => crypto.createHash('sha256').update(d).digest('hex');

// tar.gz -> [{ nombre, datos }] (formato GNU, con nombres largos ././@LongLink)
function leerTarGz(gz) {
  const t = zlib.gunzipSync(gz), out = []; let i = 0, largo = null;
  const txt = (o, n) => t.toString('utf8', o, o + n).replace(/\0.*$/s, '');
  while (i + 512 <= t.length) {
    if (t[i] === 0) break;
    const nombre = largo || txt(i, 100), tam = parseInt(txt(i + 124, 12).trim() || '0', 8), tipo = String.fromCharCode(t[i + 156] || 48), ini = i + 512;
    largo = null;
    if (tipo === 'L') largo = t.toString('utf8', ini, ini + tam).replace(/\0.*$/s, '');
    else if (tipo === '0' || tipo === '\0') out.push({ nombre, datos: t.subarray(ini, ini + tam) });
    i = ini + Math.ceil(tam / 512) * 512;
  }
  return out;
}

// pedir a la web; si la compañía de internet bloquea la dirección normal (pasa en España con el fútbol), se entra por otras de Cloudflare
const PUERTAS = ['104.18.1.1', '104.21.1.1', '162.159.140.1', '172.64.80.1', '188.114.98.0', '104.17.1.1'];
let bloqueo = 0;
function pedirUna(ruta, { metodo = 'GET', datos = null, tipo = null, espera = 15000, ip = null } = {}) {
  return new Promise((ok, ko) => {
    const cab = { 'User-Agent': 'RJDJ-Mac' }; if (tipo) cab['Content-Type'] = tipo; if (datos) cab['Content-Length'] = datos.length;
    const o = { host: HOST, path: ruta, method: metodo, headers: cab, timeout: espera };
    if (ip) o.createConnection = (_, cb) => tls.connect({ host: ip, port: 443, servername: HOST }, cb);
    const r = https.request(o, res => { const tr = []; res.on('data', x => tr.push(x)); res.on('end', () => ok({ estado: res.statusCode, tipo: res.headers['content-type'] || 'application/json', cuerpo: Buffer.concat(tr) })); });
    r.on('timeout', () => r.destroy(new Error('tiempo agotado'))); r.on('error', ko); if (datos) r.write(datos); r.end();
  });
}
async function pedir(ruta, opc = {}) {
  if (Date.now() - bloqueo > 900000) { try { return await pedirUna(ruta, opc); } catch (e) { bloqueo = Date.now(); } }
  let ultimo; for (const ip of PUERTAS) { try { return await pedirUna(ruta, Object.assign({}, opc, { ip })); } catch (e) { ultimo = e; } }
  throw new Error('no se llega a la web (' + (ultimo && ultimo.message) + ')');
}

module.exports = { WEB, CLAVE_PUBLICA, firmaOk, sha256, leerTarGz, pedir };
