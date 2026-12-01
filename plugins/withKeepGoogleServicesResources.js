const fs = require('fs');
const path = require('path');
const { withDangerousMod, createRunOncePlugin } = require('@expo/config-plugins');

const KEEP_XML_CONTENT = `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools"
  tools:keep="@string/default_web_client_id,@string/gcm_defaultSenderId,@string/google_api_key,@string/google_app_id,@string/google_crash_reporting_api_key,@string/google_storage_bucket,@string/project_id" />
`;

/**
 * Expo config plugin that writes Android res/raw/keep.xml so R8/AGP resource
 * shrinking preserves Google Services string resources (such as default_web_client_id)
 * that are looked up dynamically via Resources.getIdentifier().
 */
const withKeepGoogleServicesResources = (config) => {
  return withDangerousMod(config, [
    'android',
    async (modConfig) => {
      const rawDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'raw'
      );
      await fs.promises.mkdir(rawDir, { recursive: true });
      await fs.promises.writeFile(path.join(rawDir, 'keep.xml'), KEEP_XML_CONTENT, 'utf8');
      return modConfig;
    },
  ]);
};

module.exports = createRunOncePlugin(
  withKeepGoogleServicesResources,
  'with-keep-google-services-resources',
  '1.0.0'
);
