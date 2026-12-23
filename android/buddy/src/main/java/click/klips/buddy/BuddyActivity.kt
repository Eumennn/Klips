package click.klips.buddy

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.widget.TextView

/** Only for the emulator test: shares or copies a link like TikTok, receives a video like WhatsApp. */
class BuddyActivity : Activity() {
    private lateinit var out: TextView
    private var done = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        out = TextView(this).apply { textSize = 22f; gravity = Gravity.CENTER; text = "Buddy waits" }
        setContentView(out)
    }

    // the clipboard can only be read by the app that has the focus
    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (!hasFocus || done) return
        done = true
        val clipboard = getSystemService(ClipboardManager::class.java)
        val link = intent.getStringExtra("link").orEmpty()
        when (intent.getStringExtra("do")) {
            "share" -> startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain")
                .putExtra(Intent.EXTRA_TEXT, "Look at this $link"), null))
            "copy" -> { clipboard.setPrimaryClip(ClipData.newPlainText("link", link)); out.text = "Link copied" }
            "paste" -> receive(clipboard.primaryClip?.getItemAt(0)?.uri)
            else -> if (intent.action == Intent.ACTION_SEND_MULTIPLE) @Suppress("DEPRECATION") photos(intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty())
                else @Suppress("DEPRECATION") receive(intent.getParcelableExtra(Intent.EXTRA_STREAM))
        }
    }

    private fun photos(uris: List<Uri>) {
        out.text = runCatching {
            val size = uris.sumOf { uri -> contentResolver.openInputStream(uri)!!.use { it.readBytes().size } }
            "Got ${uris.size} items, $size bytes, ${uris.map { contentResolver.getType(it) }.distinct().joinToString()}"
        }.getOrElse { "Failed: $it" }
    }

    private fun receive(uri: Uri?) {
        if (uri != null && contentResolver.getType(uri).orEmpty().startsWith("image/")) return photos(listOf(uri))
        out.text = runCatching {
            val size = contentResolver.openInputStream(uri!!)!!.use { it.readBytes().size }
            val info = MediaMetadataRetriever().apply { setDataSource(this@BuddyActivity, uri) }
            fun of(key: Int) = info.extractMetadata(key)
            "Got $size bytes, ${of(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)}x${of(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)}, " +
                "${of(MediaMetadataRetriever.METADATA_KEY_DURATION)} ms, ${contentResolver.getType(uri)}"
        }.getOrElse { "Failed: $it" }
    }
}
