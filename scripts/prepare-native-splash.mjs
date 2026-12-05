import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Native Android handoff: Shafa Center logo. The animated Path 28
// logo/progress sequence remains in the first HTML paint.
export function createNativeSplashSvg(logoBase64) {
  if (typeof logoBase64 !== 'string' || !logoBase64.trim()) {
    throw new TypeError('native_splash_logo_must_be_base64');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="432" height="432" viewBox="0 0 432 432">
  <defs>
    <radialGradient id="launchBackground" cx="50%" cy="42%" r="78%">
      <stop offset="0%" stop-color="#F8F7F0"/>
      <stop offset="72%" stop-color="#E9EEE6"/>
      <stop offset="100%" stop-color="#DFE8E0"/>
    </radialGradient>
    <linearGradient id="splashAccent" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#40E0D0"/>
      <stop offset="100%" stop-color="#4096C8"/>
    </linearGradient>
  </defs>
  <rect width="432" height="432" fill="url(#launchBackground)"/>
  <g fill="none" stroke="url(#splashAccent)" stroke-width="2.2" opacity=".24">
    <path d="M-42 92 C52 18 123 26 188 83 S326 153 474 57"/>
    <path d="M-48 126 C49 54 124 62 194 117 S332 188 480 91"/>
    <path d="M-54 344 C43 270 123 278 190 333 S332 404 486 307"/>
    <path d="M-50 378 C50 306 126 314 198 367 S338 438 486 342"/>
  </g>
  <g fill="none" stroke="url(#splashAccent)" stroke-width="1.5" opacity=".14">
    <path d="M-30 52 C72 0 132 10 204 62 S346 126 466 24"/>
    <path d="M-36 414 C64 360 134 370 208 420 S350 486 472 386"/>
  </g>
  <image x="86" y="86" width="260" height="260" preserveAspectRatio="xMidYMid meet" href="data:image/png;base64,${logoBase64}" xlink:href="data:image/png;base64,${logoBase64}"/>
</svg>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputPath = process.argv[2] || '/tmp/path28-native-splash.svg';
  const logoPath = 'public/Label.png';
  const logoBytes = fs.readFileSync(logoPath);
  const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (!logoBytes.subarray(0, 8).equals(pngSignature)) {
    throw new Error('Shafa Center logo must be a valid PNG at public/Label.png');
  }
  const logo = logoBytes.toString('base64');
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, createNativeSplashSvg(logo), 'utf8');
  console.log(`Prepared native Shafa Center splash artwork at ${outputPath}`);
}
