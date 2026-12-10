import fs from 'node:fs';
import path from 'node:path';
const javaRoot = path.join(process.cwd(), 'android/app/src/main/java');
function findFile(directory, name) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const candidate = path.join(directory, entry.name);
    if (entry.isDirectory()) { const found = findFile(candidate, name); if (found) return found; }
    else if (entry.isFile() && entry.name === name) return candidate;
  }
  return null;
}
if (!fs.existsSync(javaRoot)) throw new Error('Generated Android Java source directory is missing.');
const mainActivity = findFile(javaRoot, 'MainActivity.java');
if (!mainActivity) throw new Error('Generated Capacitor MainActivity.java is missing.');
let source = fs.readFileSync(mainActivity, 'utf8');
const packageMatch = source.match(/^package\s+[A-Za-z0-9_.]+\s*;/m);
if (!packageMatch) throw new Error('MainActivity package declaration not found.');
for (const line of ['import android.view.View;','import androidx.core.graphics.Insets;','import androidx.core.view.ViewCompat;','import androidx.core.view.WindowCompat;','import androidx.core.view.WindowInsetsCompat;']) {
  if (!source.includes(line)) source = source.replace(packageMatch[0], packageMatch[0] + '\n' + line);
}
if (!source.includes('WindowCompat.setDecorFitsSystemWindows(getWindow(), false)')) {
  const marker = 'super.onCreate(savedInstanceState);';
  if (!source.includes(marker)) throw new Error('MainActivity onCreate lifecycle marker not found.');
  source = source.replace(marker, marker + '\n        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);\n        applyPath28WindowInsets();');
}
if (!source.includes('private void applyPath28WindowInsets()')) {
  const method = [
    '    private void applyPath28WindowInsets() {',
    '        View content = findViewById(android.R.id.content);',
    '        if (content == null) return;',
    '        final int baseLeft = content.getPaddingLeft();',
    '        final int baseTop = content.getPaddingTop();',
    '        final int baseRight = content.getPaddingRight();',
    '        final int baseBottom = content.getPaddingBottom();',
    '        ViewCompat.setOnApplyWindowInsetsListener(content, (view, windowInsets) -> {',
    '            Insets systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());',
    '            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());',
    '            int bottomInset = Math.max(systemBars.bottom, ime.bottom);',
    '            view.setPadding(baseLeft + systemBars.left, baseTop + systemBars.top, baseRight + systemBars.right, baseBottom + bottomInset);',
    '            return WindowInsetsCompat.CONSUMED;',
    '        });',
    '        ViewCompat.requestApplyInsets(content);',
    '    }'
  ].join('\n');
  const end = source.lastIndexOf('}');
  if (end < 0) throw new Error('MainActivity closing brace not found.');
  source = source.slice(0, end) + method + '\n' + source.slice(end);
}
fs.writeFileSync(mainActivity, source, 'utf8');
console.log('Configured adaptive Android system-bar, display-cutout, and keyboard insets.');
