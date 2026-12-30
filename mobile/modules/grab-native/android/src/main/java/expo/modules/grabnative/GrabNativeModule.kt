package expo.modules.grabnative

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.webkit.CookieManager
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

class GrabFileProvider : FileProvider()

private const val PICK_TREE = 5201

class GrabNativeModule : Module() {
  private val ctx: Context get() = requireNotNull(appContext.reactContext).applicationContext
  private val db get() = Db.get(ctx)
  private var pending: Promise? = null
  private val thumbs = Dispatchers.IO.limitedParallelism(2)

  private fun ids(list: List<Double>) = list.map { it.toLong() }

  private fun installCrashLog() {
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { t, e ->
      runCatching { db.log("crash", e.stackTraceToString()) }
      previous?.uncaughtException(t, e)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("GrabNative")
    Events("onProgress")

    OnCreate {
      installCrashLog()
      // Resume a queue interrupted by process death.
      if (db.long("SELECT COUNT(*) FROM downloads WHERE status IN ('queued','running')") > 0) runCatching { DownloadService.start(ctx) }
    }

    // ---------- library ----------
    AsyncFunction("listMedia") { f: Map<String, Any?> ->
      val where = mutableListOf("1=1")
      val args = mutableListOf<Any?>()
      (f["kind"] as? String)?.let { where.add("m.kind=?"); args.add(it) }
      if (f["liked"] == true) where.add("m.liked=1")
      if (f["saved"] == true) where.add("m.saved=1")
      if (f["followed"] == true) where.add("c.followed=1")
      (f["creatorId"] as? Number)?.let { where.add("m.creator_id=?"); args.add(it.toLong()) }
      (f["tag"] as? String)?.let { where.add("m.id IN (SELECT media_id FROM media_tags x JOIN tags t ON t.id=x.tag_id WHERE t.name=?)"); args.add(it) }
      (f["collection"] as? String)?.let { where.add("m.id IN (SELECT media_id FROM collection_media x JOIN collections k ON k.id=x.collection_id WHERE k.name=?)"); args.add(it) }
      (f["search"] as? String)?.trim()?.takeIf { it.isNotEmpty() }?.let { q ->
        val like = "%" + q.removePrefix("#").removePrefix("@") + "%"
        where.add("(m.description LIKE ? OR m.filename LIKE ? OR c.username LIKE ? OR c.name LIKE ? OR m.id IN (SELECT media_id FROM media_tags x JOIN tags t ON t.id=x.tag_id WHERE t.name LIKE ?))")
        repeat(5) { args.add(like) }
      }
      val order = when (f["sort"]) {
        "oldest" -> "m.downloaded_at ASC"; "name" -> "m.filename COLLATE NOCASE"; "size" -> "m.size DESC"
        "popular" -> "m.popularity DESC"; "created" -> "m.created_at DESC"; else -> "m.downloaded_at DESC"
      }
      val limit = (f["limit"] as? Number)?.toInt() ?: 60
      val offset = (f["offset"] as? Number)?.toInt() ?: 0
      db.rows("""SELECT m.*, c.username, c.name AS creator_name, c.avatar,
        (SELECT group_concat(t.name, ',') FROM tags t JOIN media_tags x ON x.tag_id=t.id WHERE x.media_id=m.id) AS tags
        FROM media m LEFT JOIN creators c ON c.id=m.creator_id WHERE ${where.joinToString(" AND ")}
        ORDER BY $order, m.id DESC LIMIT $limit OFFSET $offset""", args)
    }
    AsyncFunction("setFlag") { id: Double, flag: String, on: Boolean ->
      require(flag == "liked" || flag == "saved")
      db.exec("UPDATE media SET $flag=? WHERE id=?", if (on) 1 else 0, id.toLong())
    }
    AsyncFunction("setPosition") { id: Double, ms: Double -> db.exec("UPDATE media SET position_ms=? WHERE id=?", ms.toLong(), id.toLong()) }
    AsyncFunction("addTag") { list: List<Double>, name: String -> db.tx { ids(list).forEach { db.tag(it, name) } } }
    AsyncFunction("removeTag") { id: Double, name: String ->
      db.exec("DELETE FROM media_tags WHERE media_id=? AND tag_id IN (SELECT id FROM tags WHERE name=?)", id.toLong(), name)
      db.exec("DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM media_tags)")
    }
    AsyncFunction("addToCollection") { list: List<Double>, name: String -> db.tx { ids(list).forEach { db.collect(it, name) } } }
    AsyncFunction("removeFromCollection") { list: List<Double>, name: String ->
      ids(list).forEach { db.exec("DELETE FROM collection_media WHERE media_id=? AND collection_id IN (SELECT id FROM collections WHERE name=?)", it, name) }
      db.exec("DELETE FROM collections WHERE id NOT IN (SELECT collection_id FROM collection_media)")
    }
    AsyncFunction("moveToCreator") { list: List<Double>, username: String ->
      db.tx { db.creatorId("tiktok", username.trim().removePrefix("@"))?.let { c -> ids(list).forEach { db.exec("UPDATE media SET creator_id=? WHERE id=?", c, it) } } }
    }
    AsyncFunction("listTags") { -> db.rows("SELECT t.name, COUNT(x.media_id) AS count FROM tags t JOIN media_tags x ON x.tag_id=t.id GROUP BY t.id ORDER BY t.name") }
    AsyncFunction("listCollections") { -> db.rows("SELECT k.name, COUNT(x.media_id) AS count FROM collections k JOIN collection_media x ON x.collection_id=k.id GROUP BY k.id ORDER BY k.name") }
    AsyncFunction("listCreators") { ->
      db.rows("""SELECT c.*, COUNT(m.id) AS count, COALESCE(SUM(m.saved),0) AS saved_count, COALESCE(SUM(m.size),0) AS bytes,
        MAX(m.downloaded_at) AS last FROM creators c LEFT JOIN media m ON m.creator_id=c.id GROUP BY c.id HAVING count>0 OR c.followed=1 ORDER BY last DESC""")
    }
    AsyncFunction("follow") { id: Double, on: Boolean -> db.exec("UPDATE creators SET followed=? WHERE id=?", if (on) 1 else 0, id.toLong()) }
    // Removing from the library never touches files unless deleteFiles is explicitly true.
    AsyncFunction("removeMedia") Coroutine { list: List<Double>, deleteFiles: Boolean ->
      withContext(Dispatchers.IO) {
        var failures = 0
        ids(list).forEach { id ->
          val row = db.rows("SELECT uri, item_key, idx FROM media WHERE id=?", listOf(id)).firstOrNull() ?: return@forEach
          if (deleteFiles && !Media.delete(ctx, Uri.parse(row["uri"] as String)) && Media.head(ctx, Uri.parse(row["uri"] as String)) != null) { failures++; return@forEach }
          db.exec("DELETE FROM media WHERE id=?", id)
          row["item_key"]?.let { db.exec("DELETE FROM downloads WHERE item_key=? AND idx=?", it, (row["idx"] as Double).toLong()) }
        }
        failures
      }
    }

    // ---------- downloads ----------
    AsyncFunction("enqueue") { items: List<Map<String, Any?>> ->
      var added = 0; var skipped = 0
      val skipDup = DownloadService.settings(ctx).getBoolean("skipDuplicates", true)
      db.tx {
        items.forEach { item ->
          val key = item["key"] as String
          val files = item["files"] as List<*>
          val meta = JSONObject()
          listOf("pageUrl", "username", "name", "avatar", "description", "likes", "createdAt").forEach { k -> item[k]?.let { meta.put(k, it) } }
          files.forEachIndexed { i, raw ->
            val file = raw as Map<*, *>
            val idx = (file["index"] as? Number)?.toInt() ?: i
            val have = db.long("SELECT COUNT(*) FROM media WHERE item_key=? AND idx=? AND origin NOT LIKE '%-missing'", key, idx) > 0
            val state = db.rows("SELECT status FROM downloads WHERE item_key=? AND idx=?", listOf(key, idx)).firstOrNull()?.get("status")
            if ((have && skipDup) || state == "queued" || state == "running") skipped++
            else {
              val ext = file["ext"] as String
              var name = Util.fileName(item["username"] as? String ?: "", item["description"] as? String ?: "", key, idx, maxOf(files.size, idx + 1), ext)
              if (have) name = name.removeSuffix(".$ext") + "_${System.currentTimeMillis()}.$ext"
              db.exec("DELETE FROM downloads WHERE item_key=? AND idx=?", key, idx)
              db.exec("INSERT INTO downloads(item_key, idx, url, filename, kind, user_agent, meta, status, created_at) VALUES(?,?,?,?,?,?,?,'queued',?)",
                key, idx, file["url"] as String, name, file["kind"] as String, item["userAgent"] as? String ?: "", meta.toString(), System.currentTimeMillis())
              added++
            }
          }
        }
      }
      if (added > 0) DownloadService.start(ctx)
      mapOf("added" to added, "skipped" to skipped)
    }
    AsyncFunction("listDownloads") { ->
      db.rows("""SELECT id, item_key, idx, filename, kind, status, bytes, total, speed, attempts, error, duration_ms, meta FROM downloads
        ORDER BY CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 WHEN 'paused' THEN 2 WHEN 'failed' THEN 3 ELSE 4 END, created_at DESC LIMIT 200""")
    }
    AsyncFunction("knownKeys") { keys: List<String> -> keys.filter { db.long("SELECT COUNT(*) FROM media WHERE item_key=?", it) > 0 } }
    AsyncFunction("control") { action: String, list: List<Double> ->
      val targets = if (list.isEmpty()) db.rows("SELECT id FROM downloads").map { (it["id"] as Double).toLong() } else ids(list)
      db.tx {
        targets.forEach { id ->
          when (action) {
            "pause" -> db.exec("UPDATE downloads SET status='paused', speed=0 WHERE id=? AND status IN ('queued','running')", id)
            "resume" -> db.exec("UPDATE downloads SET status='queued', error='' WHERE id=? AND status='paused'", id)
            "retry" -> db.exec("UPDATE downloads SET status='queued', error='', attempts=0 WHERE id=? AND status IN ('failed','cancelled') AND url<>''", id)
            "cancel" -> {
              db.exec("UPDATE downloads SET status='cancelled', speed=0 WHERE id=? AND status<>'completed'", id)
              if (db.long("SELECT COUNT(*) FROM downloads WHERE id=? AND status='cancelled'", id) > 0) DownloadService.part(ctx, id).delete()
            }
            "clear" -> db.exec("DELETE FROM downloads WHERE id=? AND status IN ('completed','cancelled')", id)
          }
        }
      }
      if (action == "resume" || action == "retry") DownloadService.start(ctx)
    }

    // ---------- migration / storage ----------
    AsyncFunction("pickFolder") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null || pending != null) promise.reject("E_PICK", "Cannot open the folder picker now", null)
      else {
        pending = promise
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
          .putExtra("android.provider.extra.INITIAL_URI", Uri.parse("content://com.android.externalstorage.documents/document/primary%3ADownload%2FTikTokGrab"))
        activity.startActivityForResult(intent, PICK_TREE)
      }
    }
    OnActivityResult { _, payload ->
      if (payload.requestCode == PICK_TREE) {
        val promise = pending; pending = null
        val uri = payload.data?.data
        if (payload.resultCode != Activity.RESULT_OK || uri == null) promise?.resolve(null)
        else {
          ctx.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
          promise?.resolve(uri.toString())
        }
      }
    }
    AsyncFunction("scanLibrary") Coroutine { tree: String ->
      withContext(Dispatchers.IO) { Library.scan(ctx, tree) { d, t -> sendEvent("onProgress", mapOf("task" to "scan", "done" to d, "total" to t)) } }
    }
    AsyncFunction("verifyLibrary") Coroutine { -> withContext(Dispatchers.IO) { Library.verify(ctx) } }
    AsyncFunction("storageStats") { ->
      val fs = StatFs(Environment.getExternalStorageDirectory().path)
      fun size(f: File) = f.walkTopDown().filter { it.isFile }.sumOf { it.length() }
      mapOf("free" to fs.availableBytes.toDouble(), "total" to fs.totalBytes.toDouble(),
        "library" to db.long("SELECT SUM(size) FROM media").toDouble(), "files" to db.long("SELECT COUNT(*) FROM media").toDouble(),
        "cache" to size(ctx.cacheDir).toDouble(), "partial" to size(File(ctx.filesDir, "parts")).toDouble(),
        "database" to ctx.getDatabasePath("grab.db").length().toDouble(), "schema" to Db.VERSION,
        "lastMigration" to db.rows("SELECT * FROM migrations ORDER BY id DESC LIMIT 1").firstOrNull())
    }
    AsyncFunction("clearCache") { -> listOf("thumbs", "frames", "share").forEach { File(ctx.cacheDir, it).deleteRecursively() } }

