package click.klips.app

import android.graphics.Bitmap
import android.text.format.DateUtils
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

/** Fills a picture off the main thread; a reused view drops what it was still loading. */
private fun ImageView.load(scope: CoroutineScope, get: () -> Bitmap?) {
    (tag as? Job)?.cancel()
    setImageDrawable(null)
    tag = scope.launch { setImageBitmap(withContext(Dispatchers.IO) { get() }) }
}

/** The photos of a post, one per page. A video between them shows its first picture and opens on a tap. */
class PhotoPages(private val scope: CoroutineScope, private val open: (File) -> Unit) : RecyclerView.Adapter<PhotoPages.Page>() {
    class Page(root: FrameLayout, val photo: ImageView, val play: ImageView) : RecyclerView.ViewHolder(root)

    var files: List<File> = emptyList()
        @Suppress("NotifyDataSetChanged") set(value) { field = value; notifyDataSetChanged() }

    override fun getItemCount() = files.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Page {
        val root = FrameLayout(parent.context).apply { layoutParams = ViewGroup.LayoutParams(MATCH_PARENT, MATCH_PARENT) }
        val photo = ImageView(parent.context).apply { scaleType = ImageView.ScaleType.FIT_CENTER }
        val side = (56 * parent.resources.displayMetrics.density).toInt()
        val play = ImageView(parent.context).apply { setImageResource(R.drawable.ic_play) }
        root.addView(photo, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
        root.addView(play, FrameLayout.LayoutParams(side, side, Gravity.CENTER))
        return Page(root, photo, play)
    }

    override fun onBindViewHolder(page: Page, position: Int) {
        val file = files[position]
        val video = History.isVideo(file)
        page.play.visibility = if (video) View.VISIBLE else View.GONE
        page.photo.load(scope) { History.shrink(file, 1080) }
        page.itemView.contentDescription = "${position + 1}/${files.size}"
        if (video) page.itemView.setOnClickListener { open(file) }
        else { page.itemView.setOnClickListener(null); page.itemView.isClickable = false }
    }
}

/** The start screen's grid of recent clips. */
class RecentClips(
    private val scope: CoroutineScope,
    private val open: (History.Entry) -> Unit,
    private val more: (View, History.Entry) -> Unit,
) : RecyclerView.Adapter<RecentClips.Tile>() {
    class Tile(root: View) : RecyclerView.ViewHolder(root) {
        val picture: ImageView = root.findViewById(R.id.recent_picture)
        val site: TextView = root.findViewById(R.id.recent_site)
        val time: TextView = root.findViewById(R.id.recent_time)
        val count: TextView = root.findViewById(R.id.recent_count)
    }

    var entries: List<History.Entry> = emptyList()
        @Suppress("NotifyDataSetChanged") set(value) { field = value; notifyDataSetChanged() }

    override fun getItemCount() = entries.size

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Tile {
        val root = LayoutInflater.from(parent.context).inflate(R.layout.item_recent, parent, false)
        root.outlineProvider = ViewOutlineProvider.BACKGROUND
        root.clipToOutline = true
        return Tile(root)
    }

    override fun onBindViewHolder(tile: Tile, position: Int) {
        val entry = entries[position]
        val context = tile.itemView.context
        val now = System.currentTimeMillis()
        tile.picture.load(scope) { History.shrink(History.picture(context, entry), 360) }
        tile.site.text = MainActivity.siteName(entry.url)
        tile.time.text = if (now - entry.at < DateUtils.MINUTE_IN_MILLIS) context.getString(R.string.just_now)
            else DateUtils.getRelativeTimeSpanString(entry.at, now, DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE)
        tile.count.visibility = if (entry.files.size > 1) View.VISIBLE else View.GONE
        tile.count.text = entry.files.size.toString()
        tile.itemView.setOnClickListener { open(entry) }
        tile.itemView.setOnLongClickListener { more(it, entry); true }
    }
}
