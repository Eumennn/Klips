package click.klips.app

import android.app.Application

class KlipsApp : Application() {
    override fun onCreate() {
        super.onCreate()
        // Unpacking Python + yt-dlp takes a few seconds on first run: start it now, in the background,
        // so it is usually done by the time the user shares something.
        Thread { runCatching { Engine.ensureReady(this); Engine.updateIfStale(this) } }.start()
    }
}
