const { withAppBuildGradle } = require('expo/config-plugins');

/** Signs release builds with the keystore described by TG_* environment variables. No secrets live in the project. */
module.exports = (config) =>
  withAppBuildGradle(config, (mod) => {
    let g = mod.modResults.contents;
    if (!g.includes('TG_KEYSTORE')) {
      g = g.replace(/signingConfigs \{/, `signingConfigs {
        release {
            def ks = System.getenv("TG_KEYSTORE")
            if (ks) {
                storeFile file(ks)
                storePassword System.getenv("TG_STORE_PASSWORD")
                keyAlias System.getenv("TG_KEY_ALIAS")
                keyPassword System.getenv("TG_STORE_PASSWORD")
            }
        }`);
      // Never fall back to the debug key: an unsigned build is better than a wrongly signed release.
      const i = g.indexOf('buildTypes {');
      const head = g.slice(0, i);
      const tail = g.slice(i).replace(/(release \{[\s\S]*?)signingConfig signingConfigs\.debug/, '$1signingConfig signingConfigs.release');
      g = head + tail;
      if (!tail.includes('signingConfigs.release')) throw new Error('Could not apply release signing');
    }
    mod.modResults.contents = g;
    return mod;
  });
