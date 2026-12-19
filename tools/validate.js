// =============================================================
// 문제·놀이 데이터 검증 도구 — questions.js / games-offline.js 수정 후 반드시 실행하세요:
//   node tools/validate.js
// 검사 항목:
//   1) 초성퀴즈: q가 정답 a의 실제 초성과 일치하는지 (괄호 병기 제외)
//   2) 네글자퀴즈: q/a가 각각 2글자인지
//   3) 카테고리 내부 중복 문제
//   4) 카테고리 문제 수가 라운드 상한(ROUND_CAP)보다 적지 않은지 — 성인·아동 버전 각각
//   5) 문제 버전 표시(only)가 "adult" 또는 "kid" 인지, 아동 버전 문제 수가 성인의 85% 이상인지
//   6) 같은 게임의 다른 주제에 같은 문제가 또 있는지, 초성 힌트에 정답이 그대로 들어 있는지
// 자세한 주제별 표:  node tools/validate.js --detail
// =============================================================
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'questions.js'), 'utf8');
const window = {};
eval(src);
const DB = window.GAME_DB;
if (!DB) { console.error('오류: questions.js에서 GAME_DB를 찾지 못했습니다.'); process.exit(1); }

// index.html의 ROUND_CAP과 동일하게 유지할 것
const ROUND_CAP = { speed: 30, body: 25, chosung: 12 };
const FOUR_MAX_TARGET = 20; // 네 글자 퀴즈 목표 문제 수 선택지 중 최댓값
const KID_RATIO = 0.85;     // 아동 버전 문제 수 ≥ 성인 버전의 85%

// 문제 버전: only 없음 = 공통, only:"adult" = 성인 전용, only:"kid" = 아동 전용
const LEVELS = ['adult', 'kid'];
const onlyOf = it => (it && typeof it === 'object' && it.only) || null;
const inLevel = (it, lv) => !onlyOf(it) || onlyOf(it) === lv;

const CHO = ['ㄱ','ㄲ','ㄴ','ㄷ','ㄸ','ㄹ','ㅁ','ㅂ','ㅃ','ㅅ','ㅆ','ㅇ','ㅈ','ㅉ','ㅊ','ㅋ','ㅌ','ㅍ','ㅎ'];
function toChosung(str) {
    let out = '';
    for (const ch of str) {
        const c = ch.codePointAt(0);
        if (c >= 0xAC00 && c <= 0xD7A3) out += CHO[Math.floor((c - 0xAC00) / 588)];
        else if (!/\s/.test(ch)) out += ch; // 숫자·영문은 그대로, 공백·줄바꿈 무시
    }
    return out;
}
const norm = s => String(s).replace(/\s+/g, '');

const errors = [];
const warnings = [];

// 1. 초성 일치 검사
for (const [cat, items] of Object.entries(DB.chosung || {})) {
    for (const it of items) {
        const expected = toChosung(String(it.a).replace(/\([^)]*\)/g, '')); // "비비큐(BBQ)치킨" → 괄호 제외
        if (expected !== norm(it.q)) {
            errors.push(`[초성/${cat}] q="${norm(it.q)}" 정답="${it.a}" → 올바른 초성="${expected}"`);
        }
        if (!it.h) warnings.push(`[초성/${cat}] "${it.a}" 힌트(h) 없음`);
    }
}

// 2. 네글자 글자 수 검사
for (const [cat, items] of Object.entries(DB.fourLetter || {})) {
    for (const it of items) {
        if (String(it.q).length !== 2 || String(it.a).length !== 2) {
            errors.push(`[네글자/${cat}] "${it.q}"+"${it.a}" — 앞뒤 각각 2글자여야 함`);
        }
    }
}

// 3. 중복 검사 (공백 무시, 제시어+정답 기준) — 같은 주제 안은 오류, 같은 게임의 다른 주제와 겹치면 경고
const keyOf = it => typeof it === 'string' ? norm(it) : norm(it.q) + '|' + norm(it.a !== undefined ? it.a : it.q);
const labelOf = it => typeof it === 'string' ? it : (it.a !== undefined && it.a !== it.q ? `${it.q}→${it.a}` : it.q);
for (const [game, cats] of Object.entries(DB)) {
    const where = new Map(); // key → 처음 나온 주제
    for (const [cat, items] of Object.entries(cats)) {
        const seen = new Set();
        for (const it of items) {
            const k = keyOf(it);
            if (seen.has(k)) errors.push(`[${game}/${cat}] 중복: "${labelOf(it)}"`);
            seen.add(k);
            if (where.has(k) && where.get(k) !== cat) warnings.push(`[${game}] "${labelOf(it)}" — '${where.get(k)}'와 '${cat}' 두 주제에 모두 있음`);
            else where.set(k, cat);
        }
    }
}

// 3-0. 문제 형식 · 버전 표시(only) 검사
for (const [game, cats] of Object.entries(DB)) {
    for (const [cat, items] of Object.entries(cats)) {
        for (const it of items) {
            if (typeof it === 'string') {
                if (!it.trim()) errors.push(`[${game}/${cat}] 빈 문제`);
                continue;
            }
            if (!it || typeof it !== 'object' || typeof it.q !== 'string' || !it.q.trim()) {
                errors.push(`[${game}/${cat}] 형식 오류: ${JSON.stringify(it)}`);
                continue;
            }
            if (it.only !== undefined && !LEVELS.includes(it.only)) {
                errors.push(`[${game}/${cat}] "${labelOf(it)}" — only는 "adult" 또는 "kid"만 가능 (현재: ${it.only})`);
            }
        }
    }
}

