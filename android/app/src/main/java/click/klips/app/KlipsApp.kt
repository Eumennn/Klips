package click.klips.app

import android.app.Application
import android.content.Intent
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat

class KlipsApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Unpacking Python + yt-dlp takes a few seconds on first run: start it now, in the background,
        // so it is usually done by the time the user shares something.
        Thread { runCatching { Engine.ensureReady(this); Engine.updateIfStale(this) } }.start()
        runCatching { addShareShortcut() }
    }

    /** KLIPS in the top row of Android's share sheet, so "Share via..." shows it without scrolling.
     *  The category matches res/xml/shortcuts.xml; a share through it arrives as a normal ACTION_SEND. */
    private fun addShareShortcut() {
        val shortcut = ShortcutInfoCompat.Builder(this, "klips_share")
            .setShortLabel(getString(R.string.app_name))
            .setLongLabel(getString(R.string.share_target))
            .setIcon(IconCompat.createWithResource(this, R.mipmap.ic_launcher))
            .setIntent(Intent(this, MainActivity::class.java).setAction(Intent.ACTION_VIEW))
            .setCategories(setOf("click.klips.app.SHARE_LINK"))
            .setLongLived(true)
            .build()
        ShortcutManagerCompat.pushDynamicShortcut(this, shortcut)
    }
}