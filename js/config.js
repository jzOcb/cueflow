/**
 * CueFlow 配置常量
 */
export const CONFIG = {
    FONT: { DEFAULT: 48, MIN: 24, MAX: 96, STEP: 8, SIZES: [32, 40, 48, 56, 64, 72] },
    SPEED: {
        DEFAULT: 50, MIN: 10, MAX: 100, STEP: 10,
        MIN_PX: 0.3, MAX_PX: 3,
        PRESETS: { SLOW: 25, MEDIUM: 50, FAST: 75 },
        PRESET_LABELS: { 25: '慢速', 50: '中速', 75: '快速' },
    },
    LAYOUT: { HIGHLIGHT_POSITION: 0.35, LINE_MARGIN: '0.8em', END_THRESHOLD: 0.5, PROGRESS_UPDATE_INTERVAL: 0.1 },
    UI: { CONTROLS_HIDE_DELAY: 3000, COUNTDOWN_MS: 800 },
    STORAGE: { DRAFT_KEY: 'cueflow_draft' },
};
