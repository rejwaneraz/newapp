package expo.modules.grabnative

import org.junit.Assert.*
import org.junit.Test

class UtilTest {
  @Test fun keepsBanglaAndEmoji() {
    assertEquals("আমার সোনার বাংলা 🇧🇩", Util.safeName("আমার সোনার বাংলা 🇧🇩"))
    assertEquals("a b c", Util.safeName("a/b:c?"))
    assertEquals("media", Util.safeName("..."))
  }
  @Test fun truncatesOnCodePoints() {
    val n = Util.safeName("😀".repeat(100), 10)
    assertEquals("😀😀", n)
    assertTrue(Util.fileName("u".repeat(300), "বাংলা".repeat(100), "tiktok:123", 1, 3, "jpg").toByteArray().size < 255)
  }
  @Test fun uniqueNamesPerSlide() {
    assertNotEquals(Util.fileName("a", "d", "tiktok:1", 0, 2, "jpg"), Util.fileName("a", "d", "tiktok:1", 1, 2, "jpg"))
  }
  @Test fun sniffsByContent() {
    assertEquals("video/mp4", Util.sniff(byteArrayOf(0, 0, 0, 24) + "ftypisom".toByteArray()))
    assertEquals("image/jpeg", Util.sniff(byteArrayOf(-1, -40, -1, -32)))
    assertEquals("image/webp", Util.sniff("RIFF0000WEBP".toByteArray()))
    assertNull(Util.sniff("<html>".toByteArray()))
    assertNull(Util.sniff(ByteArray(0)))
  }
  @Test fun cookiesAreRestrictedToSupportedSites() {
    val txt = "# Netscape\n.tiktok.com\tTRUE\t/\tTRUE\t2000\tsessionid\tabc\n.evil.com\tTRUE\t/\tTRUE\t2000\tx\ty\n" +
      "#HttpOnly_.instagram.com\tTRUE\t/\tTRUE\t0\tsessionid\tz\n.tiktok.com\tTRUE\t/\tTRUE\t5\told\tv\nnottiktok.com\tFALSE\t/\tFALSE\t0\ta\tb"
    val c = Util.parseCookiesTxt(txt, 1000)
    assertEquals(listOf("tiktok.com", "instagram.com"), c.map { it.domain })
  }
  @Test fun legacyMetadata() {
    val recs = LegacyMeta.parse("""{"videos":{"7123456789012345678":{"desc":"হ্যালো","author":{"uniqueId":"bob","nickname":"Bob"},"tags":["fun"]}},
      "likes":["7123456789012345678"],"collections":[{"name":"Trips","items":["clip one.mp4"]}],
      "items":[{"filename":"clip one.mp4.nomedia","saved":true,"downloadedAt":1700000000}]}""")
    val m = LegacyMeta.matcher(recs)
    val a = m("bob_7123456789012345678.nomedia")!!
    assertEquals("bob", a.username); assertEquals("হ্যালো", a.desc); assertTrue(a.liked); assertTrue("fun" in a.tags)
    val b = m("clip one.nomedia")!!
    assertTrue(b.saved); assertTrue("Trips" in b.collections); assertEquals(1700000000000L, b.date)
    assertNull(m("unrelated.mp4"))
  }
}
