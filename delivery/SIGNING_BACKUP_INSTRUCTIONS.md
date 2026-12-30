# Keep the signing key

Files (in the project's `signing/` folder, ignored by git, never served by the web page):
- `release-key.keystore` (PKCS12, RSA 4096, alias `tiktokgrab-v2`)
- `keystore.env` (the password)

Certificate SHA-256: `f3d695684c22b2b9629f94b1cf52f589ac3f294aeb8b4d7fd8c279d83bdbc339`

Do this now: copy both files out of the project to two private places (password manager, encrypted drive).
Android only accepts an update signed with the same key. If it is lost, you must uninstall the app
(losing its tags, likes and collections unless you made an in-app backup) before installing a new build.
Never publish these files or commit them.
