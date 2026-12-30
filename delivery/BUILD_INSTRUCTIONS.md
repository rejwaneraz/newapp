# Build instructions

Requirements: Node 22, JDK 17, Android SDK (platform 36, build-tools 36.0.0, NDK 27.1.12297006, CMake 3.22.1), about 12 GB free disk and 6 GB RAM+swap.

```sh
cd mobile
npm ci
npm test && npm run typecheck && npm run lint
export ANDROID_HOME=$HOME/android
source ../signing/keystore.env          # TG_KEYSTORE, TG_STORE_PASSWORD, TG_KEY_ALIAS
npx expo prebuild --platform android    # android/ is generated; do not edit it by hand
cd android
./gradlew :grab-native:testReleaseUnitTest
./gradlew assembleRelease bundleRelease -PreactNativeArchitectures=armeabi-v7a,arm64-v8a
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

If memory is tight add: `--no-parallel --max-workers=2 -Pkotlin.compiler.execution.strategy=in-process`.
Without the TG_* variables the release APK is produced unsigned; it never falls back to the debug key.
Increase `versionCode` in `mobile/app.json` for every update.

Source layout: `mobile/src` (React Native screens and parser), `mobile/modules/grab-native` (Kotlin: database,
download service, migration, backup, frame export), `mobile/plugins` (release signing).