    // ---------- media ----------
    AsyncFunction("thumbnail") Coroutine { uri: String -> withContext(thumbs) { Media.thumbnail(ctx, uri) } }
    AsyncFunction("previewFrames") Coroutine { uri: String, interval: Double ->
      withContext(Dispatchers.IO) { Media.previewFrames(ctx, uri, interval.toLong(), 120) }
    }
    AsyncFunction("exportFrames") Coroutine { uri: String, times: List<Double>, name: String, tree: String? ->
      withContext(Dispatchers.IO) {
        Media.exportFrames(ctx, uri, times.map { it.toLong() }, name, tree) { d, t -> sendEvent("onProgress", mapOf("task" to "frames", "done" to d, "total" to t)) }
      }
    }
    AsyncFunction("exportFiles") Coroutine { list: List<Double>, tree: String ->
      withContext(Dispatchers.IO) {
        var done = 0
        ids(list).forEachIndexed { i, id ->
          db.rows("SELECT uri, filename, mime FROM media WHERE id=?", listOf(id)).firstOrNull()?.let { r ->
            runCatching {
              val name = (r["filename"] as String).removeSuffix(".nomedia")
              val ext = Util.extFor(r["mime"] as String)
              Media.createInTree(ctx, Uri.parse(tree), if (name.endsWith(".$ext", true)) name else "$name.$ext", r["mime"] as String) { out ->
                ctx.contentResolver.openInputStream(Uri.parse(r["uri"] as String))!!.use { it.copyTo(out) }
              }
              done++
            }.onFailure { db.log("error", "Export failed: ${it.message}") }
          }
          sendEvent("onProgress", mapOf("task" to "export", "done" to i + 1, "total" to list.size))
        }
        done
      }
    }
    AsyncFunction("share") Coroutine { list: List<Double> ->
      val uris = withContext(Dispatchers.IO) {
        val dir = File(ctx.cacheDir, "share").apply { deleteRecursively(); mkdirs() }
        ids(list).take(30).mapNotNull { id ->
          val r = db.rows("SELECT uri, filename, mime FROM media WHERE id=?", listOf(id)).firstOrNull() ?: return@mapNotNull null
          // Legacy names (.nomedia) are copied under a proper extension so receiving apps accept them.
          val name = r["filename"] as String
          val ext = Util.extFor(r["mime"] as String)
          val f = File(dir, Util.safeName(name.removeSuffix(".nomedia").substringBeforeLast('.'), 120) + "_$id.$ext")
          ctx.contentResolver.openInputStream(Uri.parse(r["uri"] as String))!!.use { i -> f.outputStream().use { i.copyTo(it) } }
          FileProvider.getUriForFile(ctx, "${ctx.packageName}.grabfiles", f)
        }
      }
      if (uris.isNotEmpty()) {
        val send = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE).setType("*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (uris.size == 1) send.putExtra(Intent.EXTRA_STREAM, uris[0]) else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        send.clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
        ctx.startActivity(Intent.createChooser(send, "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
    AsyncFunction("readText") { uri: String ->
      val bytes = ctx.contentResolver.openInputStream(Uri.parse(uri))!!.use { it.readBytes() }
      require(bytes.size < 30_000_000) { "File is too large" }
      bytes.toString(Charsets.UTF_8)
    }
    AsyncFunction("clipboard") { ->
      (ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip?.getItemAt(0)?.coerceToText(ctx)?.toString() ?: ""
    }

    // ---------- backup ----------
    AsyncFunction("backup") Coroutine { -> withContext(Dispatchers.IO) { Backup.create(ctx) } }
    AsyncFunction("inspectBackup") { text: String -> Backup.inspect(text) }
    AsyncFunction("restoreBackup") Coroutine { text: String -> withContext(Dispatchers.IO) { Backup.restore(ctx, text) } }

    // ---------- sessions (cookies stay inside Android's app-private WebView store) ----------
    AsyncFunction("sessionStatus") { ->
      fun has(url: String) = CookieManager.getInstance().getCookie(url)?.split(';')?.any { it.trim().startsWith("sessionid=") && it.trim().length > 10 } == true
      mapOf("tiktok" to has("https://www.tiktok.com"), "instagram" to has("https://www.instagram.com"))
    }
    AsyncFunction("importCookies") { text: String ->
      val cookies = Util.parseCookiesTxt(text, System.currentTimeMillis() / 1000)
      val cm = CookieManager.getInstance()
      cookies.forEach { cm.setCookie(it.url, it.value) }
      cm.flush()
      cookies.size
    }
    AsyncFunction("signOut") { domain: String ->
      require(domain == "tiktok.com" || domain == "instagram.com")
      val cm = CookieManager.getInstance()
      for (url in listOf("https://$domain", "https://www.$domain", "https://m.$domain")) {
        cm.getCookie(url)?.split(';')?.forEach { pair ->
          val name = pair.substringBefore('=').trim()
          for (d in listOf("", "; Domain=.$domain", "; Domain=www.$domain")) cm.setCookie(url, "$name=; Max-Age=0; Path=/; Secure$d")
        }
      }
      cm.flush()
    }

    // ---------- settings / diagnostics ----------
    AsyncFunction("getSettings") { -> DownloadService.settings(ctx).all }
    AsyncFunction("setSetting") { key: String, value: Any ->
      val e = DownloadService.settings(ctx).edit()
      when (value) { is Boolean -> e.putBoolean(key, value); is Number -> e.putInt(key, value.toInt()); else -> e.putString(key, value.toString()) }
      e.apply()
    }
    AsyncFunction("hasHevc") { -> Media.hasHevc() }
    AsyncFunction("log") { level: String, message: String -> db.log(level, message) }
    AsyncFunction("listLogs") { -> db.rows("SELECT ts, level, message FROM logs ORDER BY id DESC LIMIT 200") }
    AsyncFunction("clearLogs") { -> db.exec("DELETE FROM logs") }
    AsyncFunction("requestNotifications") { ->
      val activity = appContext.currentActivity
      if (Build.VERSION.SDK_INT >= 33 && activity != null &&
        ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
        activity.requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5202)
    }
  }
}
