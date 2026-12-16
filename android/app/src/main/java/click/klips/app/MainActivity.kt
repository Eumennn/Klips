package click.klips.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var site: TextView
    private lateinit var idle: View
    private lateinit var loading: View
    private lateinit var title: TextView
    private lateinit var card: FrameLayout
    private lateinit var over: View
    private lateinit var error: View
    private lateinit var fill: FillView
    private lateinit var pct: TextView
    private lateinit var loadingStatus: TextView
    private lateinit var meta: TextView
    private lateinit var errorMsg: TextView
    private lateinit var errorTitle: TextView
    private lateinit var stage: FrameLayout
    private lateinit var sound: ImageView
    private lateinit var paste: View
    private lateinit var cancel: View
    private lateinit var preview: TextureView
    private lateinit var actions: View
    private lateinit var retry: View
    private lateinit var update: View

    private var clip: File? = null
    private var lastUrl: String? = null
    private var job: Job? = null
    private var player: MediaPlayer? = null
    private var realProgress = false
    private var creep: Job? = null
    private var clock: Job? = null
    private var loud = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        site = findViewById(R.id.site)
        idle = findViewById(R.id.idle)
        loading = findViewById(R.id.loading)
        title = findViewById(R.id.title)
        card = findViewById(R.id.card)
        over = findViewById(R.id.over)
        error = findViewById(R.id.error)
        fill = findViewById(R.id.fill)
        pct = findViewById(R.id.pct)
        loadingStatus = findViewById(R.id.loading_status)
        meta = findViewById(R.id.meta)
        errorMsg = findViewById(R.id.error_msg)
        errorTitle = findViewById(R.id.error_title)
        stage = findViewById(R.id.stage)
        sound = findViewById(R.id.sound)
        paste = findViewById(R.id.paste)
        cancel = findViewById(R.id.cancel)
        preview = findViewById(R.id.preview)
        actions = findViewById(R.id.actions)
        retry = findViewById(R.id.retry)
        update = findViewById(R.id.update)

        // rounded corners for the video too (a TextureView follows the card's outline)
        card.outlineProvider = ViewOutlineProvider.BACKGROUND
        card.clipToOutline = true

        findViewById<View>(R.id.send).setOnClickListener { send() }
        findViewById<View>(R.id.copy).setOnClickListener { copy() }
        findViewById<View>(R.id.save).setOnClickListener { save() }
        findViewById<View>(R.id.delete).setOnClickListener { delete() }
        cancel.setOnClickListener { cancel() }
        paste.setOnClickListener { paste() }
        sound.setOnClickListener { listen(!loud) }
        update.setOnClickListener { update() }
        retry.setOnClickListener { lastUrl?.let { start(it, forceUpdate = true) } }

        lifecycleScope.launch {
            withContext(Dispatchers.IO) { Update.check(this@MainActivity) }
            offerUpdate()
        }
        Engine.deleteOld(this)
        val url = savedInstanceState?.getString("url")
        when {
            url != null -> comeBack(url, savedInstanceState.getString("clip"))
            // reopened from the recent apps after Delete or Cancel: that link is done with
            intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 -> show(State.IDLE)
            else -> handle(intent)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("url", lastUrl)
        outState.putString("clip", clip?.path)
    }

    /** The phone closed KLIPS in the background (it needed the memory): the same video is still there. */
    private fun comeBack(url: String, path: String?) {
        if (path == null) return start(url)
        lastUrl = url
        site.text = getString(R.string.from_site, siteName(url))
        val file = File(path)
        if (file.exists()) ready(file) else show(State.ERROR, getString(R.string.expired))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    override fun onPause() {
        super.onPause()
        runCatching { player?.pause() }   // throws while the player is still preparing
    }

    override fun onResume() {
        super.onResume()
        if (clip != null && current() == null) return   // deleted while KLIPS was in the background
        runCatching { player?.start() }
    }

    override fun onDestroy() {
        stopPreview()
        super.onDestroy()
    }

    private fun handle(intent: Intent?) {
        val text = if (intent?.action == Intent.ACTION_SEND) intent.getStringExtra(Intent.EXTRA_TEXT) else null
        val url = text?.let { linkIn(it) }
        when {
            url != null -> start(url)
            text != null -> show(State.ERROR, getString(R.string.no_link))
            clip == null -> show(State.IDLE)
        }
    }

    private fun start(url: String, forceUpdate: Boolean = false) {
        job?.cancel()
        Engine.cancel()   // a new share while the last one is still downloading
        stopPreview()
        clip?.parentFile?.deleteRecursively()
        clip = null
        lastUrl = url
        site.text = getString(R.string.from_site, siteName(url))
        show(State.LOADING, getString(R.string.preparing))
        job = lifecycleScope.launch {
            if (forceUpdate) withContext(Dispatchers.IO) { Engine.updateIfStale(this@MainActivity, force = true) }
            val result = runCatching { fetch(url) }.recoverCatching {
                // the usual cause is a site change: get the newest yt-dlp and try once more
                if (forceUpdate || it is CancellationException || it is Reddit.Blocked) throw it
                Log.w(TAG, "first try failed on ${siteName(url)}, updating yt-dlp", it)
                withContext(Dispatchers.IO) { Engine.updateIfStale(this@MainActivity, force = true) }
                fetch(url)
            }.onFailure {
                if (it is CancellationException) throw it
                Log.w(TAG, "could not get the video from ${siteName(url)}", it)
            }
            val file = result.getOrNull()
            if (file != null) ready(file)
            else show(State.ERROR, getString(if (result.exceptionOrNull() is Reddit.Blocked) R.string.reddit_blocked else R.string.failed))
        }
    }

    /** Reddit: the post page names the file (see Reddit.kt); everything else goes to yt-dlp as it is. */
    private suspend fun fetch(url: String): File {
        var target = url
        var referer: String? = null
        if (Reddit.matches(url)) {
            loadingStatus.setText(R.string.finding)
            Reddit.findVideo(this, url)?.let { target = it; referer = "https://www.reddit.com/" }
            Log.i(TAG, "reddit: " + if (target == url) "no player found, trying yt-dlp" else "player found")
        }
        return withContext(Dispatchers.IO) {
            Engine.download(this@MainActivity, target, referer, stopped = { !isActive }) { p ->
                runOnUiThread {
                    realProgress = true
                    fill.set(maxOf(p, fill.progress))
                    pct.text = getString(R.string.pct, p)
                    if (p >= fill.progress) pct.visibility = View.VISIBLE   // the number and the filling agree
                    loadingStatus.setText(R.string.downloading)
                }
            }
        }
    }

    private fun ready(file: File) {
        clip = file
        show(State.READY)
        val until = (file.parentFile ?: file).lastModified() + Engine.MAX_AGE_MS
        clock = lifecycleScope.launch {
            while (true) {
                val left = until - System.currentTimeMillis()
                if (left <= 0) Engine.deleteOld(this@MainActivity)
                if (current() == null) break
                meta.text = getString(R.string.meta, maxOf(1, (left + 59_999) / 60_000).toInt())
                delay(10_000)
            }
        }
        listen(false)
        play(file)
    }

    /** Looping preview that is the card, silent until the sound button is pressed. */
    private fun play(file: File) {
        stopPreview()
        val begin = { st: SurfaceTexture ->
            runCatching {
                player = MediaPlayer().apply {
                    setDataSource(file.absolutePath)
                    setSurface(Surface(st))
                    isLooping = true
                    if (!loud) setVolume(0f, 0f)
                    setOnVideoSizeChangedListener { _, w, h -> fit(w, h) }
                    setOnPreparedListener { it.start() }
                    prepareAsync()
                }
            }.onFailure { Log.w(TAG, "preview failed", it) }
        }
        if (preview.isAvailable) begin(preview.surfaceTexture!!)
        else preview.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(st: SurfaceTexture, w: Int, h: Int) { begin(st) }
            override fun onSurfaceTextureSizeChanged(st: SurfaceTexture, w: Int, h: Int) {}
            override fun onSurfaceTextureDestroyed(st: SurfaceTexture): Boolean { stopPreview(); return true }
            override fun onSurfaceTextureUpdated(st: SurfaceTexture) {}
        }
    }

    private fun fit(w: Int, h: Int) {
        if (w <= 0 || h <= 0) return
        stage.post {
            val bw = stage.width.toFloat()
            val bh = stage.height.toFloat()
            val part = (w / h.toFloat()) / (bw / bh)      // > 1: wider than the space, < 1: taller
            // a phone video fills the card, its edges cut a little; others are shown whole
            val fills = part in 0.75f..1.34f
            val s = minOf(bw / w, bh / h)
            card.layoutParams = if (fills) FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
                else FrameLayout.LayoutParams((w * s).toInt(), (h * s).toInt(), Gravity.CENTER)
            preview.setTransform(Matrix().apply {
                if (fills) setScale(maxOf(part, 1f), maxOf(1 / part, 1f), bw / 2, bh / 2)
            })
        }
    }

    private fun listen(on: Boolean) {
        loud = on
        val v = if (on) 1f else 0f
        runCatching { player?.setVolume(v, v) }
        sound.setImageResource(if (on) R.drawable.ic_sound else R.drawable.ic_muted)
        sound.contentDescription = getString(if (on) R.string.sound_off else R.string.sound_on)
    }

    /** Start screen: the link was copied instead of shared. */
    private fun paste() {
        val clips = getSystemService(ClipboardManager::class.java).primaryClip
        val text = clips?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this)?.toString().orEmpty()
        val url = linkIn(text)
        if (url != null) start(url) else Toast.makeText(this, R.string.paste_none, Toast.LENGTH_SHORT).show()
    }

    private fun stopPreview() {
        player?.let { runCatching { it.stop() }; runCatching { it.release() } }
        player = null
    }

    /** The clip, or null (and a word about it) when its 10 minutes are over. */
    private fun current(): File? {
        val file = clip ?: return null
        if (file.exists()) return file
        clip = null
        show(State.ERROR, getString(R.string.expired))
        return null
    }

    private fun uri(file: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", file)

    /** Main action: hand the video FILE to the share sheet — works in every chat app. */
    private fun send() {
        val file = current() ?: return
        val u = uri(file)
        val share = Intent(Intent.ACTION_SEND).apply {
            type = "video/mp4"
            putExtra(Intent.EXTRA_STREAM, u)
            clipData = ClipData.newRawUri("", u)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(share, getString(R.string.send)))
    }

    /** Puts the video on the clipboard. Some chat apps accept pasting it, some don't. */
    private fun copy() {
        val file = current() ?: return
        val cm = getSystemService(ClipboardManager::class.java)
        cm.setPrimaryClip(ClipData.newUri(contentResolver, "KLIPS", uri(file)))
        // Android 13+ shows its own "copied" bubble
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
        flash(R.id.copy_icon, R.id.copy_label, R.drawable.ic_copy, R.string.copy, R.string.copied_short)
    }

    private fun save() {
        val file = current() ?: return
        lifecycleScope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val values = ContentValues().apply {
                        put(MediaStore.Video.Media.DISPLAY_NAME, "KLIPS_${System.currentTimeMillis()}.mp4")
                        put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
                        put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/KLIPS")
                        put(MediaStore.Video.Media.IS_PENDING, 1)
                    }
                    val target = contentResolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)!!
                    contentResolver.openOutputStream(target)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
                    values.clear()
                    values.put(MediaStore.Video.Media.IS_PENDING, 0)
                    contentResolver.update(target, values, null, null)
                }.isSuccess
            }
            Toast.makeText(this@MainActivity, if (ok) R.string.saved else R.string.save_failed, Toast.LENGTH_SHORT).show()
            if (ok) flash(R.id.save_icon, R.id.save_label, R.drawable.ic_download, R.string.save, R.string.saved_short)
        }
    }

    /** A tick on the tile for two seconds. */
    private fun flash(iconId: Int, labelId: Int, icon: Int, label: Int, done: Int) {
        val i = findViewById<ImageView>(iconId)
        val t = findViewById<TextView>(labelId)
        i.setImageResource(R.drawable.ic_check)
        t.setText(done)
        lifecycleScope.launch {
            delay(2000)
            i.setImageResource(icon)
            t.setText(label)
        }
    }

    /** Stops getting the video and closes, back to the app the link came from. */
    private fun cancel() {
        job?.cancel()
        Engine.cancel()
        Engine.deleteAll(this)
        clip = null
        finish()
    }

    private fun delete() {
        stopPreview()
        clip?.parentFile?.deleteRecursively()
        clip = null
        Toast.makeText(this, R.string.deleted, Toast.LENGTH_SHORT).show()
        finish()
    }

    private fun offerUpdate() {
        update.visibility = if (loading.visibility != View.VISIBLE && Update.link(this) != null) View.VISIBLE else View.GONE
    }

    private fun update() {
        val link = Update.link(this) ?: return
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link))) }
            .onFailure { Toast.makeText(this, R.string.no_browser, Toast.LENGTH_SHORT).show() }
    }

    private enum class State { IDLE, LOADING, READY, ERROR }

    private fun show(state: State, message: String? = null) {
        fun View.on(shown: Boolean) { visibility = if (shown) View.VISIBLE else View.GONE }
        val showsCard = state == State.LOADING || state == State.READY
        title.setText(when (state) { State.LOADING -> R.string.loading_title; State.READY -> R.string.ready_title; else -> R.string.app_name })
        idle.on(state == State.IDLE)
        card.on(showsCard)
        loading.on(state == State.LOADING)
        offerUpdate()
        over.on(state == State.READY)
        error.on(state == State.ERROR)
        errorTitle.setText(if (message == getString(R.string.expired)) R.string.expired_title else R.string.error_title)
        paste.on(state == State.IDLE || (state == State.ERROR && lastUrl == null))
        cancel.on(state == State.LOADING)
        retry.on(state == State.ERROR && lastUrl != null)
        actions.on(state == State.READY)
        if (state != State.READY) card.layoutParams = FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)
        clock?.cancel()
        creep?.cancel()
        if (state == State.LOADING) {
            // until the download reports, the card fills a little by itself, slower and slower
            realProgress = false
            fill.set(0, animate = false)
            pct.visibility = View.GONE
            loadingStatus.text = message
            creep = lifecycleScope.launch {
                while (!realProgress) {
                    delay(300)
                    if (!realProgress) fill.set(fill.progress + maxOf(0, (14 - fill.progress) / 5))
                }
            }
        }
        if (state == State.ERROR) errorMsg.text = message
        if (state != State.READY) stopPreview()
    }

    companion object {
        private const val TAG = "KLIPS"
        private val LINK = Regex("""https?://[^\s<>"]+""")

        fun linkIn(text: String) = LINK.find(text)?.value?.trimEnd('.', ',', ')', '"', '\'')

        fun siteName(url: String): String {
            val host = runCatching { Uri.parse(url).host.orEmpty().lowercase() }.getOrDefault("").removePrefix("www.").removePrefix("m.")
            return when {
                host.endsWith("tiktok.com") -> "TikTok"
                host.endsWith("instagram.com") -> "Instagram"
                host == "x.com" || host.endsWith("twitter.com") -> "X"
                host.endsWith("reddit.com") || host.endsWith("redd.it") -> "Reddit"
                host.endsWith("youtube.com") || host == "youtu.be" -> "YouTube"
                host.endsWith("facebook.com") || host == "fb.watch" -> "Facebook"
                else -> host.ifEmpty { "?" }
            }
        }
    }
}
