/**
 * CueFlow 手势控制
 * 双击: 暂停/恢复
 * 垂直滑动: 调整速度
 * 单击: 显示控制栏
 */

export class GestureController {
    constructor(element, callbacks) {
        this.element = element;
        this.callbacks = callbacks; // { onDoubleTap, onSwipe, onSingleTap }

        this._lastTap = 0;
        this._tapTimeout = null;
        this._touchStartY = 0;
        this._touchStartTime = 0;

        this._onTouchStart = this._onTouchStart.bind(this);
        this._onTouchEnd = this._onTouchEnd.bind(this);

        element.addEventListener('touchstart', this._onTouchStart, { passive: true });
        element.addEventListener('touchend', this._onTouchEnd, { passive: true });
    }

    _onTouchStart(e) {
        if (e.touches.length !== 1) return;
        this._touchStartY = e.touches[0].clientY;
        this._touchStartTime = Date.now();
    }

    _onTouchEnd(e) {
        const touch = e.changedTouches[0];
        if (!touch) return;

        const dy = touch.clientY - this._touchStartY;
        const dt = Date.now() - this._touchStartTime;

        // 垂直滑动：上滑加速，下滑减速
        if (Math.abs(dy) > 50 && dt < 500) {
            const direction = dy < 0 ? 1 : -1;
            this.callbacks.onSwipe?.(direction * 10);
            return;
        }

        // 点击检测
        const now = Date.now();
        const timeSinceLastTap = now - this._lastTap;

        if (timeSinceLastTap < 300) {
            // 双击
            clearTimeout(this._tapTimeout);
            this._lastTap = 0;
            this.callbacks.onDoubleTap?.();
        } else {
            // 可能是单击 — 等待双击超时
            this._lastTap = now;
            this._tapTimeout = setTimeout(() => {
                this.callbacks.onSingleTap?.();
                this._lastTap = 0;
            }, 300);
        }
    }

    destroy() {
        this.element.removeEventListener('touchstart', this._onTouchStart);
        this.element.removeEventListener('touchend', this._onTouchEnd);
        clearTimeout(this._tapTimeout);
    }
}
