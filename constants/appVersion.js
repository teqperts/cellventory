// constants/appVersion.js
import * as Updates from 'expo-updates';

import appConfig from '../app.json';

export const APP_RELEASE_STAGE = 'Beta';
export const APP_FALLBACK_UPDATE_DATE = '2026-11-28T12:35:00+05:30';

/**
 * Resolves the active app version from OTA/embedded manifest, build-time env, or app.json fallback.
 */
export function resolveAppVersion(updatesSource = Updates) {
  const manifestVersion = updatesSource?.manifest?.extra?.expoClient?.version;
  if (typeof manifestVersion === 'string' && manifestVersion.trim()) {
    return manifestVersion.trim();
  }

  const envVersion = process.env.EXPO_PUBLIC_APP_VERSION;
  if (typeof envVersion === 'string' && envVersion.trim()) {
    return envVersion.trim();
  }

  return appConfig?.expo?.version || '1.0.0';
}

/**
 * Resolves the active channel/variant from expo-updates or build-time EXPO_PUBLIC_APP_VARIANT.
 */
export function resolveAppChannel(updatesSource = Updates) {
  const channel = updatesSource?.channel;
  if (typeof channel === 'string' && channel.trim()) {
    return channel.trim();
  }

  const envVariant = process.env.EXPO_PUBLIC_APP_VARIANT;
  if (typeof envVariant === 'string' && envVariant.trim()) {
    return envVariant.trim();
  }

  return null;
}

export const APP_VERSION = resolveAppVersion(Updates);

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Resolves the human-readable release stage label from the active EAS Update channel.
 * - development / dev / beta / local dev -> "Beta"
 * - preview                              -> "Preview"
 * - production                           -> "" (no prerelease badge)
 */
export function getReleaseStageForChannel(channel) {
  const normalized = typeof channel === 'string' ? channel.trim().toLowerCase() : '';
  if (normalized === 'production') return '';
  if (normalized === 'preview') return 'Preview';
  if (normalized === 'development' || normalized === 'dev' || normalized === 'beta' || !normalized) return 'Beta';
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

/**
 * Formats a Date into a clean deterministic string like "28 Nov 2026".
 */
export function formatUpdateDate(dateInput) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!d || isNaN(d.getTime())) return '28 Nov 2026';
  const day = d.getDate();
  const month = SHORT_MONTHS[d.getMonth()];
  const year = d.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Formats a Date or ISO timestamp into date and 12-hour time like "28 Nov 2026, 1:15 PM".
 */
export function formatUpdateDateTime(dateInput) {
  if (!dateInput) return null;
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!d || isNaN(d.getTime())) return null;

  const datePart = formatUpdateDate(d);
  const rawHours = d.getHours();
  const period = rawHours >= 12 ? 'PM' : 'AM';
  const hours12 = rawHours % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hours12}:${minutes} ${period}`;
}

/**
 * Normalizes metadata for a newly discovered OTA update manifest from Updates.checkForUpdateAsync().
 */
export function buildAvailableUpdateInfo(manifest, updatesSource = Updates) {
  const channel = resolveAppChannel(updatesSource);
  const stage = getReleaseStageForChannel(channel);
  const version = manifest?.extra?.expoClient?.version || resolveAppVersion(updatesSource);
  const createdAt = manifest?.createdAt || null;
  const updateId = manifest?.id ? String(manifest.id) : null;

  return {
    id: updateId,
    updateIdShort: updateId ? updateId.slice(0, 8) : null,
    version,
    stage,
    versionLabel: stage ? `v${version} ${stage}` : `v${version}`,
    channel,
    createdAt,
    formattedDate: createdAt ? formatUpdateDate(createdAt) : null,
    formattedDateTime: formatUpdateDateTime(createdAt),
  };
}

/**
 * Returns the display version string, e.g. "v1.1.0 Beta", "v1.0.1 Preview", or "v1.0.0".
 */
export function getFormattedAppVersion(updatesSource = Updates) {
  const version = resolveAppVersion(updatesSource);
  const stage = getReleaseStageForChannel(resolveAppChannel(updatesSource));
  return stage ? `v${version} ${stage}` : `v${version}`;
}

/**
 * Returns active version & OTA/build update date details from expo-updates
 * (falling back cleanly to the release metadata in dev mode).
 */
export function getAppUpdateInfo(updatesSource = Updates) {
  const sourceDate = updatesSource?.createdAt || APP_FALLBACK_UPDATE_DATE;
  const formattedDate = formatUpdateDate(sourceDate);
  const version = resolveAppVersion(updatesSource);
  const channel = resolveAppChannel(updatesSource);
  const stage = getReleaseStageForChannel(channel);
  const updateIdShort = updatesSource?.updateId ? String(updatesSource.updateId).slice(0, 8) : null;

  return {
    version,
    stage,
    versionLabel: stage ? `v${version} ${stage}` : `v${version}`,
    formattedDate,
    channel,
    updateIdShort,
    isOtaUpdate: Boolean(updatesSource?.updateId && !updatesSource?.isEmbeddedLaunch),
  };
}
