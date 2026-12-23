const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Signs release builds with the app's own key when these Gradle properties are
 * set (see scripts/create-release-key.sh); otherwise they stay debug-signed,
 * which is fine for testing but not for publishing.
 */
const SIGNING_CONFIG = `signingConfigs {
        if (findProperty('RELEASE_STORE_FILE')) {
            release {
                storeFile file(RELEASE_STORE_FILE)
                storePassword RELEASE_STORE_PASSWORD
                keyAlias RELEASE_KEY_ALIAS
                keyPassword RELEASE_STORE_PASSWORD
            }
        }`;

function replaceOnce(text, pattern, replacement) {
  if (!pattern.test(text)) throw new Error(`withReleaseSigning: ${pattern} not found in android/app/build.gradle`);
  return text.replace(pattern, replacement);
}

module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    let gradle = mod.modResults.contents;
    if (!gradle.includes('RELEASE_STORE_FILE')) {
      gradle = replaceOnce(gradle, /signingConfigs \{/, SIGNING_CONFIG);
      gradle = replaceOnce(
        gradle,
        /(release \{\s*(?:\/\/[^\n]*\n\s*)*)signingConfig signingConfigs\.debug/,
        "$1signingConfig findProperty('RELEASE_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
      );
    }
    mod.modResults.contents = gradle;
    return mod;
  });
