package expo.modules.grabnative

import android.content.ContentValues
import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** Portable metadata backup (no media bytes). Restore only adds and merges; it never deletes. */
object Backup {
  private const val APP = "tiktokgrab-v2"

  private fun toJson(rows: List<Map<String, Any?>>) = JSONArray().also { a ->
    rows.forEach { r -> a.put(JSONObject().also { o -> r.forEach { (k, v) -> o.put(k, if (v is Double) v.toLong() else v ?: JSONObject.NULL) } }) }
  }

  fun create(ctx: Context): String {
    val db = Db.get(ctx)
    val media = db.rows("""SELECT m.*, c.username AS creator_username, c.platform AS creator_platform,
      (SELECT json_group_array(name) FROM tags t JOIN media_tags x ON x.tag_id=t.id WHERE x.media_id=m.id) AS tags,
      (SELECT json_group_array(name) FROM collections k JOIN collection_media x ON x.collection_id=k.id WHERE x.media_id=m.id) AS collections
      FROM media m LEFT JOIN creators c ON c.id=m.creator_id""")
    val json = JSONObject()
      .put("app", APP).put("version", 1).put("createdAt", System.currentTimeMillis())
      .put("creators", toJson(db.rows("SELECT platform, username, name, avatar, followed FROM creators")))
      .put("media", toJson(media))
      .put("downloads", toJson(db.rows("SELECT item_key, idx, filename, kind, status, total, created_at FROM downloads")))
      .put("settings", JSONObject(DownloadService.settings(ctx).all))
    val name = "tiktokgrab-backup-${java.text.SimpleDateFormat("yyyyMMdd-HHmmss-SSS", java.util.Locale.US).format(java.util.Date())}.json"
    Media.publish(ctx, "${Media.ROOT}/backups", name, "application/json") { it.write(json.toString(1).toByteArray()) }
    return "Download/${Media.ROOT}/backups/$name"
  }

  private fun parse(text: String): JSONObject {
    val j = JSONObject(text)
    require(j.optString("app") == APP && j.optInt("version") == 1 && j.optJSONArray("media") != null) { "Not a TikTok Grab v2 backup file" }
    return j
  }

  fun inspect(text: String): Map<String, Any> {
    val j = parse(text)
    return mapOf("createdAt" to j.optLong("createdAt").toDouble(), "media" to j.getJSONArray("media").length(),
      "creators" to (j.optJSONArray("creators")?.length() ?: 0), "downloads" to (j.optJSONArray("downloads")?.length() ?: 0))
  }

  private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }

  fun restore(ctx: Context, text: String): Map<String, Any> {
    val j = parse(text)
    val db = Db.get(ctx)
    var merged = 0; var added = 0; var unavailable = 0
    db.tx {
      j.optJSONArray("creators")?.objects()?.forEach {
        db.creatorId(it.getString("platform"), it.getString("username"), it.optString("name"), it.optString("avatar"))?.let { id ->
          if (it.optInt("followed") == 1) db.exec("UPDATE creators SET followed=1 WHERE id=?", id)
        }
      }
      j.getJSONArray("media").objects().forEach { m ->
        val existing = db.rows("SELECT id FROM media WHERE uri=? OR (filename=? AND size=?)",
          listOf(m.getString("uri"), m.getString("filename"), m.getLong("size"))).firstOrNull()
        var id = (existing?.get("id") as Double?)?.toLong()
        if (id == null) {
          if (Media.head(ctx, android.net.Uri.parse(m.getString("uri"))) == null) { unavailable++; return@forEach }
          val v = ContentValues()
          listOf("uri", "platform", "kind", "filename", "mime", "description", "source_url", "origin").forEach { v.put(it, m.optString(it)) }
          listOf("idx", "size", "duration_ms", "width", "height", "popularity", "created_at", "downloaded_at").forEach { v.put(it, m.optLong(it)) }
          if (!m.isNull("item_key")) v.put("item_key", m.optString("item_key"))
          if (!m.isNull("creator_username")) db.creatorId(m.getString("creator_platform"), m.getString("creator_username"))?.let { v.put("creator_id", it) }
          id = db.insert("media", v)
          if (id < 0) return@forEach
          added++
        } else merged++
        if (m.optInt("liked") == 1) db.exec("UPDATE media SET liked=1 WHERE id=?", id)
        if (m.optInt("saved") == 1) db.exec("UPDATE media SET saved=1 WHERE id=?", id)
        JSONArray(m.optString("tags", "[]")).let { a -> for (i in 0 until a.length()) db.tag(id, a.getString(i)) }
        JSONArray(m.optString("collections", "[]")).let { a -> for (i in 0 until a.length()) db.collect(id, a.getString(i)) }
      }
      j.optJSONArray("downloads")?.objects()?.filter { it.optString("status") == "completed" }?.forEach {
        db.exec("INSERT OR IGNORE INTO downloads(item_key, idx, url, filename, kind, meta, status, total, bytes, created_at) VALUES(?,?,'',?,?,'{}','completed',?,?,?)",
          it.getString("item_key"), it.optLong("idx"), it.optString("filename"), it.optString("kind"), it.optLong("total"), it.optLong("total"), it.optLong("created_at"))
      }
      // Restored settings only fill gaps so current preferences are not overwritten.
      val prefs = DownloadService.settings(ctx)
      val edit = prefs.edit()
      j.optJSONObject("settings")?.let { s -> s.keys().forEach { k -> if (!prefs.contains(k)) when (val v = s.get(k)) {
        is Boolean -> edit.putBoolean(k, v); is Int -> edit.putInt(k, v); is String -> edit.putString(k, v) } } }
      edit.apply()
    }
    return mapOf("added" to added, "merged" to merged, "unavailable" to unavailable)
  }
}
