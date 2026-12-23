// 自動テスト: drill.html / daily.html の問題生成と採点を検証する
// 使い方: node test-drill-generators.mjs [drill.html] [daily.html]
// 学年・難易度ごとに生成器を多数回呼び、単元条件・正解・誤答・未回答・分数小数採点を検証する。
// あわせて、入力欄（通常／分子・分母／比の左・右）への入力から
// 入力値の組み立て→採点判定→結果表示の文言までの一連を、
// 実物の submitQuiz/submitDrill（drill は showResult の解答一覧まで）を
// 偽DOMで実行して検証する。
// 現行仕様として固定しているもの:
//   - 空白（前後・途中）は除去されて採点される（「4 2」は 42 として正解）
//   - 全角数字・全角小数点・全角記号（／：など）は半角に正規化して採点（正解）
//   - 分数・比の片方だけ入力は両ページとも未回答扱い
//     （未回答です。答えを入れてみよう）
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

// 関数1つを取り出す（1行定義と、行頭の } で終わる複数行定義の両対応）
function extractFn(html, name) {
  const i = html.indexOf(`function ${name}(`);
  if (i < 0) throw new Error('function not found: ' + name);
  const lineEnd = html.indexOf('\n', i);
  const firstLine = html.slice(i, lineEnd);
  if (firstLine.trimEnd().endsWith('}')) return firstLine + '\n';
  return extract(html, `function ${name}(`, '\n}\n') + '\n}\n';
}

