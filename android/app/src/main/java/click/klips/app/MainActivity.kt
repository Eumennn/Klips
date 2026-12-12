package click.klips.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.view.View
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import android.widget.VideoView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class MainActivity : AppCompatActivity() {

    private lateinit var title: TextView
    private lateinit var status: TextView
    private lateinit var progress: ProgressBar
    private lateinit var preview: VideoView
    private lateinit var actions: View
    private lateinit var retry: Button

    private var clip: File? = null
    private var lastUrl: String? = null
    private var job: Job? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)
        title = findViewById(R.id.title)
        status = findViewById(R.id.status)
        progress = findViewById(R.id.progress)
        preview = findViewById(R.id.preview)
        actions = findViewById(R.id.actions)
        retry = findViewById(R.id.retry)

        findViewById<Button>(R.id.send).setOnClickListener { send() }
        findViewById<Button>(R.id.copy).setOnClickListener { copy() }
        findViewById<Button>(R.id.save).setOnClickListener { save() }
        findViewById<Button>(R.id.delete).setOnClickListener { delete() }
        retry.setOnClickListener { lastUrl?.let { start(it, forceUpdate = true) } }

        Engine.deleteOld(this)
        handle(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handle(intent)
    }

    private fun handle(intent: Intent?) {
        val text = if (intent?.action == Intent.ACTION_SEND) intent.getStringExtra(Intent.EXTRA_TEXT) else null
        val url = text?.let { LINK.find(it)?.value?.trimEnd('.', ',', ')', '"', '\'') }
        when {
            url != null -> start(url)
            text != null -> show(State.ERROR, getString(R.string.no_link))
            clip == null -> show(State.IDLE)
        }
    }

    private fun start(url: String, forceUpdate: Boolean = false) {
        job?.cancel()
        clip?.parentFile?.deleteRecursively()
        clip = null
        lastUrl = url
        show(State.LOADING, getString(R.string.preparing))
        job = lifecycleScope.launch {
            val file = withContext(Dispatchers.IO) {
                if (forceUpdate) Engine.updateIfStale(this@MainActivity, force = true)
                runCatching { fetch(url) }.recoverCatching {
                    // the usual cause is a site change: get the newest yt-dlp and try once more
                    if (forceUpdate) throw it
                    Engine.updateIfStale(this@MainActivity, force = true)
                    fetch(url)
                }.getOrNull()
            }
            if (file == null) show(State.ERROR, getString(R.string.failed)) else ready(file)
        }
    }

    private fun fetch(url: String): File = Engine.download(this, url) { pct ->
        runOnUiThread {
            progress.isIndeterminate = false
            progress.progress = pct
            status.text = getString(R.string.downloading, pct)
        }
    }

    private fun ready(file: File) {
        clip = file
        show(State.READY, getString(R.string.ready_hint, file.length() / (1024 * 1024.0)))
        preview.setVideoPath(file.absolutePath)
        preview.setOnPreparedListener { mp -> mp.isLooping = true; mp.setVolume(0f, 0f); preview.start() }
    }

    private fun uri(file: File): Uri = FileProvider.getUriForFile(this, "$packageName.files", file)

    /** Main action: hand the video FILE to the share sheet — works in every chat app. */
    private fun send() {
        val file = clip ?: return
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
        val file = clip ?: return
        val cm = getSystemService(ClipboardManager::class.java)
        cm.setPrimaryClip(ClipData.newUri(contentResolver, "KLIPS", uri(file)))
        // Android 13+ shows its own "copied" bubble
        if (Build.VERSION.SDK_INT < 33) Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
    }

    private fun save() {
        val file = clip ?: return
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
        }
    }

    private fun delete() {
        preview.stopPlayback()
        clip?.parentFile?.deleteRecursively()
        clip = null
        Toast.makeText(this, R.string.deleted, Toast.LENGTH_SHORT).show()
        finish()
    }

    private enum class State { IDLE, LOADING, READY, ERROR }

    private fun show(state: State, message: String? = null) {
        title.setText(
            when (state) {
                State.IDLE -> R.string.idle_title
                State.LOADING -> R.string.loading_title
                State.READY -> R.string.ready_title
                State.ERROR -> R.string.error_title
            }
        )
        status.text = message ?: getString(R.string.idle_hint)
        progress.visibility = if (state == State.LOADING) View.VISIBLE else View.GONE
        if (state == State.LOADING) progress.isIndeterminate = true
        preview.visibility = if (state == State.READY) View.VISIBLE else View.GONE
        actions.visibility = if (state == State.READY) View.VISIBLE else View.GONE
        retry.visibility = if (state == State.ERROR && lastUrl != null) View.VISIBLE else View.GONE
        if (state != State.READY) preview.stopPlayback()
    }

    companion object {
        private val LINK = Regex("""https?://[^\s<>"]+""")
    }
}
