// __tests__/appVersion.test.js

const mockUpdates = {
  createdAt: null,
  channel: null,
  updateId: null,
  isEmbeddedLaunch: true,
};

jest.mock('expo-updates', () => mockUpdates);
jest.mock('expo/virtual/env', () => ({ env: process.env }));

import {
  APP_VERSION,
  buildAvailableUpdateInfo,
  formatUpdateDate,
  formatUpdateDateTime,
  getAppUpdateInfo,
  getFormattedAppVersion,
  getReleaseStageForChannel,
} from '../constants/appVersion';

describe('appVersion metadata helpers', () => {
  it('maps channels to release stage labels', () => {
    expect(getReleaseStageForChannel(null)).toBe('Beta');
    expect(getReleaseStageForChannel('development')).toBe('Beta');
    expect(getReleaseStageForChannel('preview')).toBe('Preview');
    expect(getReleaseStageForChannel('production')).toBe('');
  });

  it('formats version labels by channel', () => {
    expect(getFormattedAppVersion({ channel: 'development' })).toBe(`v${APP_VERSION} Beta`);
    expect(getFormattedAppVersion({ channel: 'preview' })).toBe(`v${APP_VERSION} Preview`);
    expect(getFormattedAppVersion({ channel: 'production' })).toBe(`v${APP_VERSION}`);
  });

  it('formats update dates deterministically as "D Mon YYYY"', () => {
    expect(formatUpdateDate(new Date(2026, 10, 28, 12, 30, 0))).toBe('28 Nov 2026');
  });

  it('uses fallback update date when expo-updates createdAt is null', () => {
    const info = getAppUpdateInfo();
    expect(info.versionLabel).toBe(`v${APP_VERSION} Beta`);
    expect(info.formattedDate).toBe('28 Nov 2026');
    expect(info.isOtaUpdate).toBe(false);
  });

  it('uses live expo-updates createdAt, preview channel, and short updateId when available', () => {
    const info = getAppUpdateInfo({
      createdAt: new Date(2026, 11, 5, 9, 15, 0),
      channel: 'preview',
      updateId: 'abd7ae4c-7b2d-4af7-8f83-bdd27e8ef6cd',
      isEmbeddedLaunch: false,
    });
    expect(info.stage).toBe('Preview');
    expect(info.versionLabel).toBe(`v${APP_VERSION} Preview`);
    expect(info.formattedDate).toBe('5 Dec 2026');
    expect(info.channel).toBe('preview');
    expect(info.updateIdShort).toBe('abd7ae4c');
    expect(info.isOtaUpdate).toBe(true);
  });

  it('formats update date and 12-hour time deterministically', () => {
    expect(formatUpdateDateTime(new Date(2026, 10, 28, 13, 5, 0))).toBe('28 Nov 2026, 1:05 PM');
    expect(formatUpdateDateTime(new Date(2026, 10, 28, 0, 9, 0))).toBe('28 Nov 2026, 12:09 AM');
    expect(formatUpdateDateTime(null)).toBeNull();
    expect(formatUpdateDateTime('invalid-date')).toBeNull();
  });

  it('normalizes discovered update manifest metadata with date & time', () => {
    const manifestDate = new Date(2026, 10, 28, 13, 18, 0);
    const info = buildAvailableUpdateInfo(
      {
        id: 'd1b1a672-da8f-4e82-8b9a-137113866066',
        createdAt: manifestDate.toISOString(),
        extra: { expoClient: { version: '1.0.2' } },
      },
      { channel: 'development' }
    );

    expect(info.id).toBe('d1b1a672-da8f-4e82-8b9a-137113866066');
    expect(info.updateIdShort).toBe('d1b1a672');
    expect(info.versionLabel).toBe('v1.0.2 Beta');
    expect(info.channel).toBe('development');
    expect(info.formattedDateTime).toBe('28 Nov 2026, 1:18 PM');
  });

  describe('build-profile version and variant resolution', () => {
    const origVariant = process.env.EXPO_PUBLIC_APP_VARIANT;
    const origVersion = process.env.EXPO_PUBLIC_APP_VERSION;
    const origProfile = process.env.EAS_BUILD_PROFILE;

    afterEach(() => {
      if (origVariant === undefined) delete process.env.EXPO_PUBLIC_APP_VARIANT;
      else process.env.EXPO_PUBLIC_APP_VARIANT = origVariant;

      if (origVersion === undefined) delete process.env.EXPO_PUBLIC_APP_VERSION;
      else process.env.EXPO_PUBLIC_APP_VERSION = origVersion;

      if (origProfile === undefined) delete process.env.EAS_BUILD_PROFILE;
      else process.env.EAS_BUILD_PROFILE = origProfile;
    });

    it('falls back to EXPO_PUBLIC_APP_VARIANT and EXPO_PUBLIC_APP_VERSION when expo-updates is empty', () => {
      process.env.EXPO_PUBLIC_APP_VARIANT = 'preview';
      process.env.EXPO_PUBLIC_APP_VERSION = '1.0.1';

      const info = getAppUpdateInfo({ channel: null, manifest: null });
      expect(info.stage).toBe('Preview');
      expect(info.version).toBe('1.0.1');
      expect(info.versionLabel).toBe('v1.0.1 Preview');

      process.env.EXPO_PUBLIC_APP_VARIANT = 'development';
      process.env.EXPO_PUBLIC_APP_VERSION = '1.1.0';

      const devInfo = getAppUpdateInfo({ channel: null, manifest: null });
      expect(devInfo.stage).toBe('Beta');
      expect(devInfo.version).toBe('1.1.0');
      expect(devInfo.versionLabel).toBe('v1.1.0 Beta');
    });

    it('prefers manifest expoClient.version over EXPO_PUBLIC_APP_VERSION', () => {
      process.env.EXPO_PUBLIC_APP_VERSION = '1.0.1';

      const info = getAppUpdateInfo({
        channel: 'preview',
        manifest: { extra: { expoClient: { version: '1.0.9' } } },
      });
      expect(info.version).toBe('1.0.9');
      expect(info.versionLabel).toBe('v1.0.9 Preview');
    });

    it('resolves distinct versions per profile in app.config.js', () => {
      const resolveConfig = require('../app.config.js');
      delete process.env.EXPO_PUBLIC_APP_VERSION;

      process.env.EXPO_PUBLIC_APP_VARIANT = 'development';
      expect(resolveConfig({}).version).toBe('1.0.0.0');

      process.env.EXPO_PUBLIC_APP_VARIANT = 'preview';
      expect(resolveConfig({}).version).toBe('1.0.0.0');

      process.env.EXPO_PUBLIC_APP_VARIANT = 'production';
      expect(resolveConfig({}).version).toBe('1.0.0');
    });
  });
});
