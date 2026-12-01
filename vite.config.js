import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const PRIVATE_PUBLIC_FILES = new Set([
  'content/path-content.json',
  'content/daily-text-overrides.v1.json',
]);
const PRIVATE_PUBLIC_PREFIXES = [
  'content/books/',
];

function isPrivatePublicAsset(relativePath) {
  return PRIVATE_PUBLIC_FILES.has(relativePath)
    || PRIVATE_PUBLIC_PREFIXES.some((prefix) => relativePath.startsWith(prefix));
}

function safePublicAssets() {
  return {
    name: 'path28-safe-public-assets-only',
    apply: 'build',
    generateBundle() {
      const root = path.resolve(process.cwd(), 'public');
      const walk = (directory, prefix = '') => {
        for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
          const absolute = path.join(directory, entry.name);
          const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
          if (entry.isDirectory()) {
            walk(absolute, relative);
          } else if (entry.isFile() && !isPrivatePublicAsset(relative)) {
            this.emitFile({
              type: 'asset',
              fileName: relative,
              source: fs.readFileSync(absolute),
            });
          }
        }
      };
      walk(root);
    },
  };
}

function offlineAssetManifest() {
  return {
    name: 'path28-offline-asset-manifest',
    generateBundle(_options, bundle) {
      const root = process.cwd();
      const seed = JSON.parse(fs.readFileSync(path.join(root, 'public/content/library.seed.json'), 'utf8'));
      const index = JSON.parse(fs.readFileSync(path.join(root, 'public/content/runtime-v1/index.json'), 'utf8'));
      const files = new Set();
      for (const [fileName, item] of Object.entries(bundle)) {
        if (item && (item.type === 'chunk' || item.type === 'asset')) files.add(fileName);
      }
      files.add('content/runtime-v1/index.json');
      files.add('content/library.seed.json');
      files.add('manifest.webmanifest');
      files.add('Label.png');
      for (const topic of index.topics || []) {
        if (topic.basePath) files.add('content/runtime-v1/' + topic.basePath);
      }
      for (const book of seed.books || []) {
        if (book.file) files.add(book.file);
        if (book.cover) files.add(book.cover);
        if (book.libraryCover) files.add(book.libraryCover);
      }
      this.emitFile({
        type: 'asset',
        fileName: 'offline-assets.json',
        source: JSON.stringify({ schema: 2, version: 'path28-free-preview-assets-v2', files: [...files].sort() }),
      });
    },
  };
}

const basePath = process.env.VITE_BASE_PATH || './';
if (basePath !== './' && basePath !== '/' && !/^\/[A-Za-z0-9/_-]*\/$/.test(basePath)) {
  throw new Error('VITE_BASE_PATH must be ./, /, or a safe absolute path ending in /.');
}

export default defineConfig({
  base: basePath,
  // Do not let Vite copy the public directory wholesale. The source of paid
  // content remains in the private repository for the content API only.
  publicDir: false,
  plugins: [react(), safePublicAssets(), offlineAssetManifest()],
  build: { target: 'es2020', sourcemap: false },
});
