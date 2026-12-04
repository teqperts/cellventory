const appJson = require('./app.json');

/**
 * Dynamic Expo config layering the active build/update variant over app.json.
 */
module.exports = ({ config }) => {
  const baseExpo = config || appJson.expo;
  const variant = (
    process.env.EXPO_PUBLIC_APP_VARIANT ||
    process.env.EAS_BUILD_PROFILE ||
    'preview'
  )
    .trim()
    .toLowerCase();
  const resolvedVersion = baseExpo.version || '1.0.0';

  return {
    ...baseExpo,
    version: resolvedVersion,
    extra: {
      ...baseExpo.extra,
      appVariant: variant,
    },
  };
};
