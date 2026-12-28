import fs from 'node:fs';
import path from 'node:path';

const androidRoot = path.resolve(process.cwd(), 'android');
const appMainDir = path.join(androidRoot, 'app', 'src', 'main');
const resDir = path.join(appMainDir, 'res');
const manifestPath = path.join(appMainDir, 'AndroidManifest.xml');
const buildGradlePath = path.join(androidRoot, 'app', 'build.gradle');
const javaPkgDir = path.join(appMainDir, 'java', 'com', 'mrtfag', 'alerts');
const templateDir = path.resolve(process.cwd(), 'android-src');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found. Run "npx cap add android" first.');
  process.exit(1);
}

// 0. Sync versionCode & versionName into app/build.gradle
if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  const vCode = Math.max(1, Number.parseInt(process.env.APP_VERSION_CODE || '1', 10) || 1);
  const vName = (process.env.APP_VERSION_NAME || '1.1.0').replace(/[^0-9A-Za-z._-]/g, '') || '1.1.0';
  gradle = gradle
    .replace(/versionCode\s+\d+/, `versionCode ${vCode}`)
    .replace(/versionName\s+"[^"]*"/, `versionName "${vName}"`);
  fs.writeFileSync(buildGradlePath, gradle, 'utf8');
}

// 1. Network security config & FileProvider paths for APK self-updates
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

const updatePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths>
  <cache-path name="apk_updates" path="updates/" />
  <files-path name="apk_files" path="updates/" />
  <files-path name="backups" path="backups/" />
</paths>
`;
fs.writeFileSync(path.join(xmlDir, 'mrtfag_update_paths.xml'), updatePathsXml, 'utf8');

// 2. Patch AndroidManifest.xml with permissions, networkSecurityConfig, ForegroundService, and update FileProvider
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
  'android.permission.REQUEST_INSTALL_PACKAGES',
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

if (!manifest.includes('.updateprovider')) {
  const providerDecl = `        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.updateprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/mrtfag_update_paths" />
        </provider>
    </application>`;
  manifest = manifest.replace('</application>', providerDecl);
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

const drawableDir = path.join(resDir, 'drawable');
fs.mkdirSync(drawableDir, { recursive: true });
for (const file of ['ic_launcher_background.xml', 'ic_launcher_foreground.xml']) {
  const p = path.join(drawableDir, file);
  if (fs.existsSync(p)) fs.rmSync(p, { force: true });
}

const notifStatIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#FFFFFFFF"
        android:pathData="M12,22c1.1,0 2,-0.9 2,-2h-4c0,1.1 0.9,2 2,2zM18,16v-5c0,-3.07 -1.63,-5.64 -4.5,-6.32V4c0,-0.83 -0.67,-1.5 -1.5,-1.5s-1.5,0.67 -1.5,1.5v0.68C7.64,5.36 6,7.92 6,11v5l-2,2v1h16v-1l-2,-2z"/>
</vector>
`;
fs.writeFileSync(path.join(drawableDir, 'ic_stat_mrtfag.xml'), notifStatIconXml, 'utf8');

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

console.log('Configured Android versioning, FileProvider, ForegroundService, WAV alarm sounds, and transparent circular icons.');
