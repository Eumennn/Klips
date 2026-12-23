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
import android.widget.PopupMenu
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import androidx.viewpager2.widget.ViewPager2
import com.google.android.material.dialog.MaterialAlertDialogBuilder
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
    private lateinit var recent: RecyclerView
    private lateinit var recents: View
    private lateinit var clear: View
    private lateinit var pages: ViewPager2
    private lateinit var count: TextView
    private lateinit var sendOne: View
    private lateinit var sendLabel: TextView

    private val photos = PhotoPages(lifecycleScope) { watch(it) }
    private val recentClips = RecentClips(lifecycleScope, { reopen(it) }, { view, entry -> more(view, entry) })

    /** One video, or the photos of a post in their order. */
    private var clip: List<File> = emptyList()
    private var state = State.IDLE
    /** Opened from KLIPS itself (a recent clip, a pasted link), not from another app's Share. */
    private var fromHere = false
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
        recent = findViewById(R.id.recent)
        recents = findViewById(R.id.recents)
        clear = findViewById(R.id.clear)
        pages = findViewById(R.id.pages)
        count = findViewById(R.id.count)
        sendOne = findViewById(R.id.send_one)
        sendLabel = findViewById(R.id.send_label)

        recent.layoutManager = GridLayoutManager(this, 3)
        recent.adapter = recentClips
        pages.adapter = photos
        pages.registerOnPageChangeCallback(object : ViewPager2.OnPageChangeCallback() {
            override fun onPageSelected(position: Int) { countPages() }
        })
        onBackPressedDispatcher.addCallback(this, back)

        // rounded corners for the video too (a TextureView follows the card's outline)
        card.outlineProvider = ViewOutlineProvider.BACKGROUND
        card.clipToOutline = true

        findViewById<View>(R.id.send).setOnClickListener { send(current() ?: return@setOnClickListener) }
        findViewById<View>(R.id.copy).setOnClickListener { copy() }
        findViewById<View>(R.id.save).setOnClickListener { save() }
        findViewById<View>(R.id.delete).setOnClickListener { delete() }
        sendOne.setOnClickListener { shown()?.let { send(listOf(it)) } }
        recents.setOnClickListener { home() }
        clear.setOnClickListener { clear() }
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
            url != null -> {
                fromHere = savedInstanceState.getBoolean("fromHere")
                comeBack(url, savedInstanceState.getStringArrayList("clip").orEmpty())
            }
            // reopened from the recent apps after Delete or Cancel: that link is done with
            intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0 -> show(State.IDLE)
            else -> handle(intent)
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putString("url", lastUrl)
        outState.putStringArrayList("clip", ArrayList(clip.map { it.path }))
        outState.putBoolean("fromHere", fromHere)
    }

    /** The phone closed KLIPS in the background (it needed the memory): the same clip is still there. */
    private fun comeBack(url: String, paths: List<String>) {
        if (paths.isEmpty()) return start(url)
        lastUrl = url
        site.text = getString(R.string.from_site, siteName(url))
        val files = paths.map { File(it) }
        if (files.all { it.exists() }) ready(files) else show(State.ERROR, getString(R.string.expired))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handle(intent)
    }

    override fun onPause() {
        super.onPause()
        runCatching { player?.pause() }   // throws while the player is still preparing
    }

    override fun onResume() {
        super.onResume()
        if (state == State.IDLE) showRecent()   // "5 min ago" is not true for long
        if (clip.isNotEmpty() && current() == null) return   // deleted while KLIPS was in the background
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
            url != null -> { fromHere = false; start(url) }
            text != null -> { forget(); show(State.ERROR, getString(R.string.no_link)) }
            // opened from the launcher: what is there or on its way stays
            clip.isEmpty() && job?.isActive != true -> show(State.IDLE)
        }
    }

    private fun start(url: String, forceUpdate: Boolean = false) {
        job?.cancel()
        Engine.cancel(this)   // a new share while the last one is still downloading
        stopPreview()
        clip = emptyList()    // the last one stays among the recent clips until its 10 minutes are over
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
                Log.w(TAG, "could not get the clip from ${siteName(url)}", it)
            }
            val files = result.getOrNull()
            if (files != null) {
                withContext(Dispatchers.IO) { History.add(this@MainActivity, url, files) }
                ready(files)
            } else show(State.ERROR, getString(if (result.exceptionOrNull() is Reddit.Blocked) R.string.reddit_blocked else R.string.failed))
        }
    }

    /** Photo posts: see Photos.kt. Reddit: the post page names the file (see Reddit.kt). The rest goes to yt-dlp. */
    private suspend fun fetch(url: String): List<File> {
        var target = withContext(Dispatchers.IO) { Photos.resolve(url) }
        withContext(Dispatchers.IO) { Photos.find(target) }?.let { return photos(it) }
        target = target.replace("/photo/", "/video/").takeIf { "tiktok.com/" in target } ?: target
        var referer: String? = null
        if (Reddit.matches(url)) {
            loadingStatus.setText(R.string.finding)
            Reddit.findVideo(this, url)?.let { target = it; referer = "https://www.reddit.com/" }
            Log.i(TAG, "reddit: " + if (target == url) "no player found, trying yt-dlp" else "player found")
        }
        return try {
            withContext(Dispatchers.IO) {
                listOf(Engine.download(this@MainActivity, target, referer, stopped = { !isActive }) { progress(it) })
            }
        } catch (e: Exception) {
            if (e is CancellationException || !Photos.isX(target)) throw e
            photos(Photos.findOnX(this, target) ?: throw e)   // a post on X without a video
        }
    }

    private suspend fun photos(items: List<Photos.Item>): List<File> = withContext(Dispatchers.IO) {
        Log.i(TAG, "photo post, ${items.size} files")
        Engine.photos(this@MainActivity, items, stopped = { !isActive }) { progress(it) }
    }

    private fun progress(p: Int) = runOnUiThread {
        if (state != State.LOADING) return@runOnUiThread
        realProgress = true
        fill.set(maxOf(p, fill.progress))
        pct.text = getString(R.string.pct, p)
        if (p >= fill.progress) pct.visibility = View.VISIBLE   // the number and the filling agree
        loadingStatus.setText(R.string.downloading)
    }

    private fun ready(files: List<File>) {
        clip = files
        val video = files.singleOrNull()?.takeIf { History.isVideo(it) }
        photos.files = if (video == null) files else emptyList()
        pages.setCurrentItem(0, false)
        show(State.READY)
        pages.visibility = if (video == null) View.VISIBLE else View.GONE
        sound.visibility = if (video != null) View.VISIBLE else View.GONE
        count.visibility = if (files.size > 1) View.VISIBLE else View.GONE
        sendOne.visibility = count.visibility
        countPages()
        sendLabel.text = when {
            files.size > 1 -> getString(R.string.send_all, files.size)
            video != null -> getString(R.string.send)
            else -> getString(R.string.send_photo)
        }
        val until = (files[0].parentFile ?: files[0]).lastModified() + Engine.MAX_AGE_MS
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
        if (video != null) play(video)
    }

    private fun countPages() {
        count.text = getString(R.string.from_site, "${pages.currentItem + 1}/${maxOf(1, clip.size)}")
    }

    /** What Copy and "Send only this one" are about: the photo on the screen, or the video. */
    private fun shown(): File? = current()?.let { it.getOrNull(pages.currentItem) ?: it[0] }

    /** A video between the photos of a post, in the phone's own player. */
    private fun watch(file: File) {
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(uri(file), type(file)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        runCatching { startActivity(view) }.onFailure { Toast.makeText(this, R.string.failed, Toast.LENGTH_SHORT).show() }
    }

    // --- recent clips ---

    private fun showRecent() {
        lifecycleScope.launch {
            val entries = withContext(Dispatchers.IO) { History.all(this@MainActivity) }
            if (state != State.IDLE) return@launch
            recentClips.entries = entries
            fun View.on(shown: Boolean) { visibility = if (shown) View.VISIBLE else View.GONE }
            title.setText(if (entries.isEmpty()) R.string.app_name else R.string.recent)
            idle.on(entries.isEmpty())
            recent.on(entries.isNotEmpty())
            clear.on(entries.isNotEmpty())
        }
    }

    /** Still inside its 10 minutes: at once. Later: gets it again. */
    private fun reopen(entry: History.Entry) {
        fromHere = true
        Engine.deleteOld(this)
        val files = History.clip(this, entry) ?: return start(entry.url)
        lastUrl = entry.url
        site.text = getString(R.string.from_site, siteName(entry.url))
        ready(files)
    }

    private fun more(view: View, entry: History.Entry) {
        PopupMenu(this, view).apply {
            menu.add(0, 1, 0, R.string.open_post)
            menu.add(0, 2, 1, R.string.copy_link)
            menu.add(0, 3, 2, R.string.remove)
            setOnMenuItemClickListener {
                when (it.itemId) {
                    1 -> runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(entry.url))) }
                        .onFailure { Toast.makeText(this@MainActivity, R.string.no_browser, Toast.LENGTH_SHORT).show() }
                    2 -> {
                        getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText("KLIPS", entry.url))
                        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this@MainActivity, R.string.copied, Toast.LENGTH_SHORT).show()
                    }
                    3 -> { History.remove(this@MainActivity, entry.id); showRecent() }
                }
                true
            }
            show()
        }
    }

    private fun clear() {
        MaterialAlertDialogBuilder(this).setMessage(R.string.clear_ask)
            .setPositiveButton(R.string.clear) { _, _ -> History.clear(this); showRecent() }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }

    /** Back from a clip that was opened here goes to the start screen; a shared one goes back to its app. */
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = home()
    }

    /** Nothing open any more, also not after the phone closes KLIPS in the background. */
    private fun forget() {
        job?.cancel()
        Engine.cancel(this)
        clip = emptyList()
        lastUrl = null
        setIntent(Intent(this, MainActivity::class.java))
    }

    private fun home() {
        forget()
        show(State.IDLE)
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
        if (url != null) { fromHere = true; start(url) } else Toast.makeText(this, R.string.paste_none, Toast.LENGTH_SHORT).show()
    }

    private fun stopPreview() {
        player?.let { runCatching { it.stop() }; runCatching { it.release() } }
        player = null
    }

    /** The clip, or null (and a word about it) when its 10 minutes are over. */
    private fun current(): List<File>? {
        if (clip.isEmpty()) return null
        if (clip.all { it.exists() }) return clip
        clip = emptyList()
        show(State.ERROR, getString(R.string.expired))
        return null
    }

    private fun uri(file: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", file)

    private fun type(file: File) = when (file.extension.lowercase()) {
        "jpg", "jpeg" -> "image/jpeg"
        "png" -> "image/png"
        "gif" -> "image/gif"
        else -> "video/mp4"
    }

    /** Main action: hand the FILES to the share sheet — works in every chat app. */
    private fun send(files: List<File>) {
        val uris = files.map { uri(it) }
        val types = files.map { type(it) }.distinct()
        val share = Intent(if (files.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE).apply {
            type = types.singleOrNull() ?: if (types.all { it.startsWith("image/") }) "image/*" else "*/*"
            if (uris.size == 1) putExtra(Intent.EXTRA_STREAM, uris[0])
            else putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
            clipData = ClipData.newRawUri("", uris[0]).apply { uris.drop(1).forEach { addItem(ClipData.Item(it)) } }
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        startActivity(Intent.createChooser(share, getString(R.string.send)))
    }

    /** Puts the video, or the photo on the screen, on the clipboard. Some chat apps accept pasting it, some don't. */
    private fun copy() {
        val file = shown() ?: return
        val cm = getSystemService(ClipboardManager::class.java)
        cm.setPrimaryClip(ClipData.newUri(contentResolver, "KLIPS", uri(file)))
        // Android 13+ shows its own "copied" bubble
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
        flash(R.id.copy_icon, R.id.copy_label, R.drawable.ic_copy, R.string.copy, R.string.copied_short)
    }

    private fun save() {
        val files = current() ?: return
        lifecycleScope.launch {
            val ok = withContext(Dispatchers.IO) {
                runCatching {
                    val now = System.currentTimeMillis()
                    files.forEachIndexed { i, file -> toGallery(file, "KLIPS_$now" + if (files.size > 1) "_${i + 1}" else "") }
                }.onFailure { Log.w(TAG, "could not save", it) }.isSuccess
            }
            Toast.makeText(this@MainActivity, if (ok) R.string.saved else R.string.save_failed, Toast.LENGTH_SHORT).show()
            if (ok) flash(R.id.save_icon, R.id.save_label, R.drawable.ic_download, R.string.save, R.string.saved_short)
        }
    }

    /** Movies/KLIPS or Pictures/KLIPS. */
    private fun toGallery(file: File, name: String) {
        val video = History.isVideo(file)
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "$name.${if (video) "mp4" else file.extension}")
            put(MediaStore.MediaColumns.MIME_TYPE, type(file))
            put(MediaStore.MediaColumns.RELATIVE_PATH, (if (video) Environment.DIRECTORY_MOVIES else Environment.DIRECTORY_PICTURES) + "/KLIPS")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val place = if (video) MediaStore.Video.Media.EXTERNAL_CONTENT_URI else MediaStore.Images.Media.EXTERNAL_CONTENT_URI
        val target = contentResolver.insert(place, values)!!
        try {
            contentResolver.openOutputStream(target)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            contentResolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
        } catch (e: Exception) {
            contentResolver.delete(target, null, null)   // no half photo in the gallery
            throw e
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

    /** Stops getting the clip and goes back: to the app the link came from, or to the start screen. */
    private fun cancel() {
        forget()
        if (fromHere) show(State.IDLE) else finish()
    }

    private fun delete() {
        stopPreview()
        clip.firstOrNull()?.parentFile?.let {
            it.deleteRecursively()
            History.remove(this, it.name)
        }
        forget()
        Toast.makeText(this, R.string.deleted, Toast.LENGTH_SHORT).show()
        if (fromHere) show(State.IDLE) else finish()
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
        this.state = state
        back.isEnabled = fromHere && state != State.IDLE
        val showsCard = state == State.LOADING || state == State.READY
        title.setText(when (state) { State.LOADING -> R.string.loading_title; State.READY -> R.string.ready_title; else -> R.string.app_name })
        recents.on(state == State.READY || state == State.ERROR)
        if (state == State.IDLE) showRecent()
        else { idle.on(false); recent.on(false); clear.on(false) }
        if (state != State.READY) pages.on(false)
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
        if (state != State.READY) {
            stopPreview()
            preview.surfaceTextureListener = null   // or it would start the last video again
        }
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
