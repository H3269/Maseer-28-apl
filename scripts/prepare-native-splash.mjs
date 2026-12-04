import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function createNativeSplashSvg(logoBase64) {
  if (typeof logoBase64 !== 'string' || !logoBase64.trim()) {
    throw new TypeError('native_splash_logo_must_be_base64');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="432" height="432" viewBox="0 0 432 432">
  <defs>
    <linearGradient id="progress" x1="1" y1="0" x2="0" y2="0">
      <stop offset="0" stop-color="#40E0D0"/>
      <stop offset="1" stop-color="#4096C8"/>
    </linearGradient>
  </defs>
  <image x="86" y="70" width="260" height="260" preserveAspectRatio="xMidYMid meet" href="data:image/webp;base64,${logoBase64}" xlink:href="data:image/webp;base64,${logoBase64}"/>
  <rect x="51" y="350" width="330" height="12" rx="6" fill="#E6F7F8" stroke="#C7E5E8" stroke-width="2"/>
  <rect x="53" y="352" width="214" height="8" rx="4" fill="url(#progress)"/>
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
