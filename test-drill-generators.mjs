// 自動テスト: drill.html / daily.html の問題生成と採点を検証する
// 使い方: node test-drill-generators.mjs [drill.html] [daily.html]
// 学年・難易度ごとに生成器を多数回呼び、単元条件・正解・誤答・未回答・分数小数採点を検証する。
import fs from 'node:fs';

const files = process.argv.slice(2).length ? process.argv.slice(2) : ['drill.html', 'daily.html'];
let totalFail = 0;

function extract(html, startMarker, endMarker) {
  const i = html.indexOf(startMarker);
  if (i < 0) throw new Error('marker not found: ' + startMarker);
  const j = html.indexOf(endMarker, i);
  if (j < 0) throw new Error('end marker not found: ' + endMarker);
  return html.slice(i, j);
}

for (const file of files) {
  const html = fs.readFileSync(file, 'utf8');
  // ユーティリティ + GRADES + 採点関数だけを取り出して評価する（DOMには触れない）
  const util = extract(html, 'function rnd(', 'const GRADES=');
  const grades = extract(html, 'const GRADES=', '\n};') + '\n};';
  const gradeFnName = html.includes('function gradeAnswer') ? 'gradeAnswer' : 'gradeAns';
  const checkFnName = html.includes('function checkAnswer') ? 'checkAnswer' : 'checkAns';
  const check = extract(html, `function ${checkFnName}(`, '\n}\n') + '\n}\n';
  const gradeFn = extract(html, `function ${gradeFnName}(`, '\n}\n') + '\n}\n';
  const ctx = {};
  new Function('ctx', util + grades + check + gradeFn +
    `ctx.GRADES=GRADES; ctx.grade=${gradeFnName}; ctx.check=${checkFnName};`)(ctx);

  console.log(`\n=== ${file} ===`);
  for (let g = 1; g <= 6; g++) {
    for (const diff of ['easy', 'normal', 'hard']) {
      const gens = ctx.GRADES[g].generators[diff];
      let count = 0, fail = 0; const examples = [];
      const bad = (msg, q) => { fail++; if (examples.length < 3) examples.push(msg + ' :: ' + JSON.stringify(q)); };
      for (const gen of gens) {
        for (let i = 0; i < 2000; i++) {
          const q = gen(); count++;
          if (!q.q || q.a === undefined || q.a === null || !q.type) { bad('形式不正', q); continue; }
          // 繰り下がり条件: 2桁-1桁は一の位 < 引く数
          if (q.type === '繰り下がり') {
            const m = q.q.match(/^(\d+) － (\d+) ＝$/);
            if (!m) bad('繰り下がり形式', q);
            else {
              const a = +m[1], b = +m[2];
              if (!(a >= 11 && a <= 19 && b >= 1 && b <= 9 && (a % 10) < b)) bad('繰り下がり条件違反', q);
              if (q.a !== a - b) bad('繰り下がり答え不一致', q);
            }
          }
          // 正解が正解になる / 誤答が不正解 / 未回答が不正解
          if (!ctx.grade(String(q.a), String(q.a)).ok) bad('正解が不正解扱い', q);
          if (ctx.grade('', String(q.a)).ok) bad('未回答が正解扱い', q);
          const wrong = typeof q.a === 'number' ? String(q.a + 1) : '999999';
          if (ctx.grade(wrong, String(q.a)).ok) bad('誤答が正解扱い', q);
          // 分数の答えは約分済みであること
          const fm = String(q.a).match(/^(-?\d+)\/(\d+)$/);
          if (fm) {
            const gcd = (x, y) => y === 0 ? x : gcd(y, x % y);
            if (gcd(Math.abs(+fm[1]), +fm[2]) !== 1) bad('答えが未約分', q);
            // 未約分の同じ値は「約分しよう」になること
            const un = `${+fm[1] * 2}/${+fm[2] * 2}`;
            const r = ctx.grade(un, String(q.a));
            if (r.ok || !r.note.includes('約分')) bad('未約分の判定不正', { q: q.q, a: q.a, un, r });
          }
        }
      }
      console.log(`${g}年 ${diff}: ${count}件 失敗${fail}件`);
      examples.forEach(e => console.log('  例: ' + e));
      totalFail += fail;
    }
  }
  // 分数採点の代表ケース
  const cases = [
    ['2/3', '2/3', true, '正解'],
    ['4/6', '2/3', false, '値は合っています。約分しよう'],
    ['5/6', '2/3', false, '計算を見直そう'],
    ['', '2/3', false, null],
    ['0.5', '0.5', true, '正解'],
    ['0.6', '0.5', false, null],
    ['2：4', '1：2', false, '値は合っています。約分しよう'],
    ['0：0', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
    ['0：2', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
    ['1：0', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
  ];
  for (const [u, c, ok, note] of cases) {
    const r = ctx.grade(u, c);
    const pass = r.ok === ok && (note === null || r.note === note);
    console.log(`採点 ${u || '(未回答)'} vs ${c}: ${r.ok ? '正解' : '不正解'}「${r.note}」 ${pass ? 'OK' : 'NG'}`);
    if (!pass) totalFail++;
  }
}
// 毎日ドリルの自動約分回帰: getUserAns が分数を約分して返さないこと
{
  const daily = fs.readFileSync(files[files.length - 1], 'utf8');
  if (/getUserAns[\s\S]{0,600}parseInt\(n\)\/g/.test(daily)) { console.log('NG: daily getUserAns が自動約分している'); totalFail++; }
  else console.log('daily getUserAns 自動約分なし: OK');
}
console.log(`\n合計失敗: ${totalFail}件`);
process.exit(totalFail ? 1 : 0);
