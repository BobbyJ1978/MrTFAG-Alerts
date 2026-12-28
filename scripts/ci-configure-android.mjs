import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const appMainDir = path.join(androidRoot, 'app', 'src', 'main');
const resDir = path.join(appMainDir, 'res');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const javaPkgDir = path.join(appMainDir, 'java', 'com', 'mrtfag', 'alerts');
const templateJavaDir = path.resolve(process.cwd(), 'android-src');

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
  const srcPath = path.join(templateJavaDir, fileName);
  if (fs.existsSync(srcPath)) {
    fs.copyFileSync(srcPath, path.join(javaPkgDir, fileName));
  }
}

// 4. Copy MrTFAG Alerts coin icons into Android mipmap launcher folders
const largeIcon = path.resolve(process.cwd(), 'public', 'pwa-512x512.png');
const smallIcon = path.resolve(process.cwd(), 'public', 'pwa-192x192.png');
const maskableIcon = path.resolve(process.cwd(), 'public', 'pwa-maskable-512x512.png');

const densities = [
  'mipmap-mdpi',
  'mipmap-hdpi',
  'mipmap-xhdpi',
  'mipmap-xxhdpi',
  'mipmap-xxxhdpi',
];

for (const density of densities) {
  const targetDir = path.join(resDir, density);
  if (!fs.existsSync(targetDir)) continue;
  const src = density === 'mipmap-mdpi' || density === 'mipmap-hdpi' ? smallIcon : largeIcon;
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(targetDir, 'ic_launcher_round.png'));
  }
  if (fs.existsSync(maskableIcon)) {
    fs.copyFileSync(maskableIcon, path.join(targetDir, 'ic_launcher_foreground.png'));
  }
}

console.log('Configured standalone Android permissions, ForegroundService, native plugin, and MrTFAG Alerts icons.');
