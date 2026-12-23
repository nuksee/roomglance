// Adds to app.json the values that are worked out rather than typed.

/** 0.5.3 -> 503, 1.2.0 -> 10200. Android only installs an update whose number is higher. */
function versionCode(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (![major, minor, patch].every(Number.isInteger) || minor > 99 || patch > 99)
    throw new Error(`Version must look like 1.2.3 (each part after the first up to 99), got ${version}`);
  return major * 10000 + minor * 100 + patch;
}

module.exports = ({ config }) => ({
  ...config,
  android: { ...config.android, versionCode: versionCode(config.version) },
});
