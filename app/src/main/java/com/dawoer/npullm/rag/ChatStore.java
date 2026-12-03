package com.dawoer.npullm.rag;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/**
 * Local chat persistence. Message content remains compatible with the RAG index;
 * character profiles and conversations are metadata, not inference-engine profiles.
 */
public final class ChatStore extends SQLiteOpenHelper {

    private static final String DB = "chat.db";
    private static final int VERSION = 2;
    public static final String MAIN_CID = "main";
    public static final String DEFAULT_PROFILE_ID = "default";

    private static volatile ChatStore inst;

    public static synchronized ChatStore get(Context c) {
        if (inst == null) inst = new ChatStore(c.getApplicationContext());
        return inst;
    }

    private ChatStore(Context c) {
        super(c, DB, null, VERSION);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        createMessageTable(db);
        createMetadataTables(db);
        ensureDefaultRows(db);
    }

    private static void createMessageTable(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS msg("
                + "id INTEGER PRIMARY KEY AUTOINCREMENT,"
                + "cid TEXT NOT NULL,"
                + "role TEXT NOT NULL,"
                + "content TEXT NOT NULL,"
                + "ts INTEGER NOT NULL)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_msg_cid ON msg(cid,id)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_msg_ts ON msg(ts)");
    }

    private static void createMetadataTables(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE IF NOT EXISTS character_profile("
                + "id TEXT PRIMARY KEY,"
                + "name TEXT NOT NULL,"
                + "system_prompt TEXT NOT NULL DEFAULT '',"
                + "avatar_uri TEXT,"
                + "created_at INTEGER NOT NULL,"
                + "updated_at INTEGER NOT NULL)");
        db.execSQL("CREATE TABLE IF NOT EXISTS conversation("
                + "id TEXT PRIMARY KEY,"
                + "profile_id TEXT NOT NULL,"
                + "title TEXT NOT NULL,"
                + "created_at INTEGER NOT NULL,"
                + "updated_at INTEGER NOT NULL,"
                + "last_message_at INTEGER NOT NULL DEFAULT 0)");
        db.execSQL("CREATE INDEX IF NOT EXISTS idx_conversation_updated "
                + "ON conversation(updated_at DESC)");
    }

