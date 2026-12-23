package click.klips.app

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Photo posts: yt-dlp only gets videos (of a TikTok photo post it gets the music). The sites' own
 * public pages name the photos, without a login: TikTok's post page, and the embed pages of
 * Instagram and X, made for showing a post on another website.
 */
object Photos {
    /** One photo or video of a post. [urls]: the same file at different addresses. */
    class Item(val urls: List<String>, val video: Boolean = false)

    private const val MAX = 40
    private val TIKTOK = Regex("""^https?://([a-z0-9-]+\.)*tiktok\.com/""", RegexOption.IGNORE_CASE)
    private val TIKTOK_LONG = Regex("""/(photo|video)/\d+""")
    private val INSTAGRAM = Regex("""^https?://([a-z0-9-]+\.)*instagram\.com/""", RegexOption.IGNORE_CASE)
    private val INSTAGRAM_POST = Regex("""instagram\.com/(?:[^/?#]+/)?p/([\w-]+)""", RegexOption.IGNORE_CASE)
    private val X_POST = Regex("""^https?://([a-z0-9-]+\.)*(?:x|twitter)\.com/[^/?#]+(?:/web)?/status/(\d+)""", RegexOption.IGNORE_CASE)

    fun isX(url: String) = X_POST.containsMatchIn(url)

    /** Short links ("vm.tiktok.com/…", "instagram.com/share/…") do not say what they lead to. */
    fun resolve(url: String): String {
        val short = (TIKTOK.containsMatchIn(url) && !TIKTOK_LONG.containsMatchIn(url)) ||
            (INSTAGRAM.containsMatchIn(url) && url.contains("/share/"))
        if (!short) return url
        return runCatching {
            val page = open(url)
            try { page.responseCode; page.url.toString() } finally { page.disconnect() }
        }.getOrNull()?.takeIf { TIKTOK_LONG.containsMatchIn(it) || INSTAGRAM_POST.containsMatchIn(it) || it.contains("/reel/") } ?: url
    }

    /** The photos (and videos between them) of a TikTok or Instagram post; null when it is a video. */
    fun find(url: String): List<Item>? = when {
        TIKTOK.containsMatchIn(url) && url.contains("/photo/") -> tiktok(url)
        INSTAGRAM_POST.containsMatchIn(url) -> instagram(INSTAGRAM_POST.find(url)!!.groupValues[1])
        else -> null
    }

    private fun tiktok(url: String): List<Item>? {
        // the page of a photo post carries its data only when it is asked for as a video
        // (and not by an Android phone: the page for phones leaves the photos out)
        val page = text(url.substringBefore('?').replace("/photo/", "/video/"), client = "photo-client/1.0")
        val at = page.indexOf("__UNIVERSAL_DATA_FOR_REHYDRATION__")
        val from = if (at < 0) -1 else page.indexOf('{', at)
        if (from < 0) throw IOException("TikTok page without data")
        val post = (JSONTokener(page.substring(from)).nextValue() as JSONObject)
            .optJSONObject("__DEFAULT_SCOPE__")?.optJSONObject("webapp.video-detail")
            ?.optJSONObject("itemInfo")?.optJSONObject("itemStruct") ?: throw IOException("TikTok page without a post")
        val images = post.optJSONObject("imagePost")?.optJSONArray("images") ?: return null
        return objects(images).mapNotNull { image ->
            val list = image.optJSONObject("imageURL")?.optJSONArray("urlList") ?: return@mapNotNull null
            item((0 until list.length()).map { list.optString(it) })
        }.take(MAX).ifEmpty { null }
    }

    private fun instagram(code: String): List<Item>? {
        val page = runCatching { text("https://www.instagram.com/p/$code/embed/captioned/") }.getOrNull() ?: return null
        val at = page.indexOf("\"contextJSON\":\"")
        if (at >= 0) {
            val context = JSONTokener(page.substring(at + "\"contextJSON\":".length)).nextValue() as? String
            val media = context?.let { runCatching { JSONObject(it) }.getOrNull() }
                ?.optJSONObject("gql_data")?.optJSONObject("shortcode_media")
            val many = media?.optJSONObject("edge_sidecar_to_children")?.optJSONArray("edges")
            if (many != null) return objects(many).mapNotNull { edge ->
                val node = edge.optJSONObject("node") ?: return@mapNotNull null
                if (node.optBoolean("is_video") && node.optString("video_url").startsWith("https://"))
                    item(listOf(node.optString("video_url")), video = true)
                else item(listOf(node.optString("display_url")))
            }.take(MAX).ifEmpty { null }
        }
        // one photo is simply on the page; for one video, that picture would only be its cover
        if (!page.contains("data-media-type=\"GraphImage\"")) return null
        val tag = page.indexOf("class=\"EmbeddedMediaImage\"").takeIf { it >= 0 } ?: return null
        val img = page.substring(tag, page.indexOf('>', tag).takeIf { it > 0 } ?: return null).replace("&amp;", "&")
        val largest = Regex("""(https://\S+) (\d+)w""").findAll(img).maxByOrNull { it.groupValues[2].toInt() }?.groupValues?.get(1)
        val src = Regex(""" src="([^"]+)"""").find(img)?.groupValues?.get(1)
        return item(listOfNotNull(largest, src).distinct())?.let { listOf(it) }
    }

    /** X shows a post's photos with JavaScript: its embed page is opened in a WebView that is never shown. */
    @SuppressLint("SetJavaScriptEnabled")
    suspend fun findOnX(context: Context, url: String): List<Item>? = withContext(Dispatchers.Main) {
        val id = X_POST.find(url)?.groupValues?.get(2) ?: return@withContext null
        val web = WebView(context)
        try {
            web.settings.javaScriptEnabled = true
            web.settings.domStorageEnabled = true
            web.webViewClient = WebViewClient()
            web.loadUrl("https://platform.twitter.com/embed/Tweet.html?id=$id")
            withTimeoutOrNull(15_000) {
                var found = emptyList<Item>()
                while (found.isEmpty()) {
                    delay(700)
                    val list = runCatching { JSONArray(web.ask(X_PHOTOS)) }.getOrNull() ?: continue
                    found = (0 until list.length()).mapNotNull { item(listOf(list.optString(it))) }
                }
                found
            }
        } finally {
            web.stopLoading()
            web.destroy()
        }
    }

    private const val X_PHOTOS = """(function(){
      var out = [];
      Array.prototype.forEach.call(document.images, function (i) {
        var m = /^https:\/\/pbs\.twimg\.com\/media\/([\w-]+)\?format=(\w+)/.exec(i.src);
        var u = m && 'https://pbs.twimg.com/media/' + m[1] + '?format=' + m[2] + '&name=large';
        if (u && out.indexOf(u) < 0) out.push(u);
      });
      return JSON.stringify(out);
    })()"""

    private fun item(urls: List<String>, video: Boolean = false) =
        urls.filter { it.startsWith("https://") }.takeIf { it.isNotEmpty() }?.let { Item(it, video) }

    private fun objects(list: JSONArray) = (0 until list.length()).mapNotNull { list.optJSONObject(it) }

    fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 10_000
        readTimeout = 20_000
    }

    private fun text(url: String, client: String? = null): String {
        val page = open(url)
        if (client != null) page.setRequestProperty("User-Agent", client)
        try { return page.inputStream.use { it.readBytes().decodeToString() } } finally { page.disconnect() }
    }
}
