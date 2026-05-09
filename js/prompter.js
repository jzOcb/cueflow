/**
 * CueFlow 提词器核心
 * 段落感知渲染、滚动动画、进度跟踪
 */

import { CONFIG } from './config.js';

export class Prompter {
    constructor(state, elements) {
        this.state = state;
        this.elements = elements; // { prompterText, progressBar, speedIndicator, playBtn, controls }
        this.paragraphs = [];
        this.paraElements = [];
        this._scrollAnimId = null;
    }

    /** Expose paragraph texts for VoiceTracker */
    get paragraphTexts() {
        return this.paragraphs;
    }

    /**
     * 初始化提词模式：解析段落、渲染 DOM、设置初始位置
     */
    init(text) {
        this.paragraphs = text.split('\n').filter(line => line.trim());

        const container = this.elements.prompterText;
        container.innerHTML = '';
        this.paraElements = this.paragraphs.map(para => {
            const div = document.createElement('div');
            div.className = 'para';
            div.textContent = para;
            container.appendChild(div);
            return div;
        });

        container.style.fontSize = this.state.fontSize + 'px';
        container.classList.toggle('mirrored', this.state.mirrored);

        this.state.scrollPosition = 0;
        this.state.currentParagraph = 0;
        this._applyScroll();

        setTimeout(() => {
            this.state.totalHeight = container.offsetHeight + window.innerHeight;
            this.highlightParagraph(0);
            if (!this.state.voiceMode) {
                this.play();
            }
        }, 100);
    }

    /**
     * 仅更新段落高亮 CSS 类（不滚动）
     */
    highlightParagraph(index) {
        index = Math.max(0, Math.min(index, this.paraElements.length - 1));

        this.paraElements.forEach((el, i) => {
            el.classList.remove('para-prev', 'para-current', 'para-next', 'para-far');
            if (i < index - 1) el.classList.add('para-far');
            else if (i === index - 1) el.classList.add('para-prev');
            else if (i === index) el.classList.add('para-current');
            else if (i === index + 1) el.classList.add('para-next');
            else el.classList.add('para-far');
        });

        this.state.currentParagraph = index;
        this.updateProgress();
    }

    /**
     * 跳转到指定段落（高亮 + 平滑滚动）
     * 供 VoiceTracker 调用
     */
    goToParagraph(index) {
        index = Math.max(0, Math.min(index, this.paraElements.length - 1));
        this.highlightParagraph(index);

        const el = this.paraElements[index];
        if (!el) return;

        const targetScroll = Math.max(0, el.offsetTop - window.innerHeight * CONFIG.LAYOUT.HIGHLIGHT_POSITION);
        this._animateScrollTo(targetScroll);
    }

    /**
     * 平滑滚动到目标位置（ease-out）
     */
    _animateScrollTo(target) {
        if (this._scrollAnimId) cancelAnimationFrame(this._scrollAnimId);

        const step = () => {
            const diff = target - this.state.scrollPosition;
            if (Math.abs(diff) < 1) {
                this.state.scrollPosition = target;
                this._applyScroll();
                this._scrollAnimId = null;
                return;
            }
            this.state.scrollPosition += diff * 0.15;
            this._applyScroll();
            this._scrollAnimId = requestAnimationFrame(step);
        };
        step();
    }

    /**
     * 将 scrollPosition 应用到 DOM
     */
    _applyScroll() {
        this.elements.prompterText.style.top =
            (window.innerHeight * CONFIG.LAYOUT.HIGHLIGHT_POSITION - this.state.scrollPosition) + 'px';
    }

    // ========== 自动滚动（非语音模式） ==========

    animate = () => {
        if (!this.state.isPlaying) return;

        const pixelsPerFrame = CONFIG.SPEED.MIN_PX +
            (this.state.speed / 100) * (CONFIG.SPEED.MAX_PX - CONFIG.SPEED.MIN_PX);

        this.state.scrollPosition += pixelsPerFrame;
        this._applyScroll();

        this._updateCurrentFromScroll();
        this.updateProgress();

        if (this.shouldStop()) {
            this.pause();
            return;
        }

        this.state.animationId = requestAnimationFrame(this.animate);
    }

    /**
     * 根据滚动位置推断当前段落
     */
    _updateCurrentFromScroll() {
        for (let i = this.paraElements.length - 1; i >= 0; i--) {
            if (this.paraElements[i].offsetTop <= this.state.scrollPosition) {
                if (i !== this.state.currentParagraph) {
                    this.highlightParagraph(i);
                }
                return;
            }
        }
        if (this.state.currentParagraph !== 0) {
            this.highlightParagraph(0);
        }
    }

    /**
     * 更新进度条
     */
    updateProgress() {
        const total = this.paraElements.length;
        const progress = total > 1
            ? Math.min(100, (this.state.currentParagraph / (total - 1)) * 100)
            : 100;
        this.elements.progressBar.style.width = progress + '%';
    }

    shouldStop() {
        return this.state.scrollPosition >=
            this.state.totalHeight - window.innerHeight * CONFIG.LAYOUT.END_THRESHOLD;
    }

    // ========== 播放控制 ==========

    play() {
        if (this.state.isPlaying) return;
        this.state.isPlaying = true;
        this.elements.playBtn.textContent = '⏸';
        this.elements.playBtn.classList.remove('paused');
        this.animate();
    }

    pause() {
        if (!this.state.isPlaying) return;
        this.state.isPlaying = false;
        this.elements.playBtn.textContent = '▶';
        this.elements.playBtn.classList.add('paused');
        if (this.state.animationId) {
            cancelAnimationFrame(this.state.animationId);
        }
    }

    togglePlay() {
        if (this.state.isPlaying) this.pause();
        else this.play();
    }

    restart() {
        this.state.scrollPosition = 0;
        this._applyScroll();
        this.highlightParagraph(0);
        if (!this.state.isPlaying) this.play();
    }

    adjustSpeed(delta) {
        this.state.speed = this.state.speed + delta;
        this.updateSpeedIndicator();
    }

    updateSpeedIndicator() {
        this.elements.speedIndicator.textContent = '速度: ' + this.state.speed;
    }

    stop() {
        this.pause();
        if (this._scrollAnimId) {
            cancelAnimationFrame(this._scrollAnimId);
            this._scrollAnimId = null;
        }
        if (this.state.animationId) {
            cancelAnimationFrame(this.state.animationId);
            this.state.animationId = null;
        }
    }
}
