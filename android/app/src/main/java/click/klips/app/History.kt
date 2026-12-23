package click.klips.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.util.AtomicFile
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * The start screen's recent clips: the link and a small picture, only on this phone. The clips
 * themselves still delete themselves after 10 minutes; tapping an older one gets it again.
 */
object History {
    private const val MAX = 30

    /** [id]: the name of the clip's folder in cache/clips. */
    class Entry(val id: String, val url: String, val files: List<String>, val at: Long)

    private fun folder(context: Context) = File(context.filesDir, "recent").apply { mkdirs() }
    private fun list(context: Context) = AtomicFile(File(folder(context), "list.json"))
    fun picture(context: Context, entry: Entry) = File(folder(context), "${entry.id}.jpg")

    /** The clip's files, or null when they are deleted already. */
    fun clip(context: Context, entry: Entry): List<File>? =
        entry.files.map { File(File(Engine.clipsDir(context), entry.id), it) }.takeIf { all -> all.isNotEmpty() && all.all { it.exists() } }

    fun isVideo(file: File) = file.extension.lowercase() !in setOf("jpg", "jpeg", "png", "gif")

    @Synchronized
    fun all(context: Context): List<Entry> = runCatching {
        val json = JSONArray(list(context).readFully().decodeToString())
        (0 until json.length()).map { json.getJSONObject(it) }.map { o ->
            val files = o.getJSONArray("files")
            Entry(o.getString("id"), o.getString("url"), (0 until files.length()).map { files.getString(it) }, o.getLong("at"))
        }
    }.getOrDefault(emptyList())

    private fun write(context: Context, entries: List<Entry>) {
        val json = JSONArray()
        entries.forEach { json.put(JSONObject().put("id", it.id).put("url", it.url).put("files", JSONArray(it.files)).put("at", it.at)) }
        val file = list(context)
        val out = file.startWrite()
        try { out.write(json.toString().toByteArray()); file.finishWrite(out) } catch (e: Exception) { file.failWrite(out); throw e }
    }

    /** The same post shared twice has different "?…" endings; on YouTube and Facebook they name the video. */
    private fun key(url: String) = if (Regex("youtube\\.|youtu\\.be|facebook\\.").containsMatchIn(url)) url else url.substringBefore('?').trimEnd('/')

    @Synchronized
    fun add(context: Context, url: String, clip: List<File>) {
        runCatching {
            val folder = clip.first().parentFile!!
            val entry = Entry(folder.name, url, clip.map { it.name }, System.currentTimeMillis())
            shrink(clip.first(), 360)?.let { small -> picture(context, entry).outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 82, it) } }
            val (same, others) = all(context).partition { key(it.url) == key(url) || it.id == entry.id }
            val keep = listOf(entry) + others
            (same.filter { it.id != entry.id } + keep.drop(MAX)).forEach { forget(context, it) }
            write(context, keep.take(MAX))
        }.onFailure { Log.w("KLIPS", "could not remember the clip", it) }
    }

    private fun forget(context: Context, entry: Entry) {
        picture(context, entry).delete()
        File(Engine.clipsDir(context), entry.id).deleteRecursively()
    }

    @Synchronized
    fun remove(context: Context, id: String) {
        val (gone, keep) = all(context).partition { it.id == id }
        gone.forEach { forget(context, it) }
        runCatching { write(context, keep) }
    }

    @Synchronized
    fun clear(context: Context) {
        all(context).forEach { forget(context, it) }
        folder(context).deleteRecursively()
    }

    /** A photo, or a video's first picture, about [side] pixels wide. */
    fun shrink(file: File, side: Int): Bitmap? = runCatching {
        if (isVideo(file)) {
            val video = MediaMetadataRetriever()
            try {
                video.setDataSource(file.absolutePath)
                val frame = video.getFrameAtTime(0) ?: return@runCatching null
                val scale = side / minOf(frame.width, frame.height).toFloat()
                if (scale >= 1) frame else Bitmap.createScaledBitmap(frame, (frame.width * scale).toInt().coerceAtLeast(1), (frame.height * scale).toInt().coerceAtLeast(1), true)
            } finally { video.release() }
        } else {
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, size)
            var by = 1
            while (minOf(size.outWidth, size.outHeight) / (by * 2) >= side) by *= 2
            BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = by })
        }
    }.getOrNull()
}
