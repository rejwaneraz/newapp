package expo.modules.grabnative

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.util.Log

class Db private constructor(ctx: Context) : SQLiteOpenHelper(ctx, "grab.db", null, VERSION) {
  companion object {
    const val VERSION = 1
    @Volatile private var instance: Db? = null
    fun get(ctx: Context) = instance ?: synchronized(this) { instance ?: Db(ctx.applicationContext).also { instance = it } }
  }

  override fun onConfigure(db: SQLiteDatabase) {
    db.setForeignKeyConstraintsEnabled(true)
    db.enableWriteAheadLogging()
  }

  override fun onCreate(db: SQLiteDatabase) {
    listOf(
      """CREATE TABLE creators(id INTEGER PRIMARY KEY, platform TEXT NOT NULL, username TEXT NOT NULL, name TEXT DEFAULT '',
         avatar TEXT DEFAULT '', followed INTEGER NOT NULL DEFAULT 0, UNIQUE(platform, username))""",
      """CREATE TABLE media(id INTEGER PRIMARY KEY, uri TEXT NOT NULL UNIQUE, item_key TEXT, idx INTEGER NOT NULL DEFAULT 0,
         platform TEXT NOT NULL DEFAULT 'local', creator_id INTEGER REFERENCES creators(id) ON DELETE SET NULL,
         kind TEXT NOT NULL, filename TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL,
         duration_ms INTEGER DEFAULT 0, width INTEGER DEFAULT 0, height INTEGER DEFAULT 0, description TEXT DEFAULT '',
         source_url TEXT DEFAULT '', popularity INTEGER DEFAULT 0, created_at INTEGER DEFAULT 0, downloaded_at INTEGER NOT NULL,
         liked INTEGER NOT NULL DEFAULT 0, saved INTEGER NOT NULL DEFAULT 0, position_ms INTEGER NOT NULL DEFAULT 0,
         origin TEXT NOT NULL DEFAULT 'download')""",
      "CREATE INDEX media_key ON media(item_key, idx)",
      "CREATE INDEX media_date ON media(downloaded_at)",
      "CREATE INDEX media_creator ON media(creator_id)",
      "CREATE INDEX media_name_size ON media(filename, size)",
      "CREATE TABLE tags(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE)",
      """CREATE TABLE media_tags(media_id INTEGER REFERENCES media(id) ON DELETE CASCADE,
         tag_id INTEGER REFERENCES tags(id) ON DELETE CASCADE, PRIMARY KEY(media_id, tag_id))""",
      "CREATE TABLE collections(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE)",
      """CREATE TABLE collection_media(collection_id INTEGER REFERENCES collections(id) ON DELETE CASCADE,
         media_id INTEGER REFERENCES media(id) ON DELETE CASCADE, PRIMARY KEY(collection_id, media_id))""",
      """CREATE TABLE downloads(id INTEGER PRIMARY KEY, item_key TEXT NOT NULL, idx INTEGER NOT NULL, url TEXT NOT NULL,
         filename TEXT NOT NULL, kind TEXT NOT NULL, user_agent TEXT DEFAULT '', meta TEXT NOT NULL,
         status TEXT NOT NULL, bytes INTEGER DEFAULT 0, total INTEGER DEFAULT 0, speed INTEGER DEFAULT 0,
         attempts INTEGER DEFAULT 0, error TEXT DEFAULT '', duration_ms INTEGER DEFAULT 0, created_at INTEGER NOT NULL,
         UNIQUE(item_key, idx))""",
      "CREATE INDEX downloads_status ON downloads(status)",
      """CREATE TABLE migrations(id INTEGER PRIMARY KEY, tree_uri TEXT NOT NULL, started_at INTEGER NOT NULL, finished_at INTEGER,
         found INTEGER DEFAULT 0, imported INTEGER DEFAULT 0, skipped INTEGER DEFAULT 0, unreadable INTEGER DEFAULT 0,
         meta_records INTEGER DEFAULT 0, meta_matched INTEGER DEFAULT 0, status TEXT NOT NULL)""",
      "CREATE TABLE logs(id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, level TEXT NOT NULL, message TEXT NOT NULL)"
    ).forEach { db.execSQL(it) }
  }

  // Version 1 is the first schema. Future versions must add ALTER TABLE steps here; never drop user tables.
  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {}

  fun rows(sql: String, args: List<Any?> = emptyList()): List<MutableMap<String, Any?>> =
    readableDatabase.rawQuery(sql, args.map { it?.toString() ?: "" }.toTypedArray()).use { c ->
      val out = ArrayList<MutableMap<String, Any?>>()
      while (c.moveToNext()) {
        val m = LinkedHashMap<String, Any?>()
        for (i in 0 until c.columnCount) m[c.getColumnName(i)] = when (c.getType(i)) {
          Cursor.FIELD_TYPE_INTEGER -> c.getLong(i).toDouble()
          Cursor.FIELD_TYPE_FLOAT -> c.getDouble(i)
          Cursor.FIELD_TYPE_NULL -> null
          else -> c.getString(i)
        }
        out.add(m)
      }
      out
    }

  fun long(sql: String, vararg args: Any?): Long =
    readableDatabase.rawQuery(sql, args.map { it.toString() }.toTypedArray()).use { if (it.moveToFirst()) it.getLong(0) else 0 }

  fun exec(sql: String, vararg args: Any?) = writableDatabase.execSQL(sql, args)

  fun <T> tx(block: () -> T): T {
    val db = writableDatabase
    db.beginTransaction()
    try { val r = block(); db.setTransactionSuccessful(); return r } finally { db.endTransaction() }
  }

  fun insert(table: String, v: ContentValues) = writableDatabase.insertWithOnConflict(table, null, v, SQLiteDatabase.CONFLICT_IGNORE)

  fun creatorId(platform: String, username: String, name: String = "", avatar: String = ""): Long? {
    if (username.isBlank()) return null
    exec("INSERT OR IGNORE INTO creators(platform, username) VALUES(?,?)", platform, username)
    if (name.isNotBlank()) exec("UPDATE creators SET name=? WHERE platform=? AND username=?", name, platform, username)
    if (avatar.isNotBlank()) exec("UPDATE creators SET avatar=? WHERE platform=? AND username=?", avatar, platform, username)
    return long("SELECT id FROM creators WHERE platform=? AND username=?", platform, username)
  }

  fun tag(mediaId: Long, name: String) {
    val n = name.trim().removePrefix("#")
    if (n.isEmpty()) return
    exec("INSERT OR IGNORE INTO tags(name) VALUES(?)", n)
    exec("INSERT OR IGNORE INTO media_tags SELECT ?, id FROM tags WHERE name=?", mediaId, n)
  }

  fun collect(mediaId: Long, name: String) {
    val n = name.trim()
    if (n.isEmpty()) return
    exec("INSERT OR IGNORE INTO collections(name) VALUES(?)", n)
    exec("INSERT OR IGNORE INTO collection_media SELECT id, ? FROM collections WHERE name=?", mediaId, n)
  }

  fun log(level: String, message: String) {
    // URLs carry signed tokens in their query strings; never persist them.
    val safe = message.replace(Regex("(https?://[^\\s?]+)\\?\\S*"), "$1?…").take(1500)
    Log.println(if (level == "error") Log.ERROR else Log.INFO, "TikTokGrab", safe)
    runCatching {
      exec("INSERT INTO logs(ts, level, message) VALUES(?,?,?)", System.currentTimeMillis(), level, safe)
      exec("DELETE FROM logs WHERE id < (SELECT MAX(id) FROM logs) - 500")
    }
  }
}
