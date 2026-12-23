package click.klips.app

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import kotlin.coroutines.resume

/** What [js] answers on the page, "" when it answers nothing. */
internal suspend fun WebView.ask(js: String): String {
    val raw = suspendCancellableCoroutine<String?> { c -> evaluateJavascript(js) { c.resume(it) } }
    return raw?.let { runCatching { JSONArray("[$it]").optString(0) }.getOrNull() }.orEmpty()
}

/**
 * Reddit gives yt-dlp no video without a login, but its post page (as any browser opens it)
 * names the video file in its player. The post is opened in a WebView that is never shown,
 * and the player's MP4 (with sound) or HLS stream is read from it, the way the desktop
 * extension reads it from the page.
 */
object Reddit {
    /** Reddit turned this connection away: asking again right now would not help. */
    class Blocked : Exception("Reddit blocked this connection")

    private val HOST = Regex("""^https?://([a-z0-9-]+\.)*(reddit\.com|redd\.it)(/|$)""", RegexOption.IGNORE_CASE)

    fun matches(url: String) = HOST.containsMatchIn(url)

    // the player of the post: its MP4s (largest up to 1080p) or else its stream
    private const val FIND = """(function(){
      var p = document.querySelector('shreddit-player-2, shreddit-player');
      if (!p) return '';
      var best = '', bh = 0;
      try {
        var j = JSON.parse(p.getAttribute('packaged-media-json') || 'null');
        var list = (j && j.playbackMp4s && j.playbackMp4s.permutations) || [];
        list.forEach(function (x) {
          var h = (x.source && x.source.dimensions && x.source.dimensions.height) || 0;
          if (x.source && x.source.url && h <= 1080 && h >= bh) { bh = h; best = x.source.url; }
        });
      } catch (e) {}
      return best || p.getAttribute('src') || '';
    })()"""

    // Reddit's own "blocked" page, which has no post on it
    private const val REFUSED = """(function(){
      if (document.querySelector('shreddit-app, shreddit-post, shreddit-player-2, shreddit-player')) return '';
      var t = document.body ? document.body.innerText : '';
      return /blocked by network security|whoa there, pardner/i.test(t) ? 'yes' : '';
    })()"""

    /** The video's address, or null when the page shows none within [timeoutMs]. Throws [Blocked]. */
    @SuppressLint("SetJavaScriptEnabled")
    suspend fun findVideo(context: Context, url: String, timeoutMs: Long = 25_000): String? = withContext(Dispatchers.Main) {
        val web = WebView(context)
        try {
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.settings.mediaPlaybackRequiresUserGesture = true
            web.webViewClient = WebViewClient()   // follows share links (/s/…) and redirects inside
            web.loadUrl(url)
            val video = withTimeoutOrNull(timeoutMs) {
                var found: String? = null
                while (found == null) {
                    delay(1000)
                    found = web.ask(FIND).takeIf { it.startsWith("https://") }
                    if (found == null && web.ask(REFUSED) == "yes") throw Blocked()
                }
                found
            }
            if (video == null) Log.i("KLIPS", "reddit page without a player: \"${web.title}\"")
            video
        } finally {
            web.stopLoading()
            web.destroy()
        }
    }
}
