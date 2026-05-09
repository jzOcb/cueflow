/**
 * Voice tracking module for CueFlow/VoicePrompter.
 *
 * Responsibilities:
 * - Stream speech recognition results from Web Speech API.
 * - Match recognized Chinese text to script paragraphs.
 * - Emit forward-only paragraph position updates with confidence.
 * - Manage recognition lifecycle (start/pause/resume/stop/restart).
 * - Detect silence and emit paused/listening state changes.
 */

/** @typedef {'idle' | 'listening' | 'paused' | 'error'} VoiceTrackerState */

/**
 * Common Chinese homophone groups for phonetic normalization.
 * Maps variant characters to a single canonical representative so that
 * STT homophone errors don't break matching.
 */
const HOMOPHONE_MAP = (() => {
    const m = new Map();
    // Only safe, high-frequency STT confusion pairs.
    // Avoid mapping common characters (不, 是, 只, 一, 里) that would cause false matches.
    const groups = [
        ['的', '地得'],         // de particles — very common STT confusion
        ['他', '她它牠'],       // tā pronouns
        ['那', '哪呐'],         // nǎ/nà
        ['作', '做'],           // zuò
        ['座', '坐'],           // zuò
        ['再', '在'],           // zài
        ['象', '像'],           // xiàng
        ['带', '戴'],           // dài
        ['已', '以'],           // yǐ
    ];
    for (const [canon, variants] of groups) {
        for (const ch of variants) {
            m.set(ch, canon);
        }
    }
    return m;
})();

/**
 * Replace characters with their homophone-canonical form.
 *
 * @param {string} text Normalized text (no punctuation).
 * @returns {string} Phonetically canonicalized text.
 */
export function canonicalize(text) {
    let out = '';
    for (const ch of text) {
        out += HOMOPHONE_MAP.get(ch) || ch;
    }
    return out;
}

/**
 * Remove punctuation/noise from recognized or script text.
 *
 * Chinese-focused normalization:
 * - Drops Chinese/English punctuation and whitespace.
 * - Removes common filler words to reduce false mismatches.
 * - Keeps Chinese characters, letters, and numbers.
 *
 * @param {string} text Raw text.
 * @returns {string} Normalized text suitable for matching.
 */
