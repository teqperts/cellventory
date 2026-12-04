const appJson = require('./app.json');

/**
 * Dynamic Expo config pinning a single preview channel and version 1.0.0.
 */
module.exports = ({ config }) => {
  const baseExpo = config || appJson.expo;
  const resolvedVersion = baseExpo.version || '1.0.0';

  return {
    ...baseExpo,
    version: resolvedVersion,
    extra: {
      ...baseExpo.extra,
      appVariant: 'preview',
    },
  };
};
