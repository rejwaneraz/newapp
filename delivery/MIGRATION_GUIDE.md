# Moving from the old app

**Status: not verified against your old app.** The old source and data were not supplied, so file naming,
the `.nomedia` convention and the layout of `tiktokgrab.json` are assumptions. The import is read-only, so trying it is low risk.

1. Make a copy of `Download/TikTokGrab` if the data matters to you.
2. Keep the old app installed. Install the new APK (it has a different package ID).
3. Settings → Import old TikTokGrab library → choose `Download/TikTokGrab` → "Use this folder".
4. Read the summary and compare the number found with your real file count.

How it works:
- Files are recognised by their first bytes, not their extension, so `clip.nomedia`, `clip.mp4.nomedia`
  and normal files are all detected. The empty Android marker file named exactly `.nomedia` is ignored.
- Files are referenced where they are. Nothing is copied, moved, renamed or deleted.
- `tiktokgrab.json` is read tolerantly: records are matched by file name or by a video ID inside the file name.
  Common field names for creator, description, date, tags, collections, liked and saved are recognised.
  If "Metadata matched" is 0 or low, the schema differs: send that file (after removing anything private) so the reader can be adapted.
- A sub-folder under `library/` is treated as the creator name when the metadata has none.
- Running the import again skips files already imported and fills in liked/saved/tags; an interrupted import is resumed this way.

Uninstalling the old app normally leaves `Download/` files in place, but confirm the import first.
If the old app kept media in its private app storage instead, Android will not let another app read it.
