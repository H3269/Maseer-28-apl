import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Android's native launch surface is only a brief logo handoff; the animated progress bar belongs to the first HTML paint.
export function createNativeSplashSvg(logoBase64) {
  if (typeof logoBase64 !== 'string' || !logoBase64.trim()) {
    throw new TypeError('native_splash_logo_must_be_base64');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="432" height="432" viewBox="0 0 432 432">
  <image x="86" y="86" width="260" height="260" preserveAspectRatio="xMidYMid meet" href="data:image/webp;base64,${logoBase64}" xlink:href="data:image/webp;base64,${logoBase64}"/>
</svg>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputPath = process.argv[2] || '/tmp/path28-native-splash.svg';
  const logoPath = 'public/assets/splash-logo.webp';
  const logo = fs.readFileSync(logoPath).toString('base64');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, createNativeSplashSvg(logo), 'utf8');
  console.log(`Prepared native Path 28 splash artwork at ${outputPath}`);
}
