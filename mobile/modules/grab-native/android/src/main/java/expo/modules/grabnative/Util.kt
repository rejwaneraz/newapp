package expo.modules.grabnative

/** Pure helpers (no Android types) so they can be unit tested on the JVM. */
object Util {
  private val illegal = Regex("[\\\\/:*?\"<>|\\p{Cc}]+")

  /** Keeps Bangla, emoji and other Unicode; strips characters filesystems reject; truncates by UTF-8 bytes. */
  fun safeName(raw: String, maxBytes: Int = 150): String {
    val cleaned = raw.replace(illegal, " ").replace(Regex("\\s+"), " ").trim().trim('.').trim()
    val out = StringBuilder()
    var bytes = 0
    var i = 0
    while (i < cleaned.length) {
      val cp = cleaned.codePointAt(i)
      val s = String(Character.toChars(cp))
      val n = s.toByteArray(Charsets.UTF_8).size
      if (bytes + n > maxBytes) break
      out.append(s); bytes += n; i += Character.charCount(cp)
    }
    return out.toString().trim().ifEmpty { "media" }
  }

  fun fileName(creator: String, desc: String, key: String, index: Int, count: Int, ext: String): String {
    val id = safeName(key.substringAfter(':'), 40)
    val stem = safeName(listOf(creator, safeName(desc, 90).takeIf { desc.isNotBlank() }).filterNotNull().joinToString("_"), 130)
    val n = if (count > 1) "_${index + 1}" else ""
    return "${stem}_$id$n.$ext"
  }

  /** Identifies media by content, so legacy files with a ".nomedia" (or any) extension are recognised. */
  fun sniff(h: ByteArray): String? {
    fun at(off: Int, s: String) = h.size >= off + s.length && s.indices.all { h[off + it] == s[it].code.toByte() }
    fun u(i: Int) = if (i < h.size) h[i].toInt() and 0xff else -1
    return when {
      at(4, "ftyp") -> when {
        at(8, "heic") || at(8, "heix") || at(8, "mif1") -> "image/heic"
        at(8, "avif") -> "image/avif"
        at(8, "M4A") -> null
        else -> "video/mp4"
      }
      u(0) == 0xff && u(1) == 0xd8 && u(2) == 0xff -> "image/jpeg"
      u(0) == 0x89 && at(1, "PNG") -> "image/png"
      at(0, "RIFF") && at(8, "WEBP") -> "image/webp"
      at(0, "GIF8") -> "image/gif"
      u(0) == 0x1a && u(1) == 0x45 && u(2) == 0xdf && u(3) == 0xa3 -> "video/webm"
      else -> null
    }
  }

  fun extFor(mime: String) = when (mime) {
    "video/mp4" -> "mp4"; "video/webm" -> "webm"; "image/jpeg" -> "jpg"; "image/png" -> "png"
    "image/webp" -> "webp"; "image/gif" -> "gif"; "image/heic" -> "heic"; "image/avif" -> "avif"
    else -> "bin"
  }

  data class Cookie(val url: String, val value: String, val domain: String)

  /** Netscape cookies.txt. Only TikTok and Instagram entries are accepted. */
  fun parseCookiesTxt(text: String, nowSec: Long): List<Cookie> = text.lineSequence().mapNotNull { line ->
    val l = line.trim().removePrefix("#HttpOnly_")
    if (l.isEmpty() || l.startsWith("#")) return@mapNotNull null
    val p = l.split('\t')
    if (p.size < 7) return@mapNotNull null
    val host = p[0].removePrefix(".").lowercase()
    if (listOf("tiktok.com", "instagram.com").none { host == it || host.endsWith(".$it") }) return@mapNotNull null
    val expires = p[4].toLongOrNull() ?: 0
    if (expires in 1 until nowSec) return@mapNotNull null
    val attrs = StringBuilder("${p[5]}=${p[6]}; Path=${p[2]}")
    if (p[0].startsWith(".")) attrs.append("; Domain=${p[0]}")
    if (p[3].equals("TRUE", true)) attrs.append("; Secure")
    if (expires > 0) attrs.append("; Max-Age=${expires - nowSec}")
    Cookie("https://$host", attrs.toString(), host)
  }.toList()
}
