package click.klips.app

import android.content.Context
import android.os.Build
import android.util.Log
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * "New version": klips.click/android.json names the newest one and its APKs,
 * {"versionCode": 60, "apk": {"arm64-v8a": "https://github.com/Eumennn/Klips/…", "armeabi-v7a": "…"}}.
 * Nothing about the phone or its user is sent. The APK opens in the browser; Android asks before it
 * installs, and only takes one signed with the same key.
 */
object Update {
    private const val EVERY_MS = 12 * 60 * 60 * 1000L
    private const val OURS = "https://github.com/Eumennn/Klips/"

    private fun prefs(context: Context) = context.getSharedPreferences("update", Context.MODE_PRIVATE)

    /** Where the newer APK is, or null when this one is the newest known. */
    fun link(context: Context): String? = prefs(context).run {
        getString("link", null)?.takeIf { getInt("code", 0) > BuildConfig.VERSION_CODE }
    }

    /** Asks at most twice a day. Off the main thread. */
    fun check(context: Context) {
        val since = System.currentTimeMillis() - prefs(context).getLong("at", 0L)
        if (since in 0 until EVERY_MS) return
        runCatching {
            val c = URL(BuildConfig.UPDATE_URL).openConnection() as HttpURLConnection
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            val json = try {
                // no file: nothing has been published
                if (c.responseCode == 404) JSONObject() else JSONObject(c.inputStream.use { it.readBytes().decodeToString() })
            } finally { c.disconnect() }
            val apks = json.optJSONObject("apk")
            val link = Build.SUPPORTED_ABIS.firstNotNullOfOrNull { abi -> apks?.optString(abi)?.takeIf { it.startsWith(OURS) } }
            prefs(context).edit().putInt("code", json.optInt("versionCode")).putString("link", link)
                .putLong("at", System.currentTimeMillis()).apply()
        }.onFailure { Log.w("KLIPS", "could not look for a new version", it) }
    }
}
