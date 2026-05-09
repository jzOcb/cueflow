/**
 * CueFlow 应用入口
 * 初始化模块，绑定全局方法
 */

import { CONFIG } from './config.js';
import { state } from './state.js';
import { Prompter } from './prompter.js';
import { Editor } from './editor.js';
import { UIController } from './ui.js';
import { VoiceTracker, debugLog } from './voice-tracker.js';
import { GestureController } from './gesture.js';

class CueFlowApp {
    constructor() {
        this.state = state;
        this.prompter = null;
        this.editor = null;
        this.ui = null;
        this.voiceTracker = null;
        this.gesture = null;

        this._fontSizeIndex = CONFIG.FONT.SIZES.indexOf(CONFIG.FONT.DEFAULT);
        if (this._fontSizeIndex < 0) this._fontSizeIndex = 2;

        this._speedPresets = Object.values(CONFIG.SPEED.PRESETS);
        this._speedIndex = this._speedPresets.indexOf(CONFIG.SPEED.DEFAULT);
        if (this._speedIndex < 0) this._speedIndex = 1;
    }

    init() {
        const editorElements = {
            fontSizeDisplay: document.getElementById('fontSizeDisplay'),
            speedDisplay: document.getElementById('speedDisplay'),
            mirrorToggle: document.getElementById('mirrorToggle'),
            scriptText: document.getElementById('scriptText'),
        };

        const prompterElements = {
            prompterText: document.getElementById('prompterText'),
            progressBar: document.getElementById('progressBar'),
            speedIndicator: document.getElementById('speedIndicator'),
            playBtn: document.getElementById('playBtn'),
            controls: document.getElementById('controls'),
        };

        const uiElements = {
            editorMode: document.getElementById('editorMode'),
            prompterMode: document.getElementById('prompterMode'),
            controls: document.getElementById('controls'),
            prompterText: document.getElementById('prompterText'),
            countdownOverlay: document.getElementById('countdownOverlay'),
            countdownNumber: document.getElementById('countdownNumber'),
            voiceIndicator: document.getElementById('voiceIndicator'),
        };

        this.prompter = new Prompter(this.state, prompterElements);
        this.editor = new Editor(this.state, editorElements);
        this.ui = new UIController(this.state, this.prompter, this.editor, uiElements);

        this.editor.init();
        this.ui.init();

        // 手势控制
        this.gesture = new GestureController(document.getElementById('prompterMode'), {
            onDoubleTap: () => this.togglePlay(),
            onSwipe: (delta) => this.adjustSpeed(delta),
            onSingleTap: () => this.ui.resetControlsTimeout(),
        });
    }

    // ========== 语音模式 ==========

    startVoiceMode() {
        this._hideVoiceError();
        const envCheck = VoiceTracker.checkEnvironment();
        if (envCheck !== 'ok') {
            this._showVoiceError(envCheck === 'no-api' ? 'not-supported' : 'not-https');
            return;
        }

        if (this.voiceTracker) {
            this.voiceTracker.stop();
        }

        this.voiceTracker = new VoiceTracker({
            onPositionUpdate: (index, confidence) => {
                this.prompter.goToParagraph(index);
                this._updateDebugPanel({ index, confidence });
            },
            onStateChange: (voiceState) => {
                const indicator = document.getElementById('voiceIndicator');
                if (indicator) {
                    indicator.classList.toggle('listening', voiceState === 'listening');
                    indicator.classList.toggle('paused', voiceState === 'paused');
                    indicator.classList.toggle('error', voiceState === 'error');
                    const labels = {
                        idle: '🎙 声音定位待机',
                        listening: '🎙 正在定位',
                        paused: '🎙 等你说话',
                        error: '🎙 定位异常',
                    };
                    indicator.textContent = labels[voiceState] || '🎙 声音定位';
                }
                this._updateDebugPanel({ state: voiceState });
            },
            onError: (reason, detail) => {
                this._showVoiceError(reason, detail);
            },
        });

        this.ui.startPrompter(true).then(() => {
            try {
                this.voiceTracker.start(this.prompter.paragraphTexts);
            } catch (err) {
                this._showVoiceError('start-error', err.message);
            }
        });
    }

    // ========== 字体循环 ==========

    cycleFontSize() {
        this._fontSizeIndex = (this._fontSizeIndex + 1) % CONFIG.FONT.SIZES.length;
        this.state.fontSize = CONFIG.FONT.SIZES[this._fontSizeIndex];
        this.editor.updateDisplays();
    }

    // ========== 速度循环 ==========

