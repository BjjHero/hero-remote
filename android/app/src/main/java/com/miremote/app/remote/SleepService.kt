package com.miremote.app.remote

import android.app.*
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import com.miremote.app.MainActivity
import java.util.UUID

// One deadline belongs to exactly one authenticated connection. Times use elapsed realtime.
internal data class SleepDeadline(val session: String, val due: Long, val token: String = UUID.randomUUID().toString()) {
    fun remaining(now: Long) = (due - now).coerceAtLeast(0L)
    fun maySend(current: String?, now: Long) = session == current && now in due..(due + 300_000L)
    companion object {
        fun start(session: String, minutes: Int, now: Long): SleepDeadline {
            require(minutes in 1..720 && session.isNotBlank())
            return SleepDeadline(session, now + minutes * 60_000L)
        }
    }
}

// Keep the connected-device session eligible to run when the phone screen turns off.
// The service never opens a new TV connection or restores a timer after process death.
class SleepService : Service() {
    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val due = intent?.getLongExtra("due", 0L) ?: 0L
        val channel = "remote_sleep"
        val builder = if (Build.VERSION.SDK_INT >= 26) {
            getSystemService(NotificationManager::class.java)!!.createNotificationChannel(
                NotificationChannel(channel, "Sleep timer", NotificationManager.IMPORTANCE_LOW))
            Notification.Builder(this, channel)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }
        val open = PendingIntent.getActivity(this, 23, Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        startForeground(23, builder.setContentTitle("Hero Remote · Sleep timer")
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm).setContentIntent(open)
            .setContentText("Open Hero Remote to change or cancel.")
            .setWhen(System.currentTimeMillis() + due - SystemClock.elapsedRealtime())
            .setUsesChronometer(true).setChronometerCountDown(true)
            .setOnlyAlertOnce(true).setOngoing(true).build())
        if (SleepAlarm.active == null) stopSelf(startId)
        return START_NOT_STICKY
    }
}

class SleepAlarm : BroadcastReceiver() {
    companion object {
        @Volatile internal var active: SleepSchedule? = null
    }
    override fun onReceive(context: Context, intent: Intent) {
        val schedule = active ?: return
        if (intent.action == schedule.deadline.token) schedule.wake()
    }
}

internal class SleepSchedule(
    private val context: Context,
    val deadline: SleepDeadline,
    private val dispatch: (Runnable) -> Unit,
    private val expired: (SleepSchedule) -> Unit,
) {
    private val alarms = context.getSystemService(AlarmManager::class.java)!!
    private val service = Intent(context, SleepService::class.java).putExtra("due", deadline.due)
    private val handler = Handler(Looper.getMainLooper())
    private val listener = AlarmManager.OnAlarmListener { wake() }
    private val tick = Runnable { wake() }
    private val backup = PendingIntent.getBroadcast(context, 0,
        Intent(context, SleepAlarm::class.java).setAction(deadline.token), PendingIntent.FLAG_IMMUTABLE)

    fun start() {
        SleepAlarm.active = this
        // Idle alarms can be batched. Keep the in-process deadline for an awake phone.
        alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline.due, backup)
        try {
            alarms.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, deadline.due, "TV sleep", listener, handler)
        } catch (_: SecurityException) {
            // No special exact-alarm access requested.
        }
        handler.postDelayed(tick, deadline.remaining(SystemClock.elapsedRealtime()))
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(service) else context.startService(service)
    }

    fun wake() {
        if (SleepAlarm.active !== this) return
        // Hold only during dispatch, never for the duration of the countdown.
        val lock = context.getSystemService(PowerManager::class.java)!!
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HeroRemote:SleepSend")
        lock.setReferenceCounted(false)
        lock.acquire(10_000L)
        try {
            dispatch(Runnable {
                try { expired(this) } finally { lock.release() }
            })
        } catch (_: java.util.concurrent.RejectedExecutionException) { lock.release() }
    }

    fun stop() {
        handler.removeCallbacks(tick)
        alarms.cancel(listener)
        alarms.cancel(backup)
        backup.cancel()
        if (SleepAlarm.active === this) {
            SleepAlarm.active = null
            context.stopService(service)
        }
    }
}
