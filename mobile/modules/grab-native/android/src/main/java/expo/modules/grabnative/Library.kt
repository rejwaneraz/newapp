package expo.modules.grabnative

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.DocumentsContract.Document

/** Non-destructive import: files are only read and referenced in place; never moved, renamed or deleted. */
object Library {
  private data class Entry(val uri: Uri, val name: String, val size: Long, val modified: Long, val dirs: List<String>)

  private fun walk(ctx: Context, tree: Uri, docId: String, dirs: List<String>, out: MutableList<Entry>, errors: IntArray) {
    if (dirs.size > 8) return
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, docId)
    val cols = arrayOf(Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED)
    try {
      ctx.contentResolver.query(children, cols, null, null, null)!!.use { c ->
        while (c.moveToNext()) {
          val id = c.getString(0); val name = c.getString(1) ?: continue
          if (c.getString(2) == Document.MIME_TYPE_DIR) walk(ctx, tree, id, dirs + name, out, errors)
          // ".nomedia" alone is the Android marker file (empty); "<something>.nomedia" may be media.
          else if (name != ".nomedia" && !name.endsWith(".part"))
            out.add(Entry(DocumentsContract.buildDocumentUriUsingTree(tree, id), name, c.getLong(3), c.getLong(4), dirs))
        }
      }
    } catch (e: Exception) { errors[0]++; Db.get(ctx).log("error", "Cannot list a folder: ${e.message}") }
  }

  fun scan(ctx: Context, treeUri: String, progress: (Int, Int) -> Unit): Map<String, Any> {
    val db = Db.get(ctx)
    val tree = Uri.parse(treeUri)
    db.exec("INSERT INTO migrations(tree_uri, started_at, status) VALUES(?,?,'running')", treeUri, System.currentTimeMillis())
    val run = db.long("SELECT MAX(id) FROM migrations")
    val entries = ArrayList<Entry>()
    val errors = intArrayOf(0)
    walk(ctx, tree, DocumentsContract.getTreeDocumentId(tree), emptyList(), entries, errors)

    var records = emptyList<LegacyMeta.Rec>()
    var metaError = ""
    entries.firstOrNull { it.name == "tiktokgrab.json" }?.let { e ->
      try { records = LegacyMeta.parse(ctx.contentResolver.openInputStream(e.uri)!!.use { it.readBytes().toString(Charsets.UTF_8) }) }
      catch (x: Exception) { metaError = "tiktokgrab.json could not be parsed: ${x.message}"; db.log("error", metaError) }
    }
    val match = LegacyMeta.matcher(records)

    var found = 0; var imported = 0; var skipped = 0; var unreadable = errors[0]; var matched = 0; var other = 0
    entries.forEachIndexed { i, e ->
      if (i % 10 == 0) progress(i, entries.size)
      if (e.name.endsWith(".json") || e.name.endsWith(".txt")) return@forEachIndexed
      val known = db.rows("SELECT id FROM media WHERE uri=? OR (filename=? AND size=?)", listOf(e.uri.toString(), e.name, e.size)).firstOrNull()
      val rec = match(e.name)
      if (known != null) {
        found++; skipped++
        if (rec != null) { matched++; db.tx { applyRecord(db, (known["id"] as Double).toLong(), rec) } }
        return@forEachIndexed
      }
      val head = Media.head(ctx, e.uri)
      if (head == null) { unreadable++; return@forEachIndexed }
      val mime = Util.sniff(head)
      if (mime == null) { other++; return@forEachIndexed }
      found++
      val info = Media.probe(ctx, e.uri, mime)
      if (info == null) { unreadable++; db.log("error", "Undecodable file left untouched: ${e.name}"); return@forEachIndexed }
      // A creator folder such as library/<creator>/file is used when metadata does not say otherwise.
      val folder = e.dirs.lastOrNull()?.takeIf { it.lowercase() !in listOf("library", "tiktokgrab", "videos", "photos", "images", "meta", "backup", "download") }
      val username = rec?.username?.ifEmpty { null } ?: folder ?: ""
      if (rec != null) matched++
      db.tx {
        val v = ContentValues()
        v.put("uri", e.uri.toString()); v.put("item_key", rec?.id?.takeIf { it.isNotEmpty() }?.let { "tiktok:$it" })
        v.put("platform", if (rec != null) "tiktok" else "local")
        db.creatorId("tiktok", username, rec?.name ?: "")?.let { v.put("creator_id", it) }
        v.put("kind", if (mime.startsWith("video/")) "video" else "photo")
        v.put("filename", e.name); v.put("size", e.size); v.put("mime", mime)
        v.put("duration_ms", info.durationMs); v.put("width", info.width); v.put("height", info.height)
        v.put("description", rec?.desc ?: ""); v.put("source_url", rec?.url ?: "")
        v.put("downloaded_at", rec?.date?.takeIf { it > 0 } ?: e.modified)
        v.put("origin", "migrated")
        val id = db.insert("media", v)
        if (id > 0) { imported++; if (rec != null) applyRecord(db, id, rec) }
      }
    }
    progress(entries.size, entries.size)
    db.exec("UPDATE migrations SET finished_at=?, found=?, imported=?, skipped=?, unreadable=?, meta_records=?, meta_matched=?, status='done' WHERE id=?",
      System.currentTimeMillis(), found, imported, skipped, unreadable, records.size, matched, run)
    return mapOf("found" to found, "imported" to imported, "skipped" to skipped, "unreadable" to unreadable, "notMedia" to other,
      "metaRecords" to records.size, "metaMatched" to matched, "metaError" to metaError)
  }

  private fun applyRecord(db: Db, id: Long, r: LegacyMeta.Rec) {
    if (r.liked) db.exec("UPDATE media SET liked=1 WHERE id=?", id)
    if (r.saved) db.exec("UPDATE media SET saved=1 WHERE id=?", id)
    r.tags.forEach { db.tag(id, it) }
    r.collections.forEach { db.collect(id, it) }
  }

  /** Marks rows whose files are no longer readable (and un-marks ones that came back). */
  fun verify(ctx: Context): Int {
    val db = Db.get(ctx)
    var missing = 0
    db.rows("SELECT id, uri FROM media").forEach {
      val ok = runCatching { ctx.contentResolver.openFileDescriptor(Uri.parse(it["uri"] as String), "r")!!.close() }.isSuccess
      if (!ok) missing++
      db.exec("UPDATE media SET origin = replace(origin,'-missing','') || ? WHERE id=?",
        if (ok) "" else "-missing", (it["id"] as Double).toLong())
    }
    return missing
  }
}
