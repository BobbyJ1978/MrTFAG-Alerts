import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const appMainDir = path.join(androidRoot, 'app', 'src', 'main');
const resDir = path.join(appMainDir, 'res');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const javaPkgDir = path.join(appMainDir, 'java', 'com', 'mrtfag', 'alerts');
const templateDir = path.resolve(process.cwd(), 'android-src');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Network security config: enforce HTTPS everywhere (no cleartext external traffic)
const xmlDir = path.join(resDir, 'xml');
fs.mkdirSync(xmlDir, { recursive: true });
const netSecXml = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false" />
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`;
fs.writeFileSync(path.join(xmlDir, 'network_security_config.xml'), netSecXml, 'utf8');

// 2. Patch AndroidManifest.xml with required permissions, networkSecurityConfig, and ForegroundService
let manifest = fs.readFileSync(manifestPath, 'utf8');

if (!manifest.includes('android:networkSecurityConfig')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
  );
}

const requiredPermissions = [
  'android.permission.INTERNET',
  'android.permission.WAKE_LOCK',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.VIBRATE',
  'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
];

for (const perm of requiredPermissions) {
  if (!manifest.includes(perm)) {
    manifest = manifest.replace(
      '<application',
      `<uses-permission android:name="${perm}" />\n\n    <application`
    );
  }
}

if (!manifest.includes('MrTFAGForegroundService')) {
  const serviceDecl = `        <service
            android:name=".MrTFAGForegroundService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="dataSync" />
    </application>`;
  manifest = manifest.replace('</application>', serviceDecl);
}

fs.writeFileSync(manifestPath, manifest, 'utf8');

// 3. Install native Java sources (ForegroundService, Native Plugin, MainActivity)
fs.mkdirSync(javaPkgDir, { recursive: true });
for (const fileName of [
  'MainActivity.java',
  'MrTFAGForegroundService.java',
  'MrTFAGNativePlugin.java',
]) {
  const srcPath = path.join(templateDir, fileName);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(javaPkgDir, fileName));
  }
}

// 4. Copy bundled alarm WAV sounds into res/raw/
const rawTargetDir = path.join(resDir, 'raw');
const rawSourceDir = path.join(templateDir, 'raw');
fs.mkdirSync(rawTargetDir, { recursive: true });
if (fs.existsSync(rawSourceDir)) {
  for (const wavName of fs.readdirSync(rawSourceDir)) {
    if (wavName.endsWith('.wav')) {
      fs.copyFileSync(path.join(rawSourceDir, wavName), path.join(rawTargetDir, wavName));
    }
  }
}

// 5. Remove Capacitor's adaptive icon XMLs (mipmap-anydpi-v26) so the circular transparent coin shows cleanly without a black box
for (const entry of fs.readdirSync(resDir)) {
  if (entry.startsWith('mipmap-anydpi')) {
    fs.rmSync(path.join(resDir, entry), { recursive: true, force: true });
  }
}

// Also remove any adaptive background/foreground XML files if present in drawable
const drawableDir = path.join(resDir, 'drawable');
if (fs.existsSync(drawableDir)) {
  for (const file of ['ic_launcher_background.xml', 'ic_launcher_foreground.xml']) {
    const p = path.join(drawableDir, file);
    if (fs.existsSync(p)) fs.rmSync(p, { force: true });
  }
}

// Copy crisp density-matched circular transparent PNG icons into mipmap-* folders
const densityMap = [
  ['mipmap-mdpi', 'ic_launcher_mdpi.png'],
  ['mipmap-hdpi', 'ic_launcher_hdpi.png'],
  ['mipmap-xhdpi', 'ic_launcher_xhdpi.png'],
  ['mipmap-xxhdpi', 'ic_launcher_xxhdpi.png'],
  ['mipmap-xxxhdpi', 'ic_launcher_xxxhdpi.png'],
];

const iconsSourceDir = path.join(templateDir, 'icons');
for (const [density, srcFile] of densityMap) {
  const targetDir = path.join(resDir, density);
  fs.mkdirSync(targetDir, { recursive: true });
  const srcPath = path.join(iconsSourceDir, srcFile);
  const fallback = path.resolve(process.cwd(), 'public', 'pwa-512x512.png');
  const iconToCopy = fs.existsSync(srcPath) ? srcPath : fallback;
  if (fs.existsSync(iconToCopy)) {
    fs.copyFileSync(iconToCopy, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(iconToCopy, path.join(targetDir, 'ic_launcher_round.png'));
  }
  const staleFg = path.join(targetDir, 'ic_launcher_foreground.png');
  if (fs.existsSync(staleFg)) fs.rmSync(staleFg, { force: true });
}

console.log('Configured standalone Android permissions, ForegroundService, raw WAV alarm sounds, and transparent circular MrTFAG icons.');
