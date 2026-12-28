import { CapacitorHttp } from '@capacitor/core';
import {
  downloadAndInstallNativeUpdate,
  getNativeAppVersion,
  isCapacitorNative,
  type NativeUpdateInstallResult,
} from './nativeBridge.ts';

export const GITHUB_OWNER = 'BobbyJ1978';
export const GITHUB_REPO = 'MrTFAG-Alerts';
export const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
export const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases`;

export interface InstalledVersionInfo {
  versionName: string;
  versionCode: number;
}

export interface RemoteReleaseInfo {
  tagName: string;
  versionName: string;
  buildNumber: number | null;
  apkUrl: string | null;
  apkName: string | null;
  apkSizeBytes: number | null;
  releasePageUrl: string;
  publishedAt: string | null;
  notes: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  updateAvailable: boolean;
  installed: InstalledVersionInfo;
  latest?: RemoteReleaseInfo;
  error?: string;
}

interface GitHubAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '');
}

function compareSemVer(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map((n) => Number.parseInt(n, 10) || 0);

  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function isOfficialRepoApkUrl(url: string | undefined): url is string {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const expectedPrefix = `/${GITHUB_OWNER}/${GITHUB_REPO}/releases/download/`.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'github.com' &&
      parsed.pathname.toLowerCase().startsWith(expectedPrefix) &&
      parsed.pathname.toLowerCase().endsWith('.apk')
    );
  } catch {
    return false;
  }
}

export async function getInstalledAppVersion(): Promise<InstalledVersionInfo> {
  if (isCapacitorNative()) {
    const nativeInfo = await getNativeAppVersion();
    if (nativeInfo) {
      return {
        versionName: normalizeVersion(nativeInfo.versionName),
        versionCode: nativeInfo.versionCode,
      };
    }
  }
  const envVersion =
    typeof import.meta !== 'undefined' &&
    import.meta.env &&
    typeof import.meta.env.VITE_APP_VERSION === 'string' &&
    import.meta.env.VITE_APP_VERSION.trim()
      ? normalizeVersion(import.meta.env.VITE_APP_VERSION)
      : '1.1.0';
  return {
    versionName: envVersion,
    versionCode: 0,
  };
}

async function fetchLatestReleaseJson(): Promise<{
  status: number;
  data?: GitHubReleaseResponse;
}> {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'MrTFAG-Alerts-App',
  };

  if (isCapacitorNative()) {
    const res = await CapacitorHttp.get({
      url: GITHUB_RELEASES_API,
      headers,
      connectTimeout: 9000,
      readTimeout: 9000,
      responseType: 'text',
    });
    if (res.status < 200 || res.status >= 300) {
      return { status: res.status };
    }
    const parsed =
      typeof res.data === 'string'
        ? (JSON.parse(res.data) as GitHubReleaseResponse)
        : (res.data as GitHubReleaseResponse);
    return { status: res.status, data: parsed };
  }

  const res = await fetch(GITHUB_RELEASES_API, { headers });
  if (!res.ok) {
    return { status: res.status };
  }
  const data = (await res.json()) as GitHubReleaseResponse;
  return { status: res.status, data };
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  const installed = await getInstalledAppVersion();

  try {
    const res = await fetchLatestReleaseJson();
    if (res.status === 404) {
      return {
        ok: false,
        updateAvailable: false,
        installed,
        error: 'هنوز هیچ نسخه‌ای در بخش Releases گیت‌هاب منتشر نشده است.',
      };
    }
    if (!res.data) {
      return {
        ok: false,
        updateAvailable: false,
        installed,
        error: `خطا در بررسی نسخه جدید از گیت‌هاب (HTTP ${res.status}).`,
      };
    }

    const release = res.data;
    const tagName = (release.tag_name || release.name || '').trim();
    const versionName = normalizeVersion(tagName || '1.1.0');
    const body = release.body || '';
    const buildMatch = body.match(/Build:\s*(\d+)/i);
    const buildNumber = buildMatch ? Number.parseInt(buildMatch[1], 10) : null;

    const apkAsset = (release.assets || []).find((asset) =>
      isOfficialRepoApkUrl(asset.browser_download_url)
    );

    const latest: RemoteReleaseInfo = {
      tagName: tagName || `v${versionName}`,
      versionName,
      buildNumber,
      apkUrl: apkAsset?.browser_download_url ?? null,
      apkName: apkAsset?.name ?? null,
      apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
      releasePageUrl:
        release.html_url && release.html_url.startsWith('https://github.com/')
          ? release.html_url
          : GITHUB_RELEASES_PAGE,
      publishedAt: release.published_at ?? null,
      notes: body,
    };

    const verCmp = compareSemVer(latest.versionName, installed.versionName);
    const hasNewerBuild =
      buildNumber !== null &&
      installed.versionCode > 0 &&
      buildNumber > installed.versionCode;

    const updateAvailable =
      Boolean(latest.apkUrl) && (verCmp > 0 || (verCmp === 0 && hasNewerBuild));

    return {
      ok: true,
      updateAvailable,
      installed,
      latest,
    };
  } catch {
    return {
      ok: false,
      updateAvailable: false,
      installed,
      error: 'امکان اتصال به گیت‌هاب برای بررسی بروزرسانی وجود ندارد.',
    };
  }
}

export async function installAppUpdate(
  apkUrl: string
): Promise<NativeUpdateInstallResult> {
  if (!isOfficialRepoApkUrl(apkUrl)) {
    return { ok: false, error: 'آدرس فایل APK معتبر نیست.' };
  }
  return downloadAndInstallNativeUpdate(apkUrl);
}