// 結果表示まわりが触るDOM要素の代わり（表示文言の検証に必要な分だけ）
function makeEl() {
  return {
    value: '', textContent: '', innerHTML: '', className: '', disabled: false,
    style: {}, children: [],
    classList: { add() {}, remove() {} },
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
    appendChild(c) { this.children.push(c); return c; },
    scrollIntoView() {}, focus() {},
  };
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
  const isDrill = gradeFnName === 'gradeAnswer';
  // 入力→採点→表示の一連: 入力欄の組み立てと採点・結果表示の実物を取り出す。
  // drill は submitQuiz + showResult（解答一覧のHTMLまで）、
  // daily は getUserAns + submitDrill（その場の結果文言 qr まで。
  // showResult は結果を受け取るスタブにし、user/ok/note を直接検証する）。
  const flowFns = isDrill
    ? extractFn(html, 'isFracAnswer') + extractFn(html, 'isRatioAnswer') +
      extractFn(html, 'submitQuiz') + extractFn(html, 'showResult')
    : extractFn(html, 'isFracAnswer') + extractFn(html, 'isRatioAnswer') +
      extractFn(html, 'getUserAns') + extractFn(html, 'countAnswered') +
      extractFn(html, 'updateProg') + extractFn(html, 'continueDrill') +
      extractFn(html, 'submitDrill');
  // 採点・表示が参照する画面側の状態と、表示以外の副作用のスタブ
  const prelude = `
    let questions = [], currentGrade = 1, elapsedSeconds = 60, rankingRegistered = false;
    let TOTAL = 1, startTime = Date.now(), TODAY = '2026-12-23', timerInt = null, drillSubmitted = false;
    const document = {
      getElementById(id) {
        if (id in state.fields) return state.fields[id];
        if (id.startsWith('ans_')) return null; // 存在しない入力欄
        if (!state.elements[id]) state.elements[id] = state.makeEl();
        return state.elements[id];
      },
      createElement() { return state.makeEl(); },
    };
    const stopTimer = () => {}, renderReviewResult = () => {}, showPage = () => {};
    const getTimeRank = () => ({ rank: '-', cls: '', msg: '' });
    const getScoreRank = () => ({ rank: '-', cls: '', msg: '' });
    const getOverallRank = () => ({ rank: '-', cls: '', msg: '' });
    const _fetchRankTimes = () => Promise.resolve(null);
    const savePersonalRecord = () => ({ last: null, best: null });
    const showReportCard = () => {}, _saveTodayRecord = () => {}, _updateParentReport = () => {};
    const addDone = () => { state.doneCount=(state.doneCount||0)+1; }, saveStamp = () => { state.stampCount=(state.stampCount||0)+1; }, getDone = () => state.doneCount||0;
    const clearInterval = () => {};
    const setTimeout = (fn) => { fn(); return 0; };
    ${isDrill ? '' : 'const showResult = (score, ok, ng, elapsed, results) => { state.captured = { score, ok, ng, results }; };'}
  `;
  const state = { fields: {}, elements: {}, captured: null, makeEl };
  const ctx = {};
  new Function('ctx', 'state', prelude + util + grades + check + gradeFn + flowFns +
    `ctx.GRADES=GRADES; ctx.grade=${gradeFnName}; ctx.check=${checkFnName};
     ctx.runCase=(q, fields)=>{
       questions=[q]; TOTAL=1; drillSubmitted=false; state.fields=fields; state.elements={}; state.captured=null; state.doneCount=0; state.stampCount=0;
       ${isDrill ? 'submitQuiz();' : 'submitDrill();'}
       return { captured: state.captured, elements: state.elements };
     };
     ctx.dailyGuard=(answered,total,mode)=>{
         TOTAL=total; drillSubmitted=false; state.captured=null; state.doneCount=0; state.stampCount=0;
         questions=Array.from({length:total},(_,i)=>({q:'q'+i,a:42,type:'テスト'}));
         state.fields={}; state.elements={};
         for(let i=0;i<answered;i++)state.fields['ans_'+i]={value:i===0?'0':'42'};
         // 片側入力は未回答: 最初の未回答を分数片側にしても数えないことは別ケースで確認
         if(mode==='submit')submitDrill();
         else if(mode==='continue'){submitDrill(); state.confirmBefore=state.elements.submitConfirm?.innerHTML||''; continueDrill();}
         else if(mode==='force'){submitDrill(); submitDrill(true); submitDrill(true);}
         else if(mode==='double'){submitDrill(); submitDrill();}
         return {captured:state.captured,done:state.doneCount,stamp:state.stampCount,
           confirm:state.confirmBefore||state.elements.submitConfirm?.innerHTML||'',confirmDisplay:state.elements.submitConfirm?.style?.display||''};
       };`)(ctx, state);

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
          // 通分条件: 左右の分母が必ず異なる（同分母0件）＋問題文から検算
          if (q.type === '通分') {
            const m = q.q.match(/^(\d+)\/(\d+) ＋ (\d+)\/(\d+) ＝$/);
            if (!m) bad('通分形式', q);
            else {
              const n1=+m[1], d1=+m[2], n2=+m[3], d2=+m[4];
              if (d1 === d2) bad('通分同分母', q);
              if (!(d1>=3&&d1<=6&&d2>=3&&d2<=6&&n1>=1&&n1<d1&&n2>=1&&n2<d2)) bad('通分範囲違反', q);
              const gg=(x,y)=>y===0?x:gg(y,x%y);
              const lcm=d1*d2/gg(d1,d2), num=n1*(lcm/d1)+n2*(lcm/d2), g2=gg(num,lcm);
              const exp = (lcm/g2===1) ? String(num/g2) : `${num/g2}/${lcm/g2}`;
              if (String(q.a) !== exp) bad('通分検算不一致', {q:q.q,a:q.a,exp});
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
    ['2：4', '1：2', false, '同じ比になっています。左右を同じ数でわって、もっと簡単な比にしよう！'],
    ['2：3', '2：3', true, '正解'],
    ['２：３', '2：3', true, '正解'],
    ['4：6', '2：3', false, '同じ比になっています。左右を同じ数でわって、もっと簡単な比にしよう！'],
    ['4：5', '2：3', false, '計算を見直そう'],
    ['0：0', '2：3', false, '比に0は使えないよ。1以上の数で書こう'],
    ['0：3', '2：3', false, '比に0は使えないよ。1以上の数で書こう'],
    ['2：0', '2：3', false, '比に0は使えないよ。1以上の数で書こう'],
    ['0：0', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
    ['0：2', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
    ['1：0', '1：2', false, '比に0は使えないよ。1以上の数で書こう'],
    ['４２', '42', true, '正解'],
    ['０．５', '0.5', true, '正解'],
    ['２／３', '2/3', true, '正解'],
    ['１：２', '1：2', true, '正解'],
  ];
  for (const [u, c, ok, note] of cases) {
    const r = ctx.grade(u, c);
    const pass = r.ok === ok && (note === null || r.note === note);
    console.log(`採点 ${u || '(未回答)'} vs ${c}: ${r.ok ? '正解' : '不正解'}「${r.note}」 ${pass ? 'OK' : 'NG'}`);
    if (!pass) totalFail++;
  }

  // 入力→採点→表示の一連（入力欄の組み立てから結果文言まで）
  // fields は画面の入力欄そのもの: 通常 ans_0 / 分数 ans_0_n・ans_0_d / 比 ans_0_l・ans_0_r
  // user は組み立て後の答え文字列（drill と daily で違う場合は {drill, daily}）
  const F = (v) => ({ value: v });
  const norm = (v) => ({ ans_0: F(v) });
  const frac = (n, d) => ({ ans_0_n: F(n), ans_0_d: F(d) });
  const ratio = (l, r) => ({ ans_0_l: F(l), ans_0_r: F(r) });
  const NOTE_OK = '正解', NOTE_RETRY = '計算を見直そう';
  const NOTE_REDUCE = '値は合っています。約分しよう';
  const NOTE_RATIO_REDUCE = '同じ比になっています。左右を同じ数でわって、もっと簡単な比にしよう！';
  const NOTE_EMPTY = '未回答です。答えを入れてみよう';
  const NOTE_RATIO0 = '比に0は使えないよ。1以上の数で書こう';
  const flowCases = [
    // 整数
    ['整数 正解', 42, norm('42'), true, NOTE_OK, '42'],
    ['整数 誤答', 42, norm('41'), false, NOTE_RETRY, '41'],
    ['整数 先行ゼロ', 42, norm('042'), true, NOTE_OK, '042'],
    ['整数 前後空白', 42, norm(' 42 '), true, NOTE_OK, '42'],
    ['整数 途中空白', 42, norm('4 2'), true, NOTE_OK, '4 2'],
    ['整数 全角数字', 42, norm('４２'), true, NOTE_OK, '４２'],
    ['整数 空欄', 42, norm(''), false, NOTE_EMPTY, ''],
    ['整数 空白のみ', 42, norm('   '), false, NOTE_EMPTY, ''],
    // 小数
    ['小数 正解', 0.5, norm('0.5'), true, NOTE_OK, '0.5'],
    ['小数 末尾ゼロ', 0.5, norm('0.50'), true, NOTE_OK, '0.50'],
    ['小数 誤答', 0.5, norm('0.6'), false, NOTE_RETRY, '0.6'],
    ['小数 前後空白', 0.5, norm(' 0.5 '), true, NOTE_OK, '0.5'],
    ['小数 全角数字', 0.5, norm('０.５'), true, NOTE_OK, '０.５'],
    ['小数 全角小数点', 0.5, norm('0．5'), true, NOTE_OK, '0．5'],
    ['小数 空欄', 0.5, norm(''), false, NOTE_EMPTY, ''],
    // 分数（分子・分母を別欄に入力）
    ['分数 2/3正解', '2/3', frac('2', '3'), true, NOTE_OK, '2/3'],
    ['分数 4/6約分促し', '2/3', frac('4', '6'), false, NOTE_REDUCE, '4/6'],
    ['分数 5/6誤答', '2/3', frac('5', '6'), false, NOTE_RETRY, '5/6'],
    ['分数 先行ゼロ', '2/3', frac('02', '03'), true, NOTE_OK, '02/03'],
    ['分数 前後空白', '2/3', frac(' 2 ', ' 3 '), true, NOTE_OK, '2/3'],
    ['分数 全角数字', '2/3', frac('２', '３'), true, NOTE_OK, '２/３'],
    ['分数 分母0', '2/3', frac('2', '0'), false, NOTE_RETRY, '2/0'],
    ['分数 両方空欄', '2/3', frac('', ''), false, NOTE_EMPTY, ''],
    ['分数 空白のみ', '2/3', frac(' ', ' '), false, NOTE_EMPTY, ''],
    // 片方だけ: 両ページとも未回答扱い
    ['分数 分子のみ', '2/3', frac('2', ''), false, NOTE_EMPTY, ''],
    ['分数 分母のみ', '2/3', frac('', '3'), false, NOTE_EMPTY, ''],
    // 比（左・右を別欄に入力。正解は生成器と同じ全角コロン表記）
    ['比 1:2正解', '1：2', ratio('1', '2'), true, NOTE_OK,
      { drill: '1：2', daily: '1:2' }],
    ['比 2:4簡単化促し', '1：2', ratio('2', '4'), false, NOTE_RATIO_REDUCE,
      { drill: '2：4', daily: '2:4' }],
    ['比 2:3正解', '2：3', ratio('2', '3'), true, NOTE_OK,
      { drill: '2：3', daily: '2:3' }],
    ['比 4:6簡単化促し', '2：3', ratio('4', '6'), false, NOTE_RATIO_REDUCE,
      { drill: '4：6', daily: '4:6' }],
    ['比 誤答', '1：2', ratio('1', '3'), false, NOTE_RETRY,
      { drill: '1：3', daily: '1:3' }],
    ['比 0:0無効', '1：2', ratio('0', '0'), false, NOTE_RATIO0,
      { drill: '0：0', daily: '0:0' }],
    ['比 0:2無効', '1：2', ratio('0', '2'), false, NOTE_RATIO0,
      { drill: '0：2', daily: '0:2' }],
    ['比 1:0無効', '1：2', ratio('1', '0'), false, NOTE_RATIO0,
      { drill: '1：0', daily: '1:0' }],
    ['比 前後空白', '1：2', ratio(' 1 ', ' 2 '), true, NOTE_OK,
      { drill: '1：2', daily: '1:2' }],
    ['比 全角数字', '1：2', ratio('１', '２'), true, NOTE_OK,
      { drill: '１：２', daily: '１:２' }],
    ['比 両方空欄', '1：2', ratio('', ''), false, NOTE_EMPTY, ''],
    ['比 左のみ', '1：2', ratio('1', ''), false, NOTE_EMPTY, ''],
    ['比 右のみ', '1：2', ratio('', '2'), false, NOTE_EMPTY, ''],
  ];
  let flowFail = 0;
  for (const [name, correct, fields, ok, note, user] of flowCases) {
    const expNote = typeof note === 'object' ? note[isDrill ? 'drill' : 'daily'] : note;
    const expUser = typeof user === 'object' ? user[isDrill ? 'drill' : 'daily'] : user;
    const { captured, elements } = ctx.runCase({ q: 'テスト問題', a: correct, type: 'テスト' }, fields);
    let pass, shown;
    if (isDrill) {
      // 解答一覧に実際に描かれたHTMLで判定・表示文言を検証する
      shown = (elements.reviewList?.children[0]?.innerHTML || '').replace(/\s+/g, ' ');
      const wants = ok
        ? ['✓ 正解', `✓ ${correct}`]
        : ['✗ 不正解', `あなた: ${expUser === '' ? '（未回答）' : expUser}`,
           `正解: ${correct}`, expNote];
      pass = wants.every((w) => shown.includes(w));
    } else {
      // その場の結果文言と、結果一覧へ渡る user/ok/note を検証する
      const r = captured?.results?.[0] || {};
      shown = elements.qr0?.textContent || '';
      const expShown = ok ? '✓ 正解' : `✗ 正解: ${correct}（${expNote}）`;
      // daily は0問回答では採点自体が走らない（記録しない）のが新仕様
      pass = expUser === ''
        ? captured === null
        : r.user === expUser && r.ok === ok && r.note === expNote &&
          shown === expShown && captured.score === (ok ? 100 : 0);
    }
    const shownText = shown.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    console.log(`入力→採点 ${name}: ${ok ? '正解' : '不正解'}「${expNote}」表示「${shownText}」 ${pass ? 'OK' : 'NG'}`);
    if (!pass) { flowFail++; totalFail++; }
  }
  console.log(`入力→採点: ${flowCases.length}件 失敗${flowFail}件`);
  if (!isDrill) {
    const guardCases = [
      ['0問 submit', ctx.dailyGuard(0,40,'submit'), r=>r.captured===null&&r.done===0&&r.stamp===0],
      ['1問 続きを解く', ctx.dailyGuard(1,40,'continue'), r=>r.captured===null&&r.done===0&&r.stamp===0&&r.confirm.includes('あと39問')&&r.confirm.indexOf('続きを解く')<r.confirm.indexOf('このまま採点する')],
      ['39問 続きを解く', ctx.dailyGuard(39,40,'continue'), r=>r.captured===null&&r.done===0&&r.confirm.includes('あと1問')],
      ['1問 このまま採点（連打含む）', ctx.dailyGuard(1,40,'force'), r=>r.captured!==null&&r.done===1&&r.stamp===1],
      ['40問 採点連打', ctx.dailyGuard(40,40,'double'), r=>r.captured!==null&&r.captured.ok===39&&r.done===1&&r.stamp===1],
    ];
    for (const [name,r,check] of guardCases) {
      const pass=check(r);
      console.log(`daily誤採点防止 ${name}: done=${r.done} stamp=${r.stamp} captured=${r.captured?'あり':'なし'} ${pass?'OK':'NG'}`);
      if(!pass)totalFail++;
    }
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
