package expo.modules.grabnative

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaCodecList
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import java.io.File
import java.io.OutputStream
import java.security.MessageDigest

object Media {
  const val ROOT = "TikTokGrabV2"

  data class Info(val durationMs: Long = 0, val width: Int = 0, val height: Int = 0)

  fun head(ctx: Context, uri: Uri): ByteArray? = runCatching {
    ctx.contentResolver.openInputStream(uri)?.use { s ->
      val b = ByteArray(32); var n = 0
      while (n < b.size) { val r = s.read(b, n, b.size - n); if (r < 0) break; n += r }
      b.copyOf(n)
    }
  }.getOrNull()

  /** Returns null when the platform cannot identify the media. */
  fun probe(ctx: Context, uri: Uri, mime: String): Info? = runCatching {
    if (mime.startsWith("image/")) {
      val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      ctx.contentResolver.openInputStream(uri)!!.use { BitmapFactory.decodeStream(it, null, o) }
      if (o.outWidth <= 0) null else Info(0, o.outWidth, o.outHeight)
    } else {
      val r = MediaMetadataRetriever()
      try {
        r.setDataSource(ctx, uri)
        fun n(k: Int) = r.extractMetadata(k)?.toLongOrNull() ?: 0
        val w = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH).toInt()
        val h = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT).toInt()
        val rot = n(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)
        if (w <= 0) null else Info(n(MediaMetadataRetriever.METADATA_KEY_DURATION), if (rot % 180 != 0L) h else w, if (rot % 180 != 0L) w else h)
      } finally { r.release() }
    }
  }.getOrNull()

  /** Creates a new MediaStore entry, streams into it, and removes it again if writing fails. */
  fun publish(ctx: Context, dir: String, name: String, mime: String, pictures: Boolean = false, write: (OutputStream) -> Unit): Uri {
    val base = if (pictures) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS
    val collection = if (pictures) MediaStore.Images.Media.EXTERNAL_CONTENT_URI else MediaStore.Downloads.EXTERNAL_CONTENT_URI
    val values = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, name)
      put(MediaStore.MediaColumns.MIME_TYPE, mime)
      put(MediaStore.MediaColumns.RELATIVE_PATH, "$base/$dir")
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val uri = ctx.contentResolver.insert(collection, values) ?: error("Could not create file in shared storage")
    try {
      ctx.contentResolver.openOutputStream(uri)!!.use(write)
      ctx.contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
    } catch (e: Exception) {
      ctx.contentResolver.delete(uri, null, null); throw e
    }
    return uri
  }

  fun length(ctx: Context, uri: Uri): Long =
    runCatching { ctx.contentResolver.openFileDescriptor(uri, "r")!!.use { it.statSize } }.getOrDefault(-1)

  fun delete(ctx: Context, uri: Uri): Boolean = runCatching {
    if (DocumentsContract.isDocumentUri(ctx, uri)) DocumentsContract.deleteDocument(ctx.contentResolver, uri)
    else ctx.contentResolver.delete(uri, null, null) > 0
  }.getOrDefault(false)

  private fun md5(s: String) = MessageDigest.getInstance("MD5").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }

  fun thumbnail(ctx: Context, uri: String): String? {
    val dir = File(ctx.cacheDir, "thumbs").apply { mkdirs() }
    val out = File(dir, md5(uri) + ".jpg")
    if (out.length() > 0) return Uri.fromFile(out).toString()
    val r = MediaMetadataRetriever()
    return try {
      r.setDataSource(ctx, Uri.parse(uri))
      val bmp = r.getScaledFrameAtTime(0, MediaMetadataRetriever.OPTION_CLOSEST_SYNC, 480, 854) ?: return null
      val tmp = File(dir, out.name + ".tmp")
      tmp.outputStream().use { bmp.compress(Bitmap.CompressFormat.JPEG, 80, it) }
      bmp.recycle(); tmp.renameTo(out)
      Uri.fromFile(out).toString()
    } catch (e: Exception) { null } finally { r.release() }
  }

  fun hasHevc() = MediaCodecList(MediaCodecList.REGULAR_CODECS).codecInfos
    .any { !it.isEncoder && it.supportedTypes.any { t -> t.equals("video/hevc", true) } }

  fun previewFrames(ctx: Context, uri: String, intervalMs: Long, max: Int): List<Map<String, Any>> {
    val dir = File(ctx.cacheDir, "frames").apply { deleteRecursively(); mkdirs() }
    val r = MediaMetadataRetriever()
    try {
      r.setDataSource(ctx, Uri.parse(uri))
      val dur = r.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
      val step = maxOf(intervalMs, 40, dur / max + 1)
      return (0 until dur step step).mapNotNull { t ->
        val b = r.getScaledFrameAtTime(t * 1000, MediaMetadataRetriever.OPTION_CLOSEST, 240, 426) ?: return@mapNotNull null
        val f = File(dir, "p$t.jpg"); f.outputStream().use { b.compress(Bitmap.CompressFormat.JPEG, 75, it) }; b.recycle()
        mapOf("timeMs" to t.toDouble(), "uri" to Uri.fromFile(f).toString())
      }
    } finally { r.release() }
  }

  /** Full-resolution PNG frames, either into Pictures/TikTokGrabV2/<name> or a user-chosen folder. */
  fun exportFrames(ctx: Context, uri: String, times: List<Long>, name: String, tree: String?, progress: (Int, Int) -> Unit): Int {
    val r = MediaMetadataRetriever()
    var done = 0
    try {
      r.setDataSource(ctx, Uri.parse(uri))
      val folder = Util.safeName(name.substringBeforeLast('.'), 80)
      times.forEachIndexed { i, t ->
        val b = r.getFrameAtTime(t * 1000, MediaMetadataRetriever.OPTION_CLOSEST) ?: return@forEachIndexed
        val file = "${folder}_${t}ms.png"
        if (tree == null) publish(ctx, "$ROOT/$folder", file, "image/png", true) { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
        else createInTree(ctx, Uri.parse(tree), file, "image/png") { b.compress(Bitmap.CompressFormat.PNG, 100, it) }
        b.recycle(); done++; progress(i + 1, times.size)
      }
    } finally { r.release() }
    return done
  }

  fun createInTree(ctx: Context, tree: Uri, name: String, mime: String, write: (OutputStream) -> Unit) {
    val parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree))
    val doc = DocumentsContract.createDocument(ctx.contentResolver, parent, mime, name) ?: error("Could not create $name")
    ctx.contentResolver.openOutputStream(doc)!!.use(write)
  }
}
