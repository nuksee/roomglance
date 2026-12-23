const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Packages libraries only for the processor types in `reactNativeArchitectures`.
 * That property limits what is compiled here, but ready-made libraries still
 * come for all four types, so an arm64-only build would install on a 32-bit
 * phone and crash there. With this, Android refuses the install instead.
 */
const FILTER = `defaultConfig {
        ndk {
            abiFilters(*(findProperty('reactNativeArchitectures') ?: 'armeabi-v7a,arm64-v8a,x86,x86_64').split(','))
        }`;

module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    const gradle = mod.modResults.contents;
    if (gradle.includes('abiFilters')) return mod;
    if (!gradle.includes('defaultConfig {')) throw new Error('withMatchingAbis: defaultConfig not found in android/app/build.gradle');
    mod.modResults.contents = gradle.replace('defaultConfig {', FILTER);
    return mod;
  });
