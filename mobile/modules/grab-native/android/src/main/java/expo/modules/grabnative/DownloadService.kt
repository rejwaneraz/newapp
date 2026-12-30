package expo.modules.grabnative

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.Uri
import android.os.IBinder
import android.os.PowerManager
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap

/** Foreground service that drains the persistent download queue. */
class DownloadService : Service() {
  companion object {
    private const val CHANNEL = "downloads"
    private const val ID = 4101
    fun settings(ctx: Context) = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE)
    fun part(ctx: Context, id: Long) = File(File(ctx.filesDir, "parts").apply { mkdirs() }, "$id.part")
    fun start(ctx: Context) = ContextCompat.startForegroundService(ctx, Intent(ctx, DownloadService::class.java))
  }

  private class Permanent(message: String) : Exception(message)
  private class Stopped : Exception()

  private val db by lazy { Db.get(this) }
  private val active = ConcurrentHashMap<Long, Thread>()
  private var wake: PowerManager.WakeLock? = null
  private var completed = 0
  private var failed = 0
  @Volatile private var shuttingDown = false
  private var monitor: Thread? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    val nm = getSystemService(NotificationManager::class.java)
    nm.createNotificationChannel(NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW))
    wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tiktokgrab:download").apply { acquire(6 * 3600_000L) }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    startForeground(ID, notification("Preparing downloads", 0, true), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
    if (monitor?.isAlive != true) {
      // Rows left "running" by a killed process are resumed from their .part files.
      if (active.isEmpty()) db.exec("UPDATE downloads SET status='queued' WHERE status='running'")
      shuttingDown = false
      monitor = Thread { drain() }.also { it.start() }
    }
    return START_STICKY
  }

  private fun drain() {
    var idle = 0
    while (!shuttingDown) {
      val limit = settings(this).getInt("concurrency", 2).coerceIn(1, 4)
      while (active.size < limit) {
        val row = claim() ?: break
        val id = (row["id"] as Double).toLong()
        val t = Thread { try { run(row) } finally { active.remove(id) } }
        active[id] = t; t.start()
      }
      val pending = db.long("SELECT COUNT(*) FROM downloads WHERE status IN ('queued','running')")
      if (active.isEmpty() && pending == 0L) { if (++idle > 2) break } else {
        idle = 0
        val bytes = db.long("SELECT SUM(bytes) FROM downloads WHERE status='running'")
        val total = db.long("SELECT SUM(total) FROM downloads WHERE status='running'")
        notify(notification("$pending file(s) remaining", if (total > 0) (bytes * 100 / total).toInt() else 0, total <= 0))
      }
      Thread.sleep(700)
    }
    if ((completed > 0 || failed > 0) && settings(this).getBoolean("notifications", true)) {
      getSystemService(NotificationManager::class.java).notify(ID + 1, NotificationCompat.Builder(this, CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_download_done).setContentTitle("Downloads finished")
        .setContentText("$completed completed, $failed failed").setContentIntent(open()).setAutoCancel(true).build())
    }
    completed = 0; failed = 0
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun open(): PendingIntent = PendingIntent.getActivity(this, 0,
    packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE)

  private fun notification(text: String, progress: Int, indeterminate: Boolean): Notification =
    NotificationCompat.Builder(this, CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle("TikTok Grab").setContentText(text).setProgress(100, progress, indeterminate)
      .setContentIntent(open()).setOngoing(true).setOnlyAlertOnce(true).build()

  private fun notify(n: Notification) = getSystemService(NotificationManager::class.java).notify(ID, n)

  @Synchronized private fun claim(): Map<String, Any?>? = db.tx {
    db.rows("SELECT * FROM downloads WHERE status='queued' ORDER BY created_at, id LIMIT 20")
      .firstOrNull { !active.containsKey((it["id"] as Double).toLong()) }
      ?.also { db.exec("UPDATE downloads SET status='running', error='' WHERE id=?", (it["id"] as Double).toLong()) }
  }

  private fun status(id: Long) = db.rows("SELECT status FROM downloads WHERE id=?", listOf(id)).firstOrNull()?.get("status")

  private fun run(row: Map<String, Any?>) {
    val id = (row["id"] as Double).toLong()
    val part = part(this, id)
    val started = System.currentTimeMillis()
    var attempt = 0
    val retries = settings(this).getInt("retries", 3)
    while (true) {
      try {
        fetch(id, row["url"] as String, row["user_agent"] as String, part)
        finish(id, row, part, System.currentTimeMillis() - started)
        completed++
        return
      } catch (e: Stopped) {
        if (status(id) == "cancelled" || status(id) == null) part.delete()
        return
      } catch (e: Exception) {
        attempt++
        db.exec("UPDATE downloads SET attempts=?, speed=0 WHERE id=?", attempt, id)
        if (e is Permanent || attempt > retries) {
          if (e is Permanent) part.delete()
          db.exec("UPDATE downloads SET status='failed', error=? WHERE id=? AND status='running'", e.message ?: e.javaClass.simpleName, id)
          db.log("error", "Download $id failed: ${e.message}")
          failed++
          return
        }
        Thread.sleep(2000L shl (attempt - 1).coerceAtMost(4))
        if (status(id) != "running") return
      }
    }
  }

  private fun connect(start: String, ua: String, offset: Long): HttpURLConnection {
    var url = URL(start)
    repeat(8) {
      if (url.protocol != "https") throw Permanent("Refusing non-HTTPS download")
      val c = url.openConnection() as HttpURLConnection
      c.instanceFollowRedirects = false
      c.connectTimeout = 20000; c.readTimeout = 30000
      if (ua.isNotBlank()) c.setRequestProperty("User-Agent", ua)
      val host = url.host
      if (host.contains("tiktok")) c.setRequestProperty("Referer", "https://www.tiktok.com/")
      if (host.contains("instagram") || host.contains("fbcdn")) c.setRequestProperty("Referer", "https://www.instagram.com/")
      // Cookies are looked up per host so they are never forwarded across redirects to other sites.
      CookieManager.getInstance().getCookie(url.toString())?.let { c.setRequestProperty("Cookie", it) }
      c.setRequestProperty("Accept-Encoding", "identity")
      if (offset > 0) c.setRequestProperty("Range", "bytes=$offset-")
      if (c.responseCode in 300..399) {
        url = URL(url, c.getHeaderField("Location") ?: throw IOException("Redirect without location"))
        c.disconnect()
      } else return c
    }
    throw Permanent("Too many redirects")
  }

  private fun fetch(id: Long, url: String, ua: String, part: File) {
    var offset = if (part.exists()) part.length() else 0
    val c = connect(url, ua, offset)
    try {
      val code = c.responseCode
      if (code == 416) { part.delete(); throw IOException("Server rejected resume; restarting") }
      if (code == 401 || code == 403 || code == 404 || code == 410)
        throw Permanent("HTTP $code: the link expired or access is not permitted. Retry fetches a fresh link.")
      if (code != 200 && code != 206) throw IOException("HTTP $code")
      if (c.contentType?.startsWith("text/") == true) throw Permanent("Server returned a web page instead of media (sign-in or verification needed)")
      val resumed = code == 206 && c.getHeaderField("Content-Range")?.startsWith("bytes $offset-") == true
      if (code == 206 && !resumed) { part.delete(); throw IOException("Unexpected range; restarting") }
      if (!resumed) offset = 0
      val length = c.contentLengthLong
      val total = if (length >= 0) offset + length else 0
      var done = offset
      var mark = System.currentTimeMillis()
      var markBytes = done
      db.exec("UPDATE downloads SET total=?, bytes=? WHERE id=?", total, done, id)
      c.inputStream.use { input ->
        FileOutputStream(part, resumed).use { out ->
          val buf = ByteArray(64 * 1024)
          while (true) {
            val n = input.read(buf)
            if (n < 0) break
            out.write(buf, 0, n); done += n
            val now = System.currentTimeMillis()
            if (now - mark >= 600) {
              if (status(id) != "running") throw Stopped()
              db.exec("UPDATE downloads SET bytes=?, speed=? WHERE id=?", done, (done - markBytes) * 1000 / (now - mark), id)
              mark = now; markBytes = done
            }
          }
          out.fd.sync()
        }
      }
      if (total > 0 && done != total) throw IOException("Connection lost at $done of $total bytes")
      db.exec("UPDATE downloads SET bytes=?, total=? WHERE id=?", done, done, id)
    } finally { c.disconnect() }
  }

  /** Verify, publish under the final name, then register. Nothing is recorded as complete before all checks pass. */
  private fun finish(id: Long, row: Map<String, Any?>, part: File, elapsed: Long) {
    if (status(id) != "running") throw Stopped()
    val size = part.length()
    if (size <= 0) throw IOException("Empty file")
    val head = part.inputStream().use { val b = ByteArray(32); val n = it.read(b); b.copyOf(maxOf(n, 0)) }
    val mime = Util.sniff(head) ?: throw Permanent("Downloaded data is not a recognised media file")
    val kind = if (mime.startsWith("video/")) "video" else "photo"
    if (kind != row["kind"]) throw Permanent("Expected a ${row["kind"]} but received $mime")
    val info = Media.probe(this, Uri.fromFile(part), mime) ?: throw Permanent("The file could not be decoded on this device")
    val meta = JSONObject(row["meta"] as String)
    val username = meta.optString("username")
    val name = (row["filename"] as String).substringBeforeLast('.') + "." + Util.extFor(mime)
    val dir = "${Media.ROOT}/library/${Util.safeName(username.ifBlank { "unknown" }, 60)}"
    val uri = Media.publish(this, dir, name, mime) { out -> part.inputStream().use { it.copyTo(out, 64 * 1024) } }
    if (Media.length(this, uri) != size) { Media.delete(this, uri); throw IOException("Saved file size mismatch (is storage full?)") }
    db.tx {
      val key = row["item_key"] as String
      val idx = (row["idx"] as Double).toLong()
      val v = ContentValues()
      v.put("uri", uri.toString()); v.put("item_key", key); v.put("idx", idx); v.put("platform", key.substringBefore(':'))
      db.creatorId(key.substringBefore(':'), username, meta.optString("name"), meta.optString("avatar"))?.let { v.put("creator_id", it) }
      v.put("kind", kind); v.put("filename", name); v.put("size", size); v.put("mime", mime)
      v.put("duration_ms", info.durationMs); v.put("width", info.width); v.put("height", info.height)
      v.put("description", meta.optString("description")); v.put("source_url", meta.optString("pageUrl"))
      v.put("popularity", meta.optLong("likes")); v.put("created_at", meta.optLong("createdAt"))
      v.put("downloaded_at", System.currentTimeMillis())
      db.insert("media", v)
      db.exec("UPDATE downloads SET status='completed', speed=0, duration_ms=?, total=?, bytes=? WHERE id=?", elapsed, size, size, id)
    }
    part.delete()
  }

  // Android 15+ limits dataSync services to a daily budget.
  override fun onTimeout(startId: Int, fgsType: Int) {
    shuttingDown = true
    db.exec("UPDATE downloads SET status='paused', error='Paused by Android background time limit' WHERE status IN ('queued','running')")
    stopSelf()
  }

  override fun onDestroy() {
    shuttingDown = true
    wake?.takeIf { it.isHeld }?.release()
    super.onDestroy()
  }
}
