package com.miremote.app.remote

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import com.miremote.app.MainActivity
import com.miremote.app.R

internal object QuickKeys {
    val allowed = listOf(RemoteKey.VOLUME_DOWN, RemoteKey.PLAY_PAUSE, RemoteKey.VOLUME_UP, RemoteKey.MUTE,
        RemoteKey.UP, RemoteKey.DOWN, RemoteKey.LEFT, RemoteKey.RIGHT, RemoteKey.OK)

    fun resolve(session: String?, requested: String?, name: String?): RemoteKey? {
        if (session.isNullOrEmpty() || session != requested) return null
        return allowed.firstOrNull { it.name == name }
    }
}

private fun remotePanel(context: Context, session: String): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.quick_pad)
    val ids = mapOf(
        RemoteKey.VOLUME_DOWN to R.id.quick_down, RemoteKey.VOLUME_UP to R.id.quick_up,
        RemoteKey.PLAY_PAUSE to R.id.quick_play, RemoteKey.MUTE to R.id.quick_mute,
        RemoteKey.UP to R.id.pad_up, RemoteKey.DOWN to R.id.pad_down,
        RemoteKey.LEFT to R.id.pad_left, RemoteKey.RIGHT to R.id.pad_right, RemoteKey.OK to R.id.pad_ok
    )
    for (key in QuickKeys.allowed) {
        val action = Intent(context, RemoteWidget::class.java).setAction(key.name)
            .setData(Uri.Builder().scheme("hero-remote").authority("quick").appendPath(session).build())
        views.setOnClickPendingIntent(ids.getValue(key), PendingIntent.getBroadcast(
            context, key.code, action, PendingIntent.FLAG_IMMUTABLE))
    }
    return views
}

class RemoteWidget : AppWidgetProvider() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.data?.scheme != "hero-remote") {
            super.onReceive(context, intent)
            return
        }
        if (context.getSystemService(android.app.KeyguardManager::class.java).isKeyguardLocked) return
        val active = target
        val key = QuickKeys.resolve(active?.session, intent.data?.lastPathSegment, intent.action)
        if (active != null && key != null) active.owner.sendQuickKey(active.session, key)
        else refresh(context)
    }

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        refresh(context)
    }

    companion object {
        private data class Target(val owner: RemotePlugin, val session: String)
        private val main = android.os.Handler(android.os.Looper.getMainLooper())
        private var target: Target? = null

        internal fun update(context: Context, owner: RemotePlugin, session: String?) {
            main.post {
                if (session == null && target?.owner !== owner) return@post
                target = session?.let { Target(owner, it) }
                refresh(context)
            }
        }

        private fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context) ?: return
            val ids = manager.getAppWidgetIds(ComponentName(context, RemoteWidget::class.java))
            if (ids.isEmpty()) return
            val session = target?.session
            val views = if (session != null) remotePanel(context, session) else {
                RemoteViews(context.packageName, R.layout.quick_widget_idle).apply {
                    setOnClickPendingIntent(R.id.widget_open, PendingIntent.getActivity(context, 0,
                        Intent(context, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE))
                }
            }
            manager.updateAppWidget(ids, views)
        }
    }
}
