/**
 * CueFlow UI 控制器
 * 倒计时动画、键盘控制、控制栏自动隐藏
 */

import { CONFIG } from './config.js';

export class UIController {
    constructor(state, prompter, editor, elements) {
        this.state = state;
        this.prompter = prompter;
        this.editor = editor;
        this.el = elements;
    }

    init() {
        this.setupKeyboardControls();
        this.setupPrompterClickHandlers();
    }

    // ========== 倒计时动画 ==========

    /**
     * 3..2..1 呼吸动画，结束后执行回调
     */
    runCountdown() {
        return new Promise(resolve => {
            const overlay = this.el.countdownOverlay;
            const number = this.el.countdownNumber;
            overlay.classList.add('active');

            let count = 3;
            number.textContent = count;

            const tick = () => {
                // 触发缩放动画：移除再添加 .pulse
                number.classList.remove('pulse');
                void number.offsetWidth; // force reflow
                number.classList.add('pulse');

                if (count <= 0) {
                    overlay.classList.remove('active');
                    number.classList.remove('pulse');
                    resolve();
                    return;
                }

                number.textContent = count;
                count--;
                setTimeout(tick, CONFIG.UI.COUNTDOWN_MS);
            };

            tick();
        });
    }

    // ========== 键盘控制 ==========

    setupKeyboardControls() {
        document.addEventListener('keydown', (e) => {
            if (!this.el.prompterMode.classList.contains('active')) return;

            switch (e.code) {
                case 'Space':
                    e.preventDefault();
                    this.prompter.togglePlay();
                    this.resetControlsTimeout();
                    break;
                case 'ArrowUp':
                    e.preventDefault();
                    this.prompter.adjustSpeed(CONFIG.SPEED.STEP);
                    this.resetControlsTimeout();
                    break;
                case 'ArrowDown':
                    e.preventDefault();
                    this.prompter.adjustSpeed(-CONFIG.SPEED.STEP);
                    this.resetControlsTimeout();
                    break;
                case 'KeyR':
                    e.preventDefault();
                    this.prompter.restart();
                    this.resetControlsTimeout();
                    break;
                case 'KeyD':
                    e.preventDefault();
                    if (typeof window.app?.toggleDebugPanel === 'function') {
                        window.app.toggleDebugPanel();
                    }
                    break;
                case 'Escape':
                    e.preventDefault();
                    this.exitPrompter();
                    break;
            }
        });
    }

    // ========== 点击处理 ==========

    setupPrompterClickHandlers() {
        this.el.prompterMode.addEventListener('click', (e) => {
            if (e.target === this.el.prompterMode ||
                e.target === this.el.prompterText) {
                this.resetControlsTimeout();
            }
        });
    }

    // ========== 模式切换 ==========

    async startPrompter(voiceMode = false) {
        if (!this.editor.validate()) return;

        const text = this.editor.getText();
        this.state.voiceMode = voiceMode;

        // 倒计时
        await this.runCountdown();

        // 切换到提词模式
        this.el.editorMode.classList.remove('active');
        this.el.prompterMode.classList.add('active');

        // 语音指示器
        if (this.el.voiceIndicator) {
            this.el.voiceIndicator.classList.toggle('active', voiceMode);
            this.el.voiceIndicator.classList.remove('listening', 'paused', 'error');
            this.el.voiceIndicator.textContent = voiceMode ? '🎙 请求麦克风…' : '🎙';
        }

        this.prompter.init(text);
        this.prompter.updateSpeedIndicator();
        this.resetControlsTimeout();
    }

    exitPrompter() {
        this.prompter.stop();
        this.el.prompterMode.classList.remove('active');
        this.el.editorMode.classList.add('active');
    }

    // ========== 控制栏超时 ==========

    resetControlsTimeout() {
        this.el.controls.classList.remove('hidden');

        this.state.controlsTimeout = setTimeout(() => {
            if (this.state.isPlaying) {
                this.el.controls.classList.add('hidden');
            }
        }, CONFIG.UI.CONTROLS_HIDE_DELAY);
    }
}
