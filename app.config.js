const appJson = require('./app.json');

const PROFILE_VERSIONS = {
  development: '1.0.0.0',
  preview: '1.0.0.0',
  production: appJson.expo.version || '1.0.0',
};

/**
 * Dynamic Expo config layering per-profile version and variant over app.json.
 */
module.exports = ({ config }) => {
  const baseExpo = config || appJson.expo;
  const variant = (
    process.env.EXPO_PUBLIC_APP_VARIANT ||
    process.env.EAS_BUILD_PROFILE ||
    'development'
  )
    .trim()
    .toLowerCase();

  const envVersion =
    typeof process.env.EXPO_PUBLIC_APP_VERSION === 'string'
      ? process.env.EXPO_PUBLIC_APP_VERSION.trim()
      : '';

  const resolvedVersion = envVersion || PROFILE_VERSIONS[variant] || baseExpo.version;

  return {
    ...baseExpo,
    version: resolvedVersion,
    extra: {
      ...baseExpo.extra,
      appVariant: variant,
    },
  };
};
