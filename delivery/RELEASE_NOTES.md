# TikTok Grab v2 — 2.0.0 (versionCode 1)

Package `com.rejwane.tiktokgrab.v2` · minimum Android 10 (API 29) · target Android 16 (API 36) · ABIs arm64-v8a, armeabi-v7a.

## Important: the old project was not supplied
No ZIP or old source reached the build environment, so **no audit was done**. Features come from the written request.
Old-library import relies on assumptions (see MIGRATION_GUIDE.md), and any behaviour of the old app that
the request did not describe is missing.

## Files
| File | Notes |
|---|---|
| TikTokGrab-v2-release.apk | 59.9 MB, signed (APK Signature Scheme v2). Install this one. |
| TikTokGrab-v2-debug.apk | 70 MB, arm64 only, debug key. Needs a Metro dev server; it does not run on its own and cannot update the release install. |
| TikTokGrab-v2.aab | 33 MB, for Play Console. Publishing a downloader may be rejected by store policy. |

## Implemented
- Tabs Home / Add / Library / Settings; creator, viewer, frame-export and browser screens; light/dark/system theme.
- Offline vertical feed (For You, Following, Saved, Recent), tap pause, double-tap like, seek, fullscreen, resume for videos over 30 s, one ExoPlayer (expo-video / Media3) at a time.
- TikTok videos and photo slideshows; Instagram posts, reels and carousels; profile listing from the in-app browser; quality setting.
- Queue in a foreground service: 1–4 parallel, pause/resume/stop/retry, HTTP range resume, `.part` files, size + type + decode checks before a file is registered, duplicate skip.
- Web sign-in (QR where the site offers it), cookies.txt import, sign out.
- SQLite library: search, sort, filters, multi-select, tags, collections, creator profiles, follow, share, export copies, remove vs. delete with confirmation.
- Read-only import of the old folder; metadata backup and merge restore; PNG frame export; logs and crash records.

## Not implemented
- Comments and comment images.
- Full-media backup (backups contain metadata only).
- Tag-based frame export across several videos (filter by tag and export files is available).
- Wi-Fi-only option, detailed performance dashboard.
- Music tracks of photo slideshows.

## Deviations from the requested stack
- Android SQLiteOpenHelper instead of Room.
- Settings use SharedPreferences. Downloads use a foreground service (no WorkManager or DownloadManager).
- Sign-in cookies are kept in Android's app-private WebView store; they are not separately encrypted with Keystore.

## Test results
| Check | Result |
|---|---|
| TypeScript, ESLint | pass |
| Parser tests (Jest, includes a real TikTok page) | 6/6 pass |
| Kotlin unit tests (filenames incl. Bangla/emoji, file sniffing, cookies, old metadata) | 6/6 pass |
| Release APK, debug APK, AAB build | pass |
| Signature, package ID, zipalign (16 KB) | verified |
| TikTok media URL download from the build server (plain HTTP client, not the app) | 2,953,029 bytes, matched declared size |

Emulator: Android 11 x86_64, software emulation, using an x86_64 build of the same release code (not the delivered ARM file).
**Passed:** install, launch without crash, Home empty state, Settings (storage, session status), folder picker opening at
Download/TikTokGrab, import of one `.nomedia` video with a sample tiktokgrab.json (1 found, 1 imported, 1 matched).

**Not tested:** any physical phone; the delivered ARM APK on a device; video playback and photo viewing; in-app downloading and
notifications; TikTok/Instagram sign-in; any Instagram page; profile grabbing; tags, collections, search, backup, restore,
frame export; large or interrupted downloads; Android 10, 12–16.

## Known limitations
- TikTok and Instagram can change their pages at any time, which can stop fetching. Verification challenges must be solved in the in-app browser.
- Instagram usually requires sign-in. Google/Apple sign-in is often blocked inside apps. Stories are not supported.
- Private or restricted content is only reachable if your own account can view it.
- The app does not check a creator's "allow downloads" setting and saves the stream the web player shows. Save only what you have permission to keep; the platforms' terms restrict automated downloading.
- Profile grabbing lists what the page loads; very large profiles need repeated "Load more". Items without media data are fetched one by one, with the app open.
- Android 15+ limits background downloads of this type to about 6 hours a day.
- "Free/total storage" refers to the primary storage volume.

## SHA-256
```
46328d688d3af76340076c66c1314255693de4183619b9e1b62b6ee34524c6f4  TikTokGrab-v2-debug.apk
c8ff033a183714bc5d95e71635bbc3975af3ea7f4f33a8b9aa418919feb5856a  TikTokGrab-v2-release.apk
c3d2a0a52d72356c5068b464c062a68e24e6337df79be227b2a5610d7b763a17  TikTokGrab-v2.aab
```
