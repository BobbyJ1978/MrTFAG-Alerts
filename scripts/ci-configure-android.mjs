import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const resDir = path.join(androidRoot, 'app', 'src', 'main', 'res');
const manifestPath = path.join(androidRoot, 'app', 'src', 'main', 'AndroidManifest.xml');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 1. Restrict cleartext HTTP strictly to loopback (Termux localhost:3000 / 127.0.0.1)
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

// 2. Wire networkSecurityConfig into AndroidManifest.xml <application>
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes('android:networkSecurityConfig')) {
  manifest = manifest.replace(
    '<application',
    '<application\n        android:networkSecurityConfig="@xml/network_security_config"'
  );
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 3. Copy MrTFAG Alerts coin icons into Android mipmap launcher folders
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

console.log('Configured Android localhost security policy and MrTFAG Alerts icons.');