// 3-2. 초성 힌트에 정답이 그대로 들어 있으면 정답 노출
for (const [cat, items] of Object.entries(DB.chosung || {})) {
    for (const it of items) {
        const ans = norm(String(it.a).replace(/\([^)]*\)/g, ''));
        if (it.h && ans.length >= 2 && norm(it.h).includes(ans)) warnings.push(`[초성/${cat}] "${it.a}" 힌트에 정답이 그대로 들어 있음: "${it.h}"`);
    }
}

// 3-1. 이어말하기 난이도(d) 검사 — 1 순한맛 / 2 보통 / 3 매운맛 (버전별 집계)
const tierCount = { adult: { 1: 0, 2: 0, 3: 0 }, kid: { 1: 0, 2: 0, 3: 0 } };
for (const [cat, items] of Object.entries(DB.relay || {})) {
    for (const it of items) {
        const d = (typeof it === 'string' || it.d === undefined) ? 2 : it.d; // d 없으면 보통 취급
        if (![1, 2, 3].includes(d)) { errors.push(`[relay/${cat}] "${it.q}" — d는 1·2·3만 가능 (현재: ${it.d})`); continue; }
        LEVELS.forEach(lv => { if (inLevel(it, lv)) tierCount[lv][d]++; });
    }
}

// 4. 카테고리 크기 검사 — 성인·아동 버전 각각 (라운드 상한 미달이면 만점 기회가 줄어듦)
const MIN_SIZE = Object.assign({ fourLetter: FOUR_MAX_TARGET, relay: 1 }, ROUND_CAP);
const detail = [];
for (const [game, cats] of Object.entries(DB)) {
    for (const [cat, items] of Object.entries(cats)) {
        const n = { adult: items.filter(it => inLevel(it, 'adult')).length, kid: items.filter(it => inLevel(it, 'kid')).length };
        detail.push({ game, cat, ...n });
        LEVELS.forEach(lv => {
            const name = lv === 'kid' ? '아동' : '성인';
            if (n[lv] < MIN_SIZE[game]) {
                const msg = `[${game}/${cat}] ${name} 버전 문제 ${n[lv]}개 < 최소 ${MIN_SIZE[game]}개`;
                if (game === 'fourLetter' || n[lv] === 0) errors.push(msg); else warnings.push(msg + ' — 증량 권장');
            }
        });
        if (n.adult && n.kid < Math.ceil(n.adult * KID_RATIO)) {
            warnings.push(`[${game}/${cat}] 아동 ${n.kid}개 — 성인 ${n.adult}개의 ${Math.round(KID_RATIO * 100)}% 미만, 아동용 문제 보충 권장`);
        }
    }
}

// 5. 가족 놀이 모음(games-offline.js) 검사 — id 중복, 필수 항목, 종류
let offlineCount = 0;
try {
    const offSrc = fs.readFileSync(path.join(__dirname, '..', 'games-offline.js'), 'utf8');
    eval(offSrc);
    const cats = window.OFFLINE_CATS || {};
    const ids = new Set();
    for (const g of window.OFFLINE_GAMES || []) {
        offlineCount++;
        const tag = `[가족놀이/${g.name || g.id || '?'}]`;
        if (!g.id || ids.has(g.id)) errors.push(`${tag} id가 없거나 중복: "${g.id}"`);
        ids.add(g.id);
        for (const k of ['name', 'cat', 'line', 'who', 'time', 'win', 'tip']) {
            if (!g[k] || typeof g[k] !== 'string') errors.push(`${tag} "${k}" 항목이 비어 있음`);
        }
        if (!cats[g.cat]) errors.push(`${tag} 종류(cat)가 올바르지 않음: "${g.cat}"`);
        if (!Array.isArray(g.items)) errors.push(`${tag} items는 배열이어야 함 (준비물이 없으면 [])`);
        if (!Array.isArray(g.rules) || g.rules.length < 2) errors.push(`${tag} rules(진행 순서)는 2줄 이상`);
        if (g.timer !== undefined && !(Number.isInteger(g.timer) && g.timer > 0)) errors.push(`${tag} timer는 초 단위 양의 정수`);
    }
} catch (e) {
    errors.push('games-offline.js를 읽을 수 없음: ' + e.message);
}

// 결과 출력
console.log('=== 문제 데이터 검증 결과 ===');
for (const [game, cats] of Object.entries(DB)) {
    const rows = detail.filter(r => r.game === game);
    const sum = lv => rows.reduce((s, r) => s + r[lv], 0);
    console.log(`${game}: ${Object.keys(cats).length}개 주제 — 성인 ${sum('adult')}문제 · 아동 ${sum('kid')}문제`);
}
console.log(`가족 놀이: ${offlineCount}가지`);
LEVELS.forEach(lv => {
    const t = tierCount[lv];
    console.log(`relay 난이도(${lv === 'kid' ? '아동' : '성인'}): 순한맛 ${t[1]} · 보통 ${t[2]} · 매운맛 ${t[3]}`);
});
console.log('');
if (process.argv.includes('--detail')) {
    console.log('주제별 문제 수 (성인 / 아동):');
    detail.forEach(r => console.log(`  ${r.game.padEnd(10)} ${r.cat.padEnd(14)} ${String(r.adult).padStart(4)} / ${String(r.kid).padStart(4)}`));
    console.log('');
}
if (warnings.length) {
    console.log('⚠ 경고 (배포는 가능):');
    warnings.forEach(w => console.log('  ' + w));
    console.log('');
}
if (errors.length) {
    console.error('✗ 오류 — 수정 후 다시 실행하세요:');
    errors.forEach(e => console.error('  ' + e));
    process.exit(1);
}
console.log('✓ 오류 0건 — 배포 가능합니다.');
