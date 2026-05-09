/**
 * CueFlow 状态管理
 */
import { CONFIG } from './config.js';

class CueFlowState {
    constructor() {
        this._fontSize = CONFIG.FONT.DEFAULT;
        this._speed = CONFIG.SPEED.DEFAULT;
        this._mirrored = false;
        this._bgColor = 'black';
        this._isPlaying = false;
        this._scrollPosition = 0;
        this._animationId = null;
        this._totalHeight = 0;
        this._controlsTimeout = null;
        this._currentParagraph = 0;
        this._voiceMode = false;
        this._listeners = new Map();
    }
    get fontSize() { return this._fontSize; }
    get speed() { return this._speed; }
    get mirrored() { return this._mirrored; }
    get bgColor() { return this._bgColor; }
    get isPlaying() { return this._isPlaying; }
    get scrollPosition() { return this._scrollPosition; }
    get totalHeight() { return this._totalHeight; }
    get animationId() { return this._animationId; }
    get controlsTimeout() { return this._controlsTimeout; }
    get currentParagraph() { return this._currentParagraph; }
    get voiceMode() { return this._voiceMode; }

    set fontSize(v) { const n = Math.max(CONFIG.FONT.MIN, Math.min(CONFIG.FONT.MAX, v)); if (n !== this._fontSize) { this._fontSize = n; this._notify('fontSizeChanged', n); } }
    set speed(v) { const n = Math.max(CONFIG.SPEED.MIN, Math.min(CONFIG.SPEED.MAX, v)); if (n !== this._speed) { this._speed = n; this._notify('speedChanged', n); } }
    set mirrored(v) { if (v !== this._mirrored) { this._mirrored = v; this._notify('mirrorChanged', v); } }
    set bgColor(v) { if (v !== this._bgColor) { this._bgColor = v; this._notify('bgColorChanged', v); } }
    set isPlaying(v) { if (v !== this._isPlaying) { this._isPlaying = v; this._notify('playStateChanged', v); } }
    set scrollPosition(v) { this._scrollPosition = v; }
    set animationId(v) { this._animationId = v; }
    set totalHeight(v) { this._totalHeight = v; }
    set controlsTimeout(v) { if (this._controlsTimeout) clearTimeout(this._controlsTimeout); this._controlsTimeout = v; }
    set currentParagraph(v) { if (v !== this._currentParagraph) { this._currentParagraph = v; this._notify('paragraphChanged', v); } }
    set voiceMode(v) { this._voiceMode = v; }

    on(event, cb) { if (!this._listeners.has(event)) this._listeners.set(event, []); this._listeners.get(event).push(cb); }
    _notify(event, v) { (this._listeners.get(event) || []).forEach(cb => cb(v)); }
}
export const state = new CueFlowState();