export function normalize(text) {
    if (!text) return '';

    const fillers = /(嗯+|啊+|呃+|哦+|噢+|那个|这个|就是说|就是|然后|你知道|怎么说呢|对吧|对不对|是吧)/g;

    return String(text)
        .toLowerCase()
        .replace(fillers, '')
        .replace(/[\s\u3000]+/g, '')
        .replace(/[，。！？；：、\u201c\u201d\u2018\u2019（）《》〈〉【】『』「」〔〕—…·,.!?;:'”()\[\]{}<>\\/|`~@#$%^&*_+=-]/g, '');
}

/**
 * Normalize and canonicalize text for matching.
 *
 * @param {string} text Raw text.
 * @returns {string} Normalized + phonetically canonicalized.
 */
function normalizeForMatch(text) {
    return canonicalize(normalize(text));
}

/**
 * Build character-level bigrams from text.
 *
 * @param {string} text Normalized text.
 * @returns {string[]} Bigrams.
 */
function toBigrams(text) {
    const out = [];
    for (let i = 0; i < text.length - 1; i += 1) {
        out.push(text.slice(i, i + 2));
    }
    return out;
}

/**
 * Compute Dice coefficient using character bigrams.
 *
 * Similarity range: 0.0 ~ 1.0
 *
 * @param {string} a Text A.
 * @param {string} b Text B.
 * @returns {number} Similarity score.
 */
export function bigramSimilarity(a, b) {
    const na = normalize(a);
    const nb = normalize(b);

    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.length < 2 || nb.length < 2) {
        return na === nb ? 1 : 0;
    }

    const aBigrams = toBigrams(na);
    const bBigrams = toBigrams(nb);

    const counts = new Map();
    for (const gram of aBigrams) {
        counts.set(gram, (counts.get(gram) || 0) + 1);
    }

    let overlap = 0;
    for (const gram of bBigrams) {
        const count = counts.get(gram) || 0;
        if (count > 0) {
            overlap += 1;
            counts.set(gram, count - 1);
        }
    }

    return (2 * overlap) / (aBigrams.length + bBigrams.length);
}

/**
 * Bigram similarity on pre-normalized strings (no re-normalization).
 *
 * @param {string} a Normalized text.
 * @param {string} b Normalized text.
 * @returns {number} Dice coefficient.
 */
function bigramSimilarityDirect(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;

    const aBigrams = toBigrams(a);
    const bBigrams = toBigrams(b);

    const counts = new Map();
    for (const gram of aBigrams) {
        counts.set(gram, (counts.get(gram) || 0) + 1);
    }

    let overlap = 0;
    for (const gram of bBigrams) {
        const count = counts.get(gram) || 0;
        if (count > 0) {
            overlap += 1;
            counts.set(gram, count - 1);
        }
    }

    return (2 * overlap) / (aBigrams.length + bBigrams.length);
}

/**
 * Find the length of the longest common substring between two strings.
 *
 * @param {string} a First string.
 * @param {string} b Second string.
 * @returns {number} Length of longest common substring.
 */
function longestCommonSubstringLen(a, b) {
    const m = a.length;
    const n = b.length;
    if (m === 0 || n === 0) return 0;

    let best = 0;
    let prev = new Uint16Array(n + 1);
    let curr = new Uint16Array(n + 1);

    for (let i = 1; i <= m; i++) {
        for (let j = 1; j <= n; j++) {
            if (a[i - 1] === b[j - 1]) {
                curr[j] = prev[j - 1] + 1;
                if (curr[j] > best) best = curr[j];
            } else {
                curr[j] = 0;
            }
        }
        [prev, curr] = [curr, prev];
        curr.fill(0);
    }

    return best;
}

/**
 * Group short paragraphs with the following paragraph for matching.
 *
 * @param {string[]} paragraphs Script paragraphs.
 * @returns {Array<{ startIndex: number, endIndex: number, text: string, canon: string }>} Match units.
 */
function buildMatchUnits(paragraphs) {
    const units = [];

    for (let i = 0; i < paragraphs.length; i += 1) {
        const current = normalize(paragraphs[i] || '');

        if (current.length < 5 && i < paragraphs.length - 1) {
            const next = normalize(paragraphs[i + 1] || '');
            const merged = current + next;
            units.push({
                startIndex: i,
                endIndex: i + 1,
                text: merged,
                canon: canonicalize(merged),
            });
            i += 1;
            continue;
        }

        units.push({
            startIndex: i,
            endIndex: i,
            text: current,
            canon: canonicalize(current),
        });
    }

    return units;
}

/**
 * Score similarity between recognized text and one target paragraph text.
 *
 * Uses multiple strategies:
 * 1. Sliding window bigram similarity at multiple window sizes (8, 15, 25)
 * 2. Longest common substring ratio
 * 3. Homophone-canonicalized matching for both strategies
 * Returns the best score from all strategies.
 *
 * @param {string} recNorm Normalized recognized text (tail).
 * @param {string} recCanon Canonicalized recognized text (tail).
 * @param {string} targetNorm Normalized paragraph text.
 * @param {string} targetCanon Canonicalized paragraph text.
 * @returns {number} Best similarity score (0..1).
 */
function scoreParagraphMatch(recNorm, recCanon, targetNorm, targetCanon) {
    if (!recNorm || !targetNorm) return 0;
    if (recNorm.length < 2 || targetNorm.length < 2) return 0;

    let best = 0;

    // Strategy 1: Sliding window bigram similarity at multiple window sizes
    const windowSizes = [8, 15, 25];
    for (const ws of windowSizes) {
        const recSlice = recNorm.slice(-ws);
        const recSliceCanon = recCanon.slice(-ws);
        if (recSlice.length < 2) continue;

        if (targetNorm.length <= recSlice.length) {
            const s = Math.max(
                bigramSimilarityDirect(recSlice, targetNorm),
                bigramSimilarityDirect(recSliceCanon, targetCanon),
            );
            if (s > best) best = s;
        } else {
            for (let i = 0; i <= targetNorm.length - recSlice.length; i += 2) {
                const s = Math.max(
                    bigramSimilarityDirect(recSlice, targetNorm.slice(i, i + recSlice.length)),
                    bigramSimilarityDirect(recSliceCanon, targetCanon.slice(i, i + recSlice.length)),
                );
                if (s > best) best = s;
            }
            // Check final window position (step=2 may skip it)
            const lastStart = targetNorm.length - recSlice.length;
            if (lastStart > 0) {
                const s = Math.max(
                    bigramSimilarityDirect(recSlice, targetNorm.slice(lastStart)),
                    bigramSimilarityDirect(recSliceCanon, targetCanon.slice(lastStart)),
                );
                if (s > best) best = s;
            }
        }
    }

    // Strategy 2: Longest common substring ratio
    const subRec = recCanon.slice(-20);
    if (subRec.length >= 3) {
        const lcsLen = longestCommonSubstringLen(subRec, targetCanon);
        const subScore = lcsLen / subRec.length;
        if (subScore > best) best = subScore;
    }

    return best;
}

/**
 * Debug logger for voice tracking. Stores recent match attempts.
 */
export const debugLog = {
    enabled: false,
    transcript: '',
    lastScore: 0,
    matchedIndex: -1,
    /** @type {Array<{time: number, text: string, index: number, score: number}>} */
    recentAttempts: [],

    log(text, index, score) {
        this.transcript = text;
        this.lastScore = score;
        this.matchedIndex = index;
        this.recentAttempts.push({
            time: Date.now(),
            text: text.slice(-30),
            index,
            score: Math.round(score * 1000) / 1000,
        });
        if (this.recentAttempts.length > 5) this.recentAttempts.shift();

        if (this.enabled) {
            console.log(`[VoiceTracker] match: idx=${index} score=${score.toFixed(3)} text=”${text.slice(-30)}”`);
        }
    },

    updateOverlay() {
        if (typeof document === 'undefined') return;
        const panel = document.getElementById('voiceDebugPanel');
        if (!panel || !panel.classList.contains('visible')) return;

        const dbgParagraph = document.getElementById('dbgParagraph');
        if (dbgParagraph) dbgParagraph.textContent = String(this.matchedIndex);

        const dbgConfidence = document.getElementById('dbgConfidence');
        if (dbgConfidence) {
            dbgConfidence.textContent = this.lastScore.toFixed(3);
            dbgConfidence.dataset.level = this.lastScore >= 0.45 ? 'high'
                : this.lastScore >= 0.3 ? 'medium' : 'low';
        }

        const dbgFinal = document.getElementById('dbgFinal');
        if (dbgFinal) dbgFinal.textContent = this.transcript.slice(-60) || '—';

        const dbgInterim = document.getElementById('dbgInterim');
        if (dbgInterim) {
            const last = this.recentAttempts[this.recentAttempts.length - 1];
            dbgInterim.textContent = last ? `¶${last.index} (${last.score}) “${last.text}”` : '—';
        }
    },
};

/**
 * Find the most likely current paragraph index from recognized speech.
 *
 * Constraints:
 * - Forward-only movement: never returns an index lower than lastIndex.
 * - Short paragraphs are grouped with next paragraph for matching.
 * - If confidence is low, keeps current index.
 *
 * @param {string} recognized Latest recognized text (raw).
 * @param {string[]} paragraphs Script paragraphs.
 * @param {number} lastIndex Last confirmed paragraph index.
 * @returns {{ index: number, confidence: number }} Best match.
 */
export function findCurrentParagraph(recognized, paragraphs, lastIndex = 0) {
    if (!Array.isArray(paragraphs) || paragraphs.length === 0) {
        return { index: 0, confidence: 0 };
    }

    const normalizedRec = normalize(recognized);
    const recTail = normalizedRec.slice(-40);
    const recTailCanon = canonicalize(recTail);
    if (recTail.length < 2) {
        return { index: lastIndex, confidence: 0 };
    }

    const safeLast = Math.max(0, Math.min(lastIndex, paragraphs.length - 1));
    const units = buildMatchUnits(paragraphs);

    let bestIndex = safeLast;
    let bestScore = 0;

    for (const unit of units) {
        if (unit.endIndex < safeLast) continue;

        const score = scoreParagraphMatch(recTail, recTailCanon, unit.text, unit.canon);

        // Slight bonus for current/next paragraph to add stability
        const isCurrentOrNext = unit.endIndex >= safeLast && unit.endIndex <= safeLast + 1;
        const adjusted = isCurrentOrNext ? score + 0.03 : score;

        if (adjusted > bestScore) {
            bestScore = adjusted;
            bestIndex = Math.max(safeLast, unit.endIndex);
        }
    }

    debugLog.log(recTail, bestIndex, bestScore);
    debugLog.updateOverlay();

    return { index: bestIndex, confidence: bestScore };
}

/**
 * Voice tracker powered by Web Speech API.
 */
export class VoiceTracker {
    /**
     * @param {Object} [options] Configuration options.
     * @param {(paragraphIndex: number, confidence: number) => void} [options.onPositionUpdate] Called when matched paragraph advances.
     * @param {(state: VoiceTrackerState) => void} [options.onStateChange] Called when internal state changes.
     * @param {(reason: string, detail?: string) => void} [options.onError] Called when recognition reports a user-visible error.
     * @param {string} [options.lang='zh-CN'] Recognition language.
     */
    constructor(options = {}) {
        this._onPositionUpdate = typeof options.onPositionUpdate === 'function'
            ? options.onPositionUpdate
            : () => {};
        this._onStateChange = typeof options.onStateChange === 'function'
            ? options.onStateChange
            : () => {};
        this._onError = typeof options.onError === 'function'
            ? options.onError
            : () => {};
        this._lang = options.lang || 'zh-CN';

        /** @type {VoiceTrackerState} */
        this._state = 'idle';
        /** @type {string[]} */
        this._paragraphs = [];
        this._lastParagraphIndex = 0;
        this._lastSpeechAt = 0;
        this._silenceTimer = null;
        this._recognition = null;
        this._recognizedBuffer = '';
        this._finalTranscript = '';
        this._interimTranscript = '';

        this._maxRestartAttempts = 3;
        this._restartAttempts = 0;
        this._isStopping = false;
        this._manualPause = false;
    }

    /**
     * Check environment requirements for voice tracking.
     * @returns {'ok' | 'no-api' | 'no-https'}
     */
    static checkEnvironment() {
        const hasAPI = typeof globalThis !== 'undefined' &&
            Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
        if (!hasAPI) return 'no-api';

        if (typeof location !== 'undefined') {
            const isSecure = location.protocol === 'https:'
                || location.hostname === 'localhost'
                || location.hostname === '127.0.0.1';
            if (!isSecure) return 'no-https';
        }

        return 'ok';
    }

    /**
     * Whether Web Speech API is available in the current environment.
     *
     * @returns {boolean}
     */
    get supported() {
        return Boolean(this._getSpeechRecognitionCtor());
    }

    /**
     * Current tracker state.
     *
     * @returns {VoiceTrackerState}
     */
    get state() {
        return this._state;
    }

    /**
     * Start voice tracking with script paragraphs.
     *
     * @param {string[]} paragraphs Paragraph texts to track against.
     * @throws {Error} If SpeechRecognition is not supported.
     */
    start(paragraphs) {
        if (!this.supported) {
            throw new Error('Web Speech API is not supported in this browser.');
        }

        if (!Array.isArray(paragraphs)) {
            throw new TypeError('VoiceTracker.start expects an array of paragraph strings.');
        }

        // Ensure a clean recognition instance so delayed events from a previous
        // run cannot trigger restarts for this new start.
        this._teardownRecognition();
        this._clearSilenceTimer();
        this._setState('idle');

        this._paragraphs = paragraphs.map((p) => String(p || ''));
        this._lastParagraphIndex = 0;
        this._lastSpeechAt = Date.now();
        this._recognizedBuffer = '';
        this._finalTranscript = '';
        this._interimTranscript = '';
        this._restartAttempts = 0;

        this._isStopping = false;
        this._manualPause = false;

        this._ensureRecognition();
        this._safeRecognitionStart();
        this._setState('listening');
        this._armSilenceTimer();
    }

    /**
     * Stop voice tracking and reset to idle.
     */
    stop() {
        this._isStopping = true;
        this._manualPause = false;
        this._clearSilenceTimer();
        this._teardownRecognition();
        this._setState('idle');
    }

    /**
     * Pause tracking manually.
     */
    pause() {
        if (this._state !== 'listening') return;

        this._manualPause = true;
        this._isStopping = false;
        this._clearSilenceTimer();
        this._teardownRecognition();
        this._setState('paused');
    }

    /**
     * Resume tracking after manual pause.
     */
    resume() {
        if (!this.supported) {
            throw new Error('Web Speech API is not supported in this browser.');
        }

        if (this._state !== 'paused') return;

        this._manualPause = false;
        this._isStopping = false;
        this._restartAttempts = 0;

        this._ensureRecognition();
        this._safeRecognitionStart();
        this._setState('listening');
        this._armSilenceTimer();
    }

    /**
     * Get SpeechRecognition constructor from current runtime.
     *
     * @returns {typeof SpeechRecognition | typeof webkitSpeechRecognition | null}
     */
    _getSpeechRecognitionCtor() {
        if (typeof globalThis === 'undefined') return null;
        return globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
    }

    /**
     * Ensure recognition instance exists and handlers are wired.
     */
    _ensureRecognition() {
        if (this._recognition) return;

        const Ctor = this._getSpeechRecognitionCtor();
        if (!Ctor) return;

        const recognition = new Ctor();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.lang = this._lang;

        recognition.onresult = (event) => {
            this._handleResult(event);
        };

        recognition.onerror = (event) => {
            if (this._isStopping || this._manualPause || this._state === 'idle') return;

            const nonRestartableErrors = new Set([
                'not-allowed',
                'service-not-allowed',
                'audio-capture',
                'language-not-supported',
            ]);

            if (event && nonRestartableErrors.has(event.error)) {
                this._setState('error');
                this._onError(event.error, event.message || '');
                return;
            }

            this._setState('error');
            if (event && event.error) {
                this._onError(event.error, event.message || '');
            }
            this._attemptRestart();
        };

        recognition.onend = () => {
            if (this._isStopping || this._manualPause || this._state === 'idle') return;
            this._attemptRestart();
        };

        this._recognition = recognition;
    }

    /**
     * Disconnect and stop active recognition instance.
     */
    _teardownRecognition() {
        if (!this._recognition) return;

        const rec = this._recognition;
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;

        try {
            rec.stop();
        } catch (_) {
            // Ignore stop errors from inconsistent browser state.
        }

        this._recognition = null;
    }

    /**
     * Start recognition safely.
     */
    _safeRecognitionStart() {
        if (!this._recognition) return;

        try {
            this._recognition.start();
        } catch (_) {
            // start() can throw if called too quickly after onend.
            this._attemptRestart();
        }
    }

    /**
     * Process recognition result event.
     *
     * @param {SpeechRecognitionEvent} event Web Speech result event.
     */
    _handleResult(event) {
        let finalChunk = '';
        let interimChunk = '';

        for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const result = event.results[i];
            if (result && result[0] && result[0].transcript) {
                if (result.isFinal) {
                    finalChunk += result[0].transcript;
                } else {
                    interimChunk += result[0].transcript;
                }
            }
        }

        const cleanFinal = String(finalChunk || '').trim();
        const cleanInterim = String(interimChunk || '').trim();
        if (!cleanFinal && !cleanInterim) return;

        this._restartAttempts = 0;
        this._lastSpeechAt = Date.now();

        if (this._state === 'paused' && !this._manualPause) {
            this._setState('listening');
        }

        this._armSilenceTimer();

        if (cleanFinal) {
            this._finalTranscript = `${this._finalTranscript}${cleanFinal}`.slice(-240);
        }
        this._interimTranscript = cleanInterim;
        this._recognizedBuffer = `${this._finalTranscript}${this._interimTranscript}`.slice(-240);

        const { index, confidence } = findCurrentParagraph(
            this._recognizedBuffer,
            this._paragraphs,
            this._lastParagraphIndex
        );

        if (debugLog.enabled) {
            console.log(`[VoiceTracker] result: final="${cleanFinal}" interim="${cleanInterim}" buf="${this._recognizedBuffer.slice(-40)}"`);
        }

        if (confidence > 0.25 && index > this._lastParagraphIndex) {
            this._lastParagraphIndex = index;
            this._onPositionUpdate(index, confidence);
        }
    }

    /**
     * Schedule silence detection.
     */
    _armSilenceTimer() {
        this._clearSilenceTimer();

        this._silenceTimer = setTimeout(() => {
            if (this._state === 'listening' && Date.now() - this._lastSpeechAt > 2000) {
                this._setState('paused');
            }
        }, 2000);
    }

    /**
     * Clear silence timer.
     */
    _clearSilenceTimer() {
        if (!this._silenceTimer) return;
        clearTimeout(this._silenceTimer);
        this._silenceTimer = null;
    }

    /**
     * Try restarting recognition after unexpected end/error.
     */
    _attemptRestart() {
        if (this._restartAttempts >= this._maxRestartAttempts) {
            this._setState('error');
            return;
        }

        this._restartAttempts += 1;

        setTimeout(() => {
            if (this._isStopping || this._manualPause || this._state === 'idle') return;
            this._ensureRecognition();
            this._safeRecognitionStart();
            if (this._state !== 'paused') {
                this._setState('listening');
            }
            this._armSilenceTimer();
        }, 250);
    }

    /**
     * Update state and emit callback only when changed.
     *
     * @param {VoiceTrackerState} nextState
     */
    _setState(nextState) {
        if (this._state === nextState) return;
        this._state = nextState;
        this._onStateChange(nextState);
    }
}