    private static void ensureDefaultRows(SQLiteDatabase db) {
        long now = System.currentTimeMillis();
        ContentValues p = new ContentValues();
        p.put("id", DEFAULT_PROFILE_ID);
        p.put("name", "Default");
        p.put("system_prompt", "");
        p.put("created_at", now);
        p.put("updated_at", now);
        db.insertWithOnConflict("character_profile", null, p, SQLiteDatabase.CONFLICT_IGNORE);

        ContentValues c = new ContentValues();
        c.put("id", MAIN_CID);
        c.put("profile_id", DEFAULT_PROFILE_ID);
        c.put("title", "Chat");
        c.put("created_at", now);
        c.put("updated_at", now);
        c.put("last_message_at", 0L);
        db.insertWithOnConflict("conversation", null, c, SQLiteDatabase.CONFLICT_IGNORE);
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {
        // Version 1 already contains the message table. Never drop it: users'
        // chat history is also the source for local RAG memory.
        createMessageTable(db);
        createMetadataTables(db);
        ensureDefaultRows(db);
        if (oldV < 2) {
            Cursor cur = db.rawQuery("SELECT DISTINCT cid FROM msg", null);
            try {
                while (cur.moveToNext()) ensureConversation(db, cur.getString(0));
            } finally {
                cur.close();
            }
        }
    }

    private static String normalCid(String cid) {
        return cid == null || cid.trim().length() == 0 ? MAIN_CID : cid.trim();
    }

    private static String normalText(String value, String fallback) {
        return value == null || value.trim().length() == 0 ? fallback : value.trim();
    }

    private static void ensureConversation(SQLiteDatabase db, String rawCid) {
        String cid = normalCid(rawCid);
        ContentValues c = new ContentValues();
        c.put("id", cid);
        c.put("profile_id", DEFAULT_PROFILE_ID);
        c.put("title", MAIN_CID.equals(cid) ? "Chat" : "Imported chat");
        long now = System.currentTimeMillis();
        c.put("created_at", now);
        c.put("updated_at", now);
        c.put("last_message_at", 0L);
        db.insertWithOnConflict("conversation", null, c, SQLiteDatabase.CONFLICT_IGNORE);
    }

    /** Append a user/assistant message. Returns its stable row id, or -1 on failure. */
    public synchronized long append(String cid, String role, String content, long ts) {
        if (content == null || content.trim().length() == 0) return -1;
        String c = normalCid(cid);
        String r = normalText(role, "user");
        SQLiteDatabase db = getWritableDatabase();
        ensureConversation(db, c);

        Cursor cur = db.rawQuery(
                "SELECT id FROM msg WHERE cid=? AND role=? AND content=? AND ts=? LIMIT 1",
                new String[]{c, r, content, String.valueOf(ts)});
        try {
            if (cur.moveToFirst()) return cur.getLong(0);
        } finally {
            cur.close();
        }

        ContentValues cv = new ContentValues();
        cv.put("cid", c);
        cv.put("role", r);
        cv.put("content", content);
        cv.put("ts", ts);
        long id = db.insert("msg", null, cv);
        if (id > 0) {
            db.execSQL("UPDATE conversation SET updated_at=MAX(updated_at,?),"
                    + "last_message_at=MAX(last_message_at,?) WHERE id=?",
                    new Object[]{ts, ts, c});
            Cursor first = db.rawQuery("SELECT title FROM conversation WHERE id=?",
                    new String[]{c});
            try {
                if (first.moveToFirst()
                        && ("Chat".equals(first.getString(0)) || "New chat".equals(first.getString(0)))
                        && "user".equals(r)) {
                    String title = content.trim().replace('\n', ' ');
                    if (title.length() > 42) title = title.substring(0, 39) + "...";
                    ContentValues titleCv = new ContentValues();
                    titleCv.put("title", title);
                    db.update("conversation", titleCv, "id=?", new String[]{c});
                }
            } finally {
                first.close();
            }
        }
        return id;
    }

    /** All messages, used by the global RAG index. */
    public synchronized List<MemoryWindows.Turn> all() {
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery("SELECT id,cid,role,content,ts FROM msg ORDER BY id", null);
        List<MemoryWindows.Turn> out = new ArrayList<MemoryWindows.Turn>();
        try {
            while (cur.moveToNext()) {
                out.add(new MemoryWindows.Turn(cur.getLong(0), cur.getString(1),
                        cur.getString(2), cur.getString(3), cur.getLong(4)));
            }
        } finally {
            cur.close();
        }
        return out;
    }

    /** Most recent messages for one conversation, returned in chronological order. */
    public synchronized List<MemoryWindows.Turn> recent(String cid, int limit) {
        if (limit <= 0 || limit > 500) limit = 200;
        String c = normalCid(cid);
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery(
                "SELECT id,cid,role,content,ts FROM (SELECT id,cid,role,content,ts FROM msg"
                        + " WHERE cid=? ORDER BY id DESC LIMIT ?) ORDER BY id",
                new String[]{c, String.valueOf(limit)});
        List<MemoryWindows.Turn> out = new ArrayList<MemoryWindows.Turn>();
        try {
            while (cur.moveToNext()) {
                out.add(new MemoryWindows.Turn(cur.getLong(0), cur.getString(1),
                        cur.getString(2), cur.getString(3), cur.getLong(4)));
            }
        } finally {
            cur.close();
        }
        return out;
    }

    /** Page history JSON includes stable ids so message actions never rely on DOM order. */
    public synchronized String historyJson(String cid, int limit) {
        JSONArray arr = new JSONArray();
        List<MemoryWindows.Turn> rows = recent(cid, limit);
        for (int i = 0; i < rows.size(); i++) {
            try {
                MemoryWindows.Turn row = rows.get(i);
                JSONObject o = new JSONObject();
                o.put("id", row.id);
                o.put("role", row.role);
                o.put("content", row.content);
                o.put("ts", row.ts);
                arr.put(o);
            } catch (Throwable ignore) {}
        }
        return arr.toString();
    }

    public synchronized String conversationsJson() {
        JSONArray arr = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery(
                "SELECT c.id,c.profile_id,c.title,c.created_at,c.updated_at,c.last_message_at,"
                        + "(SELECT COUNT(*) FROM msg m WHERE m.cid=c.id) "
                        + "FROM conversation c ORDER BY c.updated_at DESC,c.created_at DESC",
                null);
        try {
            while (cur.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", cur.getString(0));
                o.put("profile_id", cur.getString(1));
                o.put("title", cur.getString(2));
                o.put("created_at", cur.getLong(3));
                o.put("updated_at", cur.getLong(4));
                o.put("last_message_at", cur.getLong(5));
                o.put("message_count", cur.getInt(6));
                arr.put(o);
            }
        } catch (Throwable ignore) {
        } finally {
            cur.close();
        }
        return arr.toString();
    }

    public synchronized String profilesJson() {
        JSONArray arr = new JSONArray();
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery(
                "SELECT id,name,system_prompt,avatar_uri,created_at,updated_at "
                        + "FROM character_profile ORDER BY name COLLATE NOCASE,id",
                null);
        try {
            while (cur.moveToNext()) {
                JSONObject o = new JSONObject();
                o.put("id", cur.getString(0));
                o.put("name", cur.getString(1));
                o.put("system_prompt", cur.getString(2));
                if (cur.getString(3) != null) o.put("avatar_uri", cur.getString(3));
                else o.put("avatar_uri", JSONObject.NULL);
                o.put("created_at", cur.getLong(4));
                o.put("updated_at", cur.getLong(5));
                arr.put(o);
            }
        } catch (Throwable ignore) {
        } finally {
            cur.close();
        }
        return arr.toString();
    }

    public synchronized String conversationProfileJson(String cid) {
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery(
                "SELECT p.id,p.name,p.system_prompt,p.avatar_uri "
                        + "FROM conversation c JOIN character_profile p ON p.id=c.profile_id "
                        + "WHERE c.id=? LIMIT 1",
                new String[]{normalCid(cid)});
        try {
            if (cur.moveToFirst()) {
                JSONObject o = new JSONObject();
                o.put("id", cur.getString(0));
                o.put("name", cur.getString(1));
                o.put("system_prompt", cur.getString(2));
                if (cur.getString(3) != null) o.put("avatar_uri", cur.getString(3));
                else o.put("avatar_uri", JSONObject.NULL);
                return o.toString();
            }
        } catch (Throwable ignore) {
        } finally {
            cur.close();
        }
        return "{}";
    }

    public synchronized String createConversation(String profileId, String title) {
        SQLiteDatabase db = getWritableDatabase();
        ensureDefaultRows(db);
        String pid = normalText(profileId, DEFAULT_PROFILE_ID);
        Cursor p = db.rawQuery("SELECT id FROM character_profile WHERE id=?",
                new String[]{pid});
        try {
            if (!p.moveToFirst()) pid = DEFAULT_PROFILE_ID;
        } finally {
            p.close();
        }
        String id = "chat_" + UUID.randomUUID().toString().replace("-", "");
        long now = System.currentTimeMillis();
        ContentValues cv = new ContentValues();
        cv.put("id", id);
        cv.put("profile_id", pid);
        cv.put("title", normalText(title, "New chat"));
        cv.put("created_at", now);
        cv.put("updated_at", now);
        cv.put("last_message_at", 0L);
        return db.insert("conversation", null, cv) > 0 ? id : "";
    }

    public synchronized boolean renameConversation(String cid, String title) {
        String c = normalCid(cid);
        ContentValues cv = new ContentValues();
        cv.put("title", normalText(title, "Chat"));
        cv.put("updated_at", System.currentTimeMillis());
        return getWritableDatabase().update("conversation", cv, "id=?",
                new String[]{c}) > 0;
    }

    public synchronized boolean setConversationProfile(String cid, String profileId) {
        String pid = normalText(profileId, DEFAULT_PROFILE_ID);
        SQLiteDatabase db = getWritableDatabase();
        Cursor p = db.rawQuery("SELECT id FROM character_profile WHERE id=?",
                new String[]{pid});
        try {
            if (!p.moveToFirst()) return false;
        } finally {
            p.close();
        }
        ContentValues cv = new ContentValues();
        cv.put("profile_id", pid);
        cv.put("updated_at", System.currentTimeMillis());
        return db.update("conversation", cv, "id=?",
                new String[]{normalCid(cid)}) > 0;
    }

    /** Main conversation is retained for backward compatibility; others can be removed. */
    public synchronized boolean deleteConversation(String cid) {
        String c = normalCid(cid);
        if (MAIN_CID.equals(c)) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            db.delete("msg", "cid=?", new String[]{c});
            int n = db.delete("conversation", "id=?", new String[]{c});
            db.setTransactionSuccessful();
            return n > 0;
        } finally {
            db.endTransaction();
        }
    }

