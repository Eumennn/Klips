package click.klips.app

import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/** Deletes clips about 10 minutes after they arrived, also when KLIPS is closed. */
class CleanupJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread {
            runCatching { Engine.deleteOld(this) }
            jobFinished(params, false)
            // a newer clip is still inside its 10 minutes: come back for it
            if (Engine.hasClips(this)) schedule(this)
        }.start()
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        private const val ID = 1

        /** One job for all clips: scheduling it again moves it. */
        fun schedule(context: Context) {
            val job = JobInfo.Builder(ID, ComponentName(context, CleanupJob::class.java))
                .setMinimumLatency(Engine.MAX_AGE_MS + 5_000)
                .setOverrideDeadline(Engine.MAX_AGE_MS + 120_000)
                .build()
            runCatching { context.getSystemService(JobScheduler::class.java).schedule(job) }
        }
    }
}
