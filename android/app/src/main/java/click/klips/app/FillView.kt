package click.klips.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.DecelerateInterpolator

/** Fills from the bottom to the real percentage, like the KLIPS button on the computer. */
class FillView(context: Context, attrs: AttributeSet?) : View(context, attrs) {
    private val paint = Paint()
    private var shown = 0f
    private var animator: ValueAnimator? = null

    var progress = 0
        private set

    fun set(value: Int, animate: Boolean = true) {
        progress = value.coerceIn(0, 100)
        animator?.cancel()
        if (!animate) { shown = progress.toFloat(); invalidate(); return }
        animator = ValueAnimator.ofFloat(shown, progress.toFloat()).apply {
            duration = 450
            interpolator = DecelerateInterpolator()
            addUpdateListener { shown = it.animatedValue as Float; invalidate() }
            start()
        }
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        paint.shader = LinearGradient(0f, 0f, 0f, h.toFloat(), 0xFF9C3F82.toInt(), 0xFF4A1458.toInt(), Shader.TileMode.CLAMP)
    }

    override fun onDraw(canvas: Canvas) {
        canvas.drawRect(0f, height * (1 - shown / 100f), width.toFloat(), height.toFloat(), paint)
    }
}
