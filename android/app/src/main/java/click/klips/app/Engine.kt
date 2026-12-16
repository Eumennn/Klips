package click.klips.app

import android.content.Context
import android.util.Log
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CancellationException
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.locks.ReentrantReadWriteLock
import kotlin.concurrent.read
import kotlin.concurrent.write

/** yt-dlp (+ Python + FFmpeg) running on the phone, and the private folder the clips live in. */
object Engine {
    const val MAX_AGE_MS = 10 * 60 * 1000L        // clips delete themselves after 10 minutes
    private const val UPDATE_EVERY_MS = 24 * 60 * 60 * 1000L

    private const val YTDLP = "https://github.com/yt-dlp/yt-dlp/releases"

    /** Downloads read yt-dlp, an update replaces it: never while a download runs. */
    private val ytdlpInUse = ReentrantReadWriteLock()

    @Volatile private var ready = false
    @Volatile private var running: String? = null

    /** Stops the download in progress (Cancel). */
    fun cancel() {
        running?.let { runCatching { YoutubeDL.getInstance().destroyProcessById(it) } }
        running = null
    }

    @Synchronized
    fun ensureReady(context: Context) {
        if (ready) return
        val app = context.applicationContext
        YoutubeDL.getInstance().init(app)
        FFmpeg.getInstance().init(app)
        ready = true
    }

    /** Sites change often; yt-dlp keeps up. Fetch the newest yt-dlp at most once a day. */
    @Synchronized
    fun updateIfStale(context: Context, force: Boolean = false) {
        val prefs = context.getSharedPreferences("engine", Context.MODE_PRIVATE)
        val last = prefs.getLong("updatedAt", 0L)
        if (!force && System.currentTimeMillis() - last < UPDATE_EVERY_MS) return
        runCatching {
            ensureReady(context)
            val newest = newestYtdlp()
            if (newest != prefs.getString("ytdlp", null)) {
                installYtdlp(context, newest)
                prefs.edit().putString("ytdlp", newest).apply()
                Log.i("KLIPS", "yt-dlp is now $newest")
            }
            prefs.edit().putLong("updatedAt", System.currentTimeMillis()).apply()
        }.onFailure { Log.w("KLIPS", "could not update yt-dlp", it) }
    }

    /*
     * The library has an update of its own, but it asks api.github.com (60 questions an hour for everyone
     * behind one address, and phones share addresses) and deletes yt-dlp even while a download uses it.
     */

    private fun open(url: String, follow: Boolean = true) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 10_000
        readTimeout = 20_000
        instanceFollowRedirects = follow
    }

    /** "…/releases/latest" leads to "…/releases/tag/2026.12.12". */
    private fun newestYtdlp(): String {
        val page = open("$YTDLP/latest", follow = false)
        try {
            val tag = page.getHeaderField("Location").orEmpty().substringAfter("/releases/tag/", "")
            if (!tag.matches(Regex("[0-9.]+"))) throw IOException("no version, HTTP ${page.responseCode}")
            return tag
        } finally { page.disconnect() }
    }

    private fun installYtdlp(context: Context, tag: String) {
        val sums = open("$YTDLP/download/$tag/SHA2-256SUMS").inputStream.use { it.readBytes().decodeToString() }
        val expected = sums.lines().map { it.trim().split(Regex("\\s+")) }.first { it.size == 2 && it[1] == "yt-dlp" }[0]
        val folder = File(File(context.noBackupFilesDir, YoutubeDL.baseName), YoutubeDL.ytdlpDirName)
        val fresh = File(folder, "yt-dlp.new")
        try {
            open("$YTDLP/download/$tag/yt-dlp").inputStream.use { from -> fresh.outputStream().use { from.copyTo(it) } }
            val sum = MessageDigest.getInstance("SHA-256").digest(fresh.readBytes()).joinToString("") { "%02x".format(it) }
            if (!sum.equals(expected, ignoreCase = true)) throw IOException("yt-dlp $tag arrived damaged")
            ytdlpInUse.write {
                if (!fresh.renameTo(File(folder, YoutubeDL.ytdlpBin))) throw IOException("could not replace yt-dlp")
            }
        } finally { fresh.delete() }
    }

    /** cache/clips: not in the gallery, not backed up, and Android may clear it when space runs low. */
    fun clipsDir(context: Context): File = File(context.cacheDir, "clips").apply { mkdirs() }

    fun deleteOld(context: Context) {
        val now = System.currentTimeMillis()
        // each clip has its own folder; the one being downloaded right now stays
        clipsDir(context).listFiles()?.forEach {
            if (now - it.lastModified() > MAX_AGE_MS && running != "klips-${it.name}") it.deleteRecursively()
        }
    }

    fun hasClips(context: Context) = !clipsDir(context).listFiles().isNullOrEmpty()

    fun deleteAll(context: Context) {
        clipsDir(context).listFiles()?.forEach { it.deleteRecursively() }
    }

    /**
     * Downloads the video behind [url] into a fresh folder and returns the file.
     * Prefers H.264 + AAC in MP4: the one format every chat app plays.
     * [stopped]: Cancel may come before there is a download for [cancel] to stop.
     */
    fun download(context: Context, url: String, referer: String? = null, stopped: () -> Boolean, onProgress: (Int) -> Unit): File {
        ensureReady(context)
        if (stopped()) throw CancellationException("cancelled")
        val dir = File(clipsDir(context), System.currentTimeMillis().toString()).apply { mkdirs() }
        val request = YoutubeDLRequest(url).apply {
            addOption("--no-playlist")
            if (referer != null) addOption("--referer", referer)
            addOption("-f", "bv*[vcodec^=avc][height<=1080]+ba[acodec^=mp4a]/b[vcodec^=avc][ext=mp4]/bv*[height<=1080]+ba/b")
            addOption("--merge-output-format", "mp4")
            addOption("--max-filesize", "300M")
            addOption("-o", File(dir, "%(id).60s.%(ext)s").absolutePath)
        }
        val id = "klips-${dir.name}"
        running = id
        CleanupJob.schedule(context)   // also covers a download that is cut off
        try {
            ytdlpInUse.read {
                YoutubeDL.getInstance().execute(request, id) { progress, _, _ ->
                    if (stopped()) runCatching { YoutubeDL.getInstance().destroyProcessById(id) }
                    else if (progress >= 0) onProgress(progress.toInt().coerceIn(0, 100))
                }
            }
        } finally {
            if (running == id) running = null
            if (stopped()) dir.deleteRecursively()
        }
        CleanupJob.schedule(context)   // 10 minutes from now
        return dir.listFiles()
            ?.filter { it.isFile && it.length() > 0 && !it.name.endsWith(".part") && !it.name.endsWith(".ytdl") }
            ?.maxByOrNull { it.length() }
            ?: throw IllegalStateException("no file")
    }
}
