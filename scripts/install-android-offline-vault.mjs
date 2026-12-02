import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const generatedAndroid = path.join(root, 'android');
const sourcePlugin = path.join(root, 'android-native/src/main/java/ir/maseer28/mobile/Path28OfflineVaultPlugin.java');
const javaRoot = path.join(generatedAndroid, 'app/src/main/java');

if (!fs.existsSync(sourcePlugin) || !fs.existsSync(javaRoot)) {
  throw new Error('Android project or Path28OfflineVault native source is missing.');
}

function findFile(directory, name) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const candidate = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = findFile(candidate, name);
      if (found) return found;
    } else if (entry.isFile() && entry.name === name) {
      return candidate;
    }
  }
  return null;
}

const mainActivity = findFile(javaRoot, 'MainActivity.java');
if (!mainActivity) throw new Error('Capacitor MainActivity.java was not generated.');

const packageDirectory = path.join(javaRoot, 'ir/maseer28/mobile');
fs.mkdirSync(packageDirectory, { recursive: true });
fs.copyFileSync(sourcePlugin, path.join(packageDirectory, 'Path28OfflineVaultPlugin.java'));

let activity = fs.readFileSync(mainActivity, 'utf8');
if (!activity.includes('Path28OfflineVaultPlugin')) {
  const packageMatch = activity.match(/^package\s+[A-Za-z0-9_.]+\s*;/m);
  if (!packageMatch) throw new Error('MainActivity package declaration not found.');
  activity = activity.replace(packageMatch[0], packageMatch[0]
    + '\n\nimport android.os.Bundle;\nimport ir.maseer28.mobile.Path28OfflineVaultPlugin;');
  const classMatch = activity.match(/public\s+class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/);
  if (!classMatch) throw new Error('Unexpected Capacitor MainActivity class shape.');
  activity = activity.replace(classMatch[0], classMatch[0]
    + '\n    @Override\n    public void onCreate(Bundle savedInstanceState) {\n'
    + '        registerPlugin(Path28OfflineVaultPlugin.class);\n'
    + '        super.onCreate(savedInstanceState);\n'
    + '    }\n');
  fs.writeFileSync(mainActivity, activity, 'utf8');
}

const manifestPath = path.join(generatedAndroid, 'app/src/main/AndroidManifest.xml');
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (/<application\b[^>]*\bandroid:allowBackup=/s.test(manifest)) {
  manifest = manifest.replace(/(<application\b[^>]*\bandroid:allowBackup=)["'][^"']*["']/s, '$1"false"');
} else {
  manifest = manifest.replace(/<application\b/, '<application android:allowBackup="false" android:fullBackupContent="false"');
}
if (!manifest.includes('android:allowBackup="false"')) {
  throw new Error('Android backup exclusion could not be enforced.');
}
if (!manifest.includes('android:dataExtractionRules="@xml/path28_data_extraction_rules"')) {
  manifest = manifest.replace(/android:allowBackup="false"/, 'android:allowBackup="false" android:dataExtractionRules="@xml/path28_data_extraction_rules"');
}
const xmlDirectory = path.join(generatedAndroid, 'app/src/main/res/xml');
fs.mkdirSync(xmlDirectory, { recursive: true });
fs.writeFileSync(path.join(xmlDirectory, 'path28_data_extraction_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </device-transfer>
</data-extraction-rules>
`, 'utf8');
fs.writeFileSync(manifestPath, manifest, 'utf8');

console.log('Installed Path28OfflineVault (Android Keystore AES-GCM + installation signing key); app backup disabled.');
