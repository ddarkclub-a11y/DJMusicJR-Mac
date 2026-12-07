'use strict';
// Firma "ad hoc" (gratis, sin cuenta de Apple). Sin ella, los Mac con chip Apple dicen que la app "está dañada".
// Con ella, la primera vez macOS avisa de que no puede comprobar al desarrollador: se abre desde
// Ajustes del Sistema > Privacidad y seguridad > "Abrir igualmente" (solo la primera vez).
const { execFileSync } = require('child_process'), path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const app = path.join(ctx.appOutDir, ctx.packager.appInfo.productFilename + '.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
  console.log('firmada ad hoc: ' + app);
};
