package click.klips.app

import android.content.Context
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import kotlinx.coroutines.CancellationException
import java.io.File

/** yt-dlp (+ Python + FFmpeg) running on the phone, and the private folder the clips live in. */
object Engine {
    const val MAX_AGE_MS = 10 * 60 * 1000L        // clips delete themselves after 10 minutes
    private const val UPDATE_EVERY_MS = 24 * 60 * 60 * 1000L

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
    fun updateIfStale(context: Context, force: Boolean = false) {
        val prefs = context.getSharedPreferences("engine", Context.MODE_PRIVATE)
        val last = prefs.getLong("updatedAt", 0L)
        if (!force && System.currentTimeMillis() - last < UPDATE_EVERY_MS) return
        runCatching {
            YoutubeDL.getInstance().updateYoutubeDL(context.applicationContext, YoutubeDL.UpdateChannel.STABLE)
            prefs.edit().putLong("updatedAt", System.currentTimeMillis()).apply()
        }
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
            YoutubeDL.getInstance().execute(request, id) { progress, _, _ ->
                if (stopped()) runCatching { YoutubeDL.getInstance().destroyProcessById(id) }
                else if (progress >= 0) onProgress(progress.toInt().coerceIn(0, 100))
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
