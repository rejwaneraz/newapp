package expo.modules.grabnative

import org.json.JSONArray
import org.json.JSONObject

/**
 * Tolerant reader for the old app's Backup/meta/tiktokgrab.json. The exact schema was not available,
 * so this walks the whole document and recognises common field names. Unknown fields are ignored.
 */
object LegacyMeta {
  data class Rec(
    var id: String = "", var file: String = "", var username: String = "", var name: String = "",
    var desc: String = "", var url: String = "", var date: Long = 0, var liked: Boolean = false, var saved: Boolean = false,
    val tags: MutableSet<String> = mutableSetOf(), val collections: MutableSet<String> = mutableSetOf()
  )

  private fun str(o: JSONObject, vararg keys: String): String {
    for (k in keys) { val v = o.opt(k); if (v is String && v.isNotBlank()) return v; if (v is Number) return v.toString() }
    return ""
  }
  private fun flag(o: JSONObject, vararg keys: String) = keys.any { o.opt(it) == true || o.opt(it) == 1 }
  private fun strings(v: Any?): List<String> = when (v) {
    is JSONArray -> (0 until v.length()).mapNotNull { i ->
      when (val e = v.opt(i)) { is String -> e; is Number -> e.toString()
        is JSONObject -> str(e, "id", "videoId", "video_id", "aweme_id", "file", "filename", "name").ifEmpty { null }
        else -> null } }
    is JSONObject -> v.keys().asSequence().filter { v.opt(it) != false }.toList()
    else -> emptyList()
  }

  fun baseName(path: String): String {
    var n = path.substringAfterLast('/')
    n = n.removeSuffix(".nomedia")
    return n.replace(Regex("\\.(mp4|jpg|jpeg|png|webp|webm)$", RegexOption.IGNORE_CASE), "").removeSuffix(".nomedia")
  }

  fun parse(text: String): List<Rec> {
    val recs = LinkedHashMap<String, Rec>()
    fun rec(key: String) = recs.getOrPut(baseName(key)) {
      Rec().also { if (key.matches(Regex("\\d{8,}"))) it.id = key else it.file = key }
    }
    fun walk(node: Any?, parentKey: String, depth: Int) {
      if (depth > 12) return
      if (node is JSONArray) { for (i in 0 until node.length()) walk(node.opt(i), parentKey, depth + 1); return }
      if (node !is JSONObject) return
      val id = str(node, "id", "videoId", "video_id", "aweme_id", "awemeId", "itemId")
      val file = str(node, "file", "filename", "fileName", "path", "filepath", "localPath")
      val isRecord = file.isNotEmpty() || id.matches(Regex("\\d{8,}"))
      if (isRecord) {
        val r = rec(file.ifEmpty { id })
        if (id.isNotEmpty()) r.id = id
        if (file.isNotEmpty()) r.file = file
        val author = node.opt("author") ?: node.opt("creator")
        if (author is JSONObject) {
          r.username = str(author, "uniqueId", "unique_id", "username", "id").ifEmpty { r.username }
          r.name = str(author, "nickname", "name", "displayName").ifEmpty { r.name }
        } else if (author is String) r.username = author.removePrefix("@")
        r.username = str(node, "username", "uniqueId", "authorUsername").removePrefix("@").ifEmpty { r.username }
        r.name = str(node, "nickname", "authorName", "creatorName").ifEmpty { r.name }
        r.desc = str(node, "desc", "description", "caption", "title").ifEmpty { r.desc }
        r.url = str(node, "url", "sourceUrl", "source_url", "webUrl", "link").ifEmpty { r.url }
        val d = str(node, "downloadedAt", "downloaded_at", "downloadDate", "date", "addedAt", "timestamp").toLongOrNull() ?: 0
        if (d > 0) r.date = if (d < 100_000_000_000L) d * 1000 else d
        r.liked = r.liked || flag(node, "liked", "isLiked")
        r.saved = r.saved || flag(node, "saved", "isSaved", "favorite", "isFavorite", "bookmarked")
        r.tags.addAll(strings(node.opt("tags")))
        r.collections.addAll(strings(node.opt("collections")))
        str(node, "collection").takeIf { it.isNotEmpty() }?.let { r.collections.add(it) }
      }
      for (k in node.keys()) {
        val v = node.opt(k)
        val key = k.lowercase()
        if (!isRecord && key in listOf("likes", "liked")) strings(v).forEach { rec(it).liked = true }
        if (!isRecord && key in listOf("saved", "favorites", "bookmarks")) strings(v).forEach { rec(it).saved = true }
        if (!isRecord && key == "tags" && v is JSONObject) for (t in v.keys()) {
          val list = strings(v.opt(t))
          if (t.matches(Regex("\\d{8,}")) || t.contains('.')) rec(t).tags.addAll(list) else list.forEach { rec(it).tags.add(t) }
        }
        if (!isRecord && key == "collections") {
          if (v is JSONObject) for (c in v.keys()) strings((v.opt(c) as? JSONObject)?.opt("items") ?: v.opt(c)).forEach { rec(it).collections.add(c) }
          if (v is JSONArray) for (i in 0 until v.length()) (v.opt(i) as? JSONObject)?.let { c ->
            val n = str(c, "name", "title")
            val items = c.opt("items") ?: c.opt("videos") ?: c.opt("ids")
            if (n.isNotEmpty()) strings(items).forEach { rec(it).collections.add(n) }
          }
        }
        // A map keyed by video id: {"7123...": {...}}
        if (v is JSONObject && k.matches(Regex("\\d{8,}")) && !v.has("id")) v.put("id", k)
        walk(v, k, depth + 1)
      }
    }
    val t = text.trim().removePrefix("\uFEFF")
    walk(if (t.startsWith("[")) JSONArray(t) else JSONObject(t), "", 0)
    return recs.values.toList()
  }

  /** Match a scanned file to a record: exact base name first, then a numeric id contained in the file name. */
  fun matcher(recs: List<Rec>): (String) -> Rec? {
    val byName = recs.filter { it.file.isNotEmpty() }.associateBy { baseName(it.file) }
    val byId = recs.filter { it.id.length >= 8 }.associateBy { it.id }
    return { fileName ->
      byName[baseName(fileName)] ?: Regex("\\d{8,}").findAll(fileName).mapNotNull { byId[it.value] }.firstOrNull()
    }
  }
}