/**
 * Quick test:
 * node --experimental-vm-modules js/voice-tracker.js
 *
 * Tests pure text utilities and matching logic.
 */
function runSelfTest() {
    const cases = [
        // Normalize
        {
            name: 'normalize strips punctuation and fillers',
            ok: normalize('嗯，啊，就是今天。') === '今天',
        },
        {
            name: 'normalize keeps Chinese core text',
            ok: normalize('你好，世界！') === '你好世界',
        },
        {
            name: 'normalize strips extra fillers',
            ok: normalize('哦，对吧，是吧，好的') === '好的',
        },
        // Bigram similarity
        {
            name: 'bigram identical => 1',
            ok: Math.abs(bigramSimilarity('我们今天去拍视频', '我们今天去拍视频') - 1) < 1e-9,
        },
        {
            name: 'bigram unrelated is low',
            ok: bigramSimilarity('天气很好', '完全不同') < 0.2,
        },
        // Canonicalize - homophones
        {
            name: 'canonicalize maps 的/地/得',
            ok: canonicalize('地得的') === '的的的',
        },
        {
            name: 'canonicalize maps 他/她/它',
            ok: canonicalize('他她它') === '他他他',
        },
        // findCurrentParagraph - basic
        {
            name: 'findCurrentParagraph matches correct paragraph',
            ok: (() => {
                const paragraphs = [
                    '大家好欢迎来到我的频道',
                    '今天我要跟大家分享一个超级实用的技巧',
                    '首先我们来看一下为什么提词器这么重要',
                ];
                const { index } = findCurrentParagraph('今天我要跟大家分享一个超级实用的技巧', paragraphs, 0);
                return index === 1;
            })(),
        },
        // findCurrentParagraph - homophone confusion
        {
            name: 'findCurrentParagraph handles 的/地/得 confusion',
            ok: (() => {
                const paragraphs = [
                    '大家好',
                    '你只需要把台词提前写好然后跟着屏幕上的文字自然地念出来就行了',
                    '关键是要保持眼神自然',
                ];
                // STT might return 得 instead of 地
                const { index } = findCurrentParagraph(
                    '跟着屏幕上得文字自然得念出来',
                    paragraphs, 0
                );
                return index === 1;
            })(),
        },
        // findCurrentParagraph - partial/fragmented recognition
        {
            name: 'findCurrentParagraph matches partial utterance',
            ok: (() => {
                const paragraphs = [
                    '大家好欢迎来到我的频道',
                    '今天我要跟大家分享一个超级实用的技巧学会了之后你的视频质量会提升一个档次',
                    '首先我们来看一下为什么提词器这么重要',
                ];
                const { index, confidence } = findCurrentParagraph('分享一个超级', paragraphs, 0);
                return index === 1 && confidence > 0.2;
            })(),
        },
        // findCurrentParagraph - short fragmented STT
        {
            name: 'findCurrentParagraph handles short fragment',
            ok: (() => {
                const paragraphs = [
                    '大家好',
                    '今天我要跟大家分享一个超级实用的技巧',
                    '首先我们来看一下',
                ];
                const { index, confidence } = findCurrentParagraph('首先我们来看', paragraphs, 1);
                return index === 2 && confidence > 0.2;
            })(),
        },
        // Forward-only constraint
        {
            name: 'findCurrentParagraph respects forward-only',
            ok: (() => {
                const paragraphs = [
                    '大家好欢迎',
                    '今天分享技巧',
                    '首先来看一下',
                ];
                const { index } = findCurrentParagraph('大家好欢迎', paragraphs, 2);
                return index === 2; // should not go back to 0
            })(),
        },
    ];

    let passed = 0;
    let failed = 0;
    for (const c of cases) {
        if (c.ok) {
            passed++;
        } else {
            failed++;
            console.error(`FAIL: ${c.name}`);
        }
    }

    if (failed > 0) {
        console.error(`voice-tracker self-test: ${passed} passed, ${failed} FAILED`);
        process.exitCode = 1;
        return;
    }

    console.log(`voice-tracker self-test passed (${cases.length} cases)`);
}

const isNodeDirectRun =
    typeof process !== 'undefined' &&
    Array.isArray(process.argv) &&
    process.argv[1] &&
    (() => {
        try {
            return import.meta.url === new URL(`file://${process.argv[1]}`).href;
        } catch (_) {
            return false;
        }
    })();

if (isNodeDirectRun) {
    runSelfTest();
}