    cycleSpeed() {
        this._speedIndex = (this._speedIndex + 1) % this._speedPresets.length;
        this.state.speed = this._speedPresets[this._speedIndex];
        this.editor.updateDisplays();
    }

    // ========== HTML onclick 方法 ==========

    toggleMirror() {
        this.editor.toggleMirror();
    }

    startPrompter() {
        this.ui.startPrompter(false);
    }

    togglePlay() {
        this.prompter.togglePlay();
        this.ui.resetControlsTimeout();
    }

    adjustSpeed(delta) {
        if (document.getElementById('prompterMode').classList.contains('active')) {
            this.prompter.adjustSpeed(delta);
            this.ui.resetControlsTimeout();
        } else {
            this.editor.adjustSpeed?.(delta);
        }
    }

    restart() {
        this.prompter.restart();
        this.ui.resetControlsTimeout();
    }

    exitPrompter() {
        if (this.voiceTracker) {
            this.voiceTracker.stop();
            this.voiceTracker = null;
        }
        this._hideDebugPanel();
        this.ui.exitPrompter();
    }

    // ========== Debug & Error UI ==========

    toggleDebugPanel() {
        const panel = document.getElementById('voiceDebugPanel');
        if (!panel) return;
        const isVisible = panel.classList.toggle('visible');
        panel.setAttribute('aria-hidden', String(!isVisible));
        debugLog.enabled = isVisible;
    }

    _hideDebugPanel() {
        const panel = document.getElementById('voiceDebugPanel');
        if (panel) {
            panel.classList.remove('visible');
            panel.setAttribute('aria-hidden', 'true');
        }
        debugLog.enabled = false;
    }

    _updateDebugPanel(info) {
        const panel = document.getElementById('voiceDebugPanel');
        if (!panel || !panel.classList.contains('visible')) return;

        if (info.state != null) {
            const el = document.getElementById('dbgState');
            if (el) { el.textContent = info.state; el.dataset.state = info.state; }
        }
        if (info.index != null) {
            const el = document.getElementById('dbgParagraph');
            if (el) el.textContent = `${info.index + 1} / ${this.prompter.paragraphs.length}`;
        }
        if (info.confidence != null) {
            const el = document.getElementById('dbgConfidence');
            if (el) {
                el.textContent = info.confidence.toFixed(3);
                el.dataset.level = info.confidence >= 0.45 ? 'high'
                    : info.confidence >= 0.3 ? 'medium' : 'low';
            }
        }

        // Also show transcript from debugLog
        const dbgFinal = document.getElementById('dbgFinal');
        if (dbgFinal) dbgFinal.textContent = debugLog.transcript.slice(-60) || '—';
        const dbgInterim = document.getElementById('dbgInterim');
        if (dbgInterim) {
            const last = debugLog.recentAttempts[debugLog.recentAttempts.length - 1];
            dbgInterim.textContent = last ? `¶${last.index} (${last.score}) "${last.text}"` : '—';
        }
    }

    _showVoiceError(reason, detail = '') {
        const messages = {
            'not-supported': '您的浏览器不支持语音识别。请用 Chrome / Edge 打开；如果是在 Telegram/微信内置浏览器，请点右上角用系统浏览器打开。',
            'not-https': '语音识别需要 HTTPS 连接。请通过 https:// 或 localhost 访问。',
            'start-error': `语音识别启动失败：${detail}`,
            'not-allowed': '麦克风权限被拒绝。请在浏览器设置中允许麦克风访问。',
            'service-not-allowed': '浏览器阻止了语音识别服务。请用 Chrome / Edge 打开，并允许麦克风权限。',
            'audio-capture': '没有检测到可用麦克风。请检查麦克风权限或设备输入。',
            'language-not-supported': '当前浏览器不支持中文语音识别。请用 Chrome / Edge 打开。',
            'network': '语音识别网络服务暂时不可用。请检查网络，或稍后重试。',
            'no-speech': '暂时没有识别到声音。请靠近麦克风说话，声音定位会继续监听。',
        };
        const banner = document.getElementById('voiceErrorBanner');
        if (!banner) return;
        banner.textContent = messages[reason] || `语音识别错误：${reason}`;
        banner.classList.add('visible');
        clearTimeout(this._bannerTimeout);
        const sticky = ['not-supported', 'not-https', 'not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(reason);
        if (!sticky) {
            this._bannerTimeout = setTimeout(() => banner.classList.remove('visible'), 5000);
        }
    }

    _hideVoiceError() {
        const banner = document.getElementById('voiceErrorBanner');
        if (banner) banner.classList.remove('visible');
        clearTimeout(this._bannerTimeout);
    }
}

// 启动
const app = new CueFlowApp();
app.init();
window.app = app;
