/**
 * CueFlow 编辑器模块
 * 编辑模式的 UI 逻辑
 */

import { CONFIG } from './config.js';

export class Editor {
    constructor(state, elements) {
        this.state = state;
        this.elements = elements; // { fontSizeDisplay, speedDisplay, mirrorToggle, scriptText }
    }

    init() {
        this.loadDraft();
        this.updateDisplays();
        this.elements.scriptText.addEventListener('input', () => this.saveDraft());
    }

    toggleMirror() {
        this.state.mirrored = !this.state.mirrored;
        this.updateDisplays();
    }

    getText() {
        return this.elements.scriptText.value.trim();
    }

    updateDisplays() {
        this.elements.fontSizeDisplay.textContent = this.state.fontSize;
        const label = CONFIG.SPEED.PRESET_LABELS[this.state.speed];
        this.elements.speedDisplay.textContent = label || this.state.speed;
        this.elements.mirrorToggle.textContent = '🪞 ' + (this.state.mirrored ? '开' : '关');
        this.elements.mirrorToggle.classList.toggle('active', this.state.mirrored);
    }

    saveDraft() {
        localStorage.setItem(CONFIG.STORAGE.DRAFT_KEY, this.elements.scriptText.value);
    }

    loadDraft() {
        const saved = localStorage.getItem(CONFIG.STORAGE.DRAFT_KEY);
        if (saved) this.elements.scriptText.value = saved;
    }

    validate() {
        if (!this.getText()) {
            alert('请先输入台词！');
            return false;
        }
        return true;
    }
}