    public synchronized boolean updateMessage(String cid, long id, String content) {
        if (content == null || content.trim().length() == 0 || id <= 0) return false;
        ContentValues cv = new ContentValues();
        cv.put("content", content);
        return getWritableDatabase().update("msg", cv, "cid=? AND id=?",
                new String[]{normalCid(cid), String.valueOf(id)}) > 0;
    }

    /** Delete this message and all later turns so edited/deleted prompts cannot leave stale replies. */
    public synchronized int deleteFromMessage(String cid, long id) {
        if (id <= 0) return 0;
        String c = normalCid(cid);
        SQLiteDatabase db = getWritableDatabase();
        int deleted = db.delete("msg", "cid=? AND id>=?",
                new String[]{c, String.valueOf(id)});
        Cursor last = db.rawQuery("SELECT COALESCE(MAX(ts),0) FROM msg WHERE cid=?",
                new String[]{c});
        long lastTs = 0;
        try { if (last.moveToFirst()) lastTs = last.getLong(0); }
        finally { last.close(); }
        ContentValues cv = new ContentValues();
        cv.put("last_message_at", lastTs);
        cv.put("updated_at", System.currentTimeMillis());
        db.update("conversation", cv, "id=?", new String[]{c});
        return deleted;
    }

    public synchronized String createProfile(String name, String systemPrompt, String avatarUri) {
        SQLiteDatabase db = getWritableDatabase();
        ensureDefaultRows(db);
        String id = "profile_" + UUID.randomUUID().toString().replace("-", "");
        long now = System.currentTimeMillis();
        ContentValues cv = new ContentValues();
        cv.put("id", id);
        cv.put("name", normalText(name, "New profile"));
        cv.put("system_prompt", systemPrompt == null ? "" : systemPrompt);
        if (avatarUri != null && avatarUri.trim().length() > 0) cv.put("avatar_uri", avatarUri.trim());
        cv.put("created_at", now);
        cv.put("updated_at", now);
        return db.insert("character_profile", null, cv) > 0 ? id : "";
    }

