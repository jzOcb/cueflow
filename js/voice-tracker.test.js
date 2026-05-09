/**
 * Voice tracker tests — run with: node js/voice-tracker.test.js
 */

import { normalize, bigramSimilarity, findCurrentParagraph, canonicalize } from './voice-tracker.js';

let passed = 0;
let failed = 0;

function assert(name, condition) {
    const ok = typeof condition === 'function' ? condition() : condition;
    if (ok) {
        console.log(`  PASS  ${name}`);
        passed++;
    } else {
        console.error(`  FAIL  ${name}`);
        failed++;
    }
}

function section(title) {
    console.log(`\n--- ${title} ---`);
}

// ========== normalize() ==========

section('normalize: basic stripping');
assert('strips Chinese punctuation', normalize('你好，世界！') === '你好世界');
assert('strips English punctuation', normalize('Hello, world!') === 'helloworld');
assert('strips whitespace and ideographic space', normalize('  你  好 ') === '你好');
assert('strips fillers: 嗯啊就是', normalize('嗯，啊，就是今天。') === '今天');
assert('strips fillers: 那个 然后', normalize('那个你好然后再见') === '你好再见');
assert('strips filler: 你知道', normalize('你知道吗今天天气很好') === '吗今天天气很好');
assert('keeps numbers', normalize('第3集') === '第3集');
assert('keeps letters in mixed text', normalize('AI技术') === 'ai技术');
assert('empty string returns empty', normalize('') === '');
assert('null/undefined safe', normalize(null) === '' && normalize(undefined) === '');
assert('strips ellipsis and em-dash', normalize('我——真的…很好') === '我真的很好');

// ========== canonicalize() ==========

section('canonicalize: homophone mapping');
assert('maps 她/它 → 他', canonicalize('他她它') === '他他他');
assert('maps 地/得 → 的', canonicalize('的地得') === '的的的');
assert('maps 在 → 再', canonicalize('在') === '再');
assert('maps 做 → 作', canonicalize('做') === '作');
assert('preserves unmapped chars', canonicalize('你好') === '你好');
assert('empty string', canonicalize('') === '');
assert('mixed mapped and unmapped', canonicalize('她在做作业') === '他再作作业');

// ========== bigramSimilarity() ==========

section('bigramSimilarity: identity and basics');
assert('identical strings => 1.0',
    Math.abs(bigramSimilarity('我们今天去拍视频', '我们今天去拍视频') - 1) < 1e-9);
assert('empty both => 0', bigramSimilarity('', '') === 0);
assert('one empty => 0', bigramSimilarity('你好', '') === 0);
assert('unrelated text is low', bigramSimilarity('天气很好', '完全不同') < 0.2);
assert('single char identical => 1', bigramSimilarity('好', '好') === 1);
assert('single char different => 0', bigramSimilarity('好', '坏') === 0);
assert('two chars identical => 1', bigramSimilarity('你好', '你好') === 1);
assert('substring scores > 0', bigramSimilarity('今天天气很好真的很好', '今天天气') > 0.3);

section('bigramSimilarity: homophone-like substitution');
assert('他->她 one char diff on 5-char string scores > 0.5',
    bigramSimilarity('他今天来了', '她今天来了') > 0.5);
assert('在->再 substitution scores > 0.5',
    bigramSimilarity('他再一次来了', '他在一次来了') > 0.5);

// ========== findCurrentParagraph() ==========

section('findCurrentParagraph: empty/degenerate cases');
assert('empty paragraphs => index 0, confidence 0', () => {
    const r = findCurrentParagraph('你好', [], 0);
    return r.index === 0 && r.confidence === 0;
});
assert('very short recognized => stays at lastIndex', () => {
    const r = findCurrentParagraph('你', ['今天天气很好', '我们出去走走'], 1);
    return r.index === 1;
});

const paras = [
    '大家好欢迎来到我的频道',
    '今天我要跟大家分享一个超级实用的技巧学会了之后你的视频质量会提升一个档次',
    '首先我们来看一下为什么提词器这么重要很多新手拍视频的时候总是会忘词卡壳或者眼神飘忽不定',
    '有了提词器之后你只需要把台词提前写好然后跟着屏幕上的文字自然地念出来就行了',
    '关键是要保持眼神自然不要让观众看出来你在看提词器',
    '好了现在你可以试试调整滚动速度找到最适合你语速的节奏记得点赞关注哦',
];

section('findCurrentParagraph: basic matching');
assert('matches first paragraph from its text', () => {
    const r = findCurrentParagraph('大家好欢迎来到我的频道', paras, 0);
    return r.index === 0 && r.confidence > 0.5;
});
assert('matches second paragraph', () => {
    const r = findCurrentParagraph('今天我要跟大家分享超级实用的技巧', paras, 0);
    return r.index >= 1 && r.confidence > 0.3;
});
assert('forward-only: does not go back below lastIndex', () => {
    const r = findCurrentParagraph('大家好欢迎来到我的频道', paras, 2);
    return r.index >= 2;
});

section('findCurrentParagraph: fragmented interim results');
assert('fragment of paragraph still matches', () => {
    const r = findCurrentParagraph('台词提前写好', paras, 0);
    return r.confidence > 0.2;
});
assert('punctuation-only input => stays at lastIndex', () => {
    const r = findCurrentParagraph('，。', paras, 2);
    return r.index === 2;
});

section('findCurrentParagraph: homophone substitution');
assert('她→他 substitution still matches', () => {
    const scriptParas = ['他今天来参加活动了', '明天我们再见面吧'];
    const r = findCurrentParagraph('她今天来参加活动了', scriptParas, 0);
    return r.index === 0 && r.confidence > 0.4;
});
assert('做→作 substitution still matches', () => {
    const scriptParas = ['这件事我来做好了不用你操心', '下一步我们继续推进'];
    const r = findCurrentParagraph('这件事我来作好了不用你操心', scriptParas, 0);
    return r.index === 0 && r.confidence > 0.4;
});

section('findCurrentParagraph: short paragraphs');
const shortParas = ['好', '今天', '我们出去玩耍好不好大家一起去吧', '天气很好适合出行'];
assert('short para merges with next, still matches', () => {
    const r = findCurrentParagraph('我们出去玩耍好不好', shortParas, 0);
    return r.index >= 2;
});

section('findCurrentParagraph: multi-paragraph advancement');
assert('can advance multiple paragraphs when text clearly matches later para', () => {
    const r = findCurrentParagraph('关键是要保持眼神自然不要让观众看出来', paras, 0);
    return r.index >= 4 && r.confidence > 0.3;
});

section('findCurrentParagraph: window size edge cases');
assert('long paragraph matches with tail window', () => {
    const longPara = ['今天天气真的非常好所以我们决定出去走走感受一下大自然的美好风光'];
    const r = findCurrentParagraph(
        '今天天气真的非常好所以我们决定出去走走感受一下大自然的美好风光',
        longPara, 0
    );
    return r.confidence > 0.3;
});
assert('recognized with fillers still matches after normalization', () => {
    const target = ['今天天气很好我们出去走走'];
    const r = findCurrentParagraph('嗯啊那个今天天气很好我们出去走走', target, 0);
    return r.confidence > 0.3;
});

// ========== Summary ==========

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