    public synchronized boolean updateProfile(String id, String name,
            String systemPrompt, String avatarUri) {
        if (id == null || id.trim().length() == 0) return false;
        ContentValues cv = new ContentValues();
        cv.put("name", normalText(name, "Profile"));
        cv.put("system_prompt", systemPrompt == null ? "" : systemPrompt);
        if (avatarUri == null || avatarUri.trim().length() == 0) cv.putNull("avatar_uri");
        else cv.put("avatar_uri", avatarUri.trim());
        cv.put("updated_at", System.currentTimeMillis());
        return getWritableDatabase().update("character_profile", cv, "id=?",
                new String[]{id}) > 0;
    }

    public synchronized boolean deleteProfile(String id) {
        if (id == null || id.trim().length() == 0 || DEFAULT_PROFILE_ID.equals(id)) return false;
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            ContentValues cv = new ContentValues();
            cv.put("profile_id", DEFAULT_PROFILE_ID);
            cv.put("updated_at", System.currentTimeMillis());
            db.update("conversation", cv, "profile_id=?", new String[]{id});
            int n = db.delete("character_profile", "id=?", new String[]{id});
            db.setTransactionSuccessful();
            return n > 0;
        } finally {
            db.endTransaction();
        }
    }

    /** Read only message bodies containing a marker, for attachment cleanup. */
    public synchronized List<String> contentsContaining(String cid, long fromId, String marker) {
        List<String> out = new ArrayList<String>();
        if (marker == null || marker.length() == 0) return out;
        Cursor cur;
        if (cid == null || cid.length() == 0) {
            cur = getReadableDatabase().rawQuery(
                    "SELECT content FROM msg WHERE id>=? AND instr(content,?)>0 ORDER BY id",
                    new String[]{String.valueOf(Math.max(0L, fromId)), marker});
        } else {
            cur = getReadableDatabase().rawQuery(
                    "SELECT content FROM msg WHERE cid=? AND id>=? AND instr(content,?)>0 ORDER BY id",
                    new String[]{normalCid(cid), String.valueOf(Math.max(0L, fromId)), marker});
        }
        try {
            while (cur.moveToNext()) out.add(cur.getString(0));
        } finally {
            cur.close();
        }
        return out;
    }

    /** Check whether another stored message still references an attachment. */
    public synchronized boolean containsMediaRef(String ref) {
        if (ref == null || ref.length() == 0) return false;
        Cursor cur = getReadableDatabase().rawQuery(
                "SELECT 1 FROM msg WHERE instr(content,?)>0 LIMIT 1",
                new String[]{ref});
        try { return cur.moveToFirst(); }
        finally { cur.close(); }
    }

    public synchronized long count() {
        SQLiteDatabase db = getReadableDatabase();
        Cursor cur = db.rawQuery("SELECT COUNT(*) FROM msg", null);
        try {
            return cur.moveToFirst() ? cur.getLong(0) : 0;
        } finally {
            cur.close();
        }
    }

    /** Clear all messages, preserving profile and conversation metadata. */
    public synchronized int clearAll() {
        SQLiteDatabase db = getWritableDatabase();
        int n = (int) count();
        db.delete("msg", null, null);
        db.execSQL("UPDATE conversation SET last_message_at=0,updated_at=?",
                new Object[]{System.currentTimeMillis()});
        return n;
    }

    public synchronized int clearConversation(String cid) {
        String c = normalCid(cid);
        SQLiteDatabase db = getWritableDatabase();
        int n = db.delete("msg", "cid=?", new String[]{c});
        ContentValues cv = new ContentValues();
        cv.put("last_message_at", 0L);
        cv.put("updated_at", System.currentTimeMillis());
        db.update("conversation", cv, "id=?", new String[]{c});
        return n;
    }
}
