// 房间服务器端到端测试：真的建房、真的连 WebSocket，走一遍主要流程。
// 用法：先起本机服务器（.claude/launch.json 里的 srcx-server，或 wrangler dev），再
//   node srcx-server/test/flow.mjs [http://127.0.0.1:8790]
// 也可以对线上跑：node srcx-server/test/flow.mjs https://srcx.yxzzxy.com

const API = (process.argv[2] ?? 'http://127.0.0.1:8790').replace(/\/$/, '');
const WS = API.replace(/^http/, 'ws');
let failed = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 一条连接：收到的消息都存起来，可以等某种消息出现。 */
function connect(path) {
  const ws = new WebSocket(WS + path);
  const msgs = [];
  const waiters = [];
  let seq = 0;
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    msgs.push(m);
    for (const w of waiters.slice()) if (w.pred(m)) {
      waiters.splice(waiters.indexOf(w), 1);
      w.resolve(m);
    }
  };
  const c = {
    ws,
    msgs,
    opened: new Promise((r, j) => {
      ws.onopen = r;
      ws.onerror = j;
    }),
    closed: new Promise((r) => (ws.onclose = r)),
    wait(pred, ms = 5000) {
      const hit = msgs.find(pred);
      if (hit) return Promise.resolve(hit);
      return new Promise((resolve, reject) => {
        waiters.push({ pred, resolve });
        setTimeout(() => reject(new Error('等消息超时')), ms);
      });
    },
    /** 发一条需要回话的消息，等 result */
    async req(m) {
      const id = ++seq;
      ws.send(JSON.stringify({ ...m, id }));
      return c.wait((x) => x.t === 'result' && x.id === id);
    },
    last(t) {
      return msgs.filter((x) => x.t === t).at(-1);
    },
  };
  return c;
}

const intent = (c, event) => c.req({ t: 'intent', event });

// 1. 建房：每格 1 秒，引信短，方便等它烧完
const res = await fetch(`${API}/api/rooms`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ params: { cellSeconds: 1, rechargeSeconds: 5 }, topicsText: '题一｜会｜不会\n题二\n题三' }),
});
const room = await res.json();
ok(room.ok && /^[A-Z0-9]{6}$/.test(room.roomId), `建房：${room.roomId}，机房 ${room.colo}，${room.seats?.length} 个座位`);
const R = `/api/rooms/${room.roomId}/ws`;

// 2. 主控台、大屏、评委 1
const ctl = connect(`${R}?role=control&key=${room.controlKey}&device=A&take=1`);
const hello = await ctl.wait((m) => m.t === 'hello');
ok(hello.canControl === true, '主控台连上，有操作权');
await ctl.wait((m) => m.t === 'feed' && m.full);
ok(!!(await ctl.wait((m) => m.t === 'log' && m.full)), '主控台收到完整日志');
ok((await ctl.wait((m) => m.t === 'seats')).seats.length === 7, '主控台收到 7 个座位');

const scr = connect(`${R}?role=screen&key=${room.screenKey}`);
const sf = await scr.wait((m) => m.t === 'feed' && m.full);
ok(sf.state.pool.length === 0, '大屏拿到的状态里没有题库');

const bad = connect(`${R}?role=screen&key=WRONG`);
ok((await bad.wait((m) => m.t === 'bye')).code === 'bad-key', '大屏口令不对：拒绝');

const j1 = connect(`${R}?role=judge&seat=1&token=${room.seats[0].token}&device=phone1`);
ok((await j1.wait((m) => m.t === 'judge')).view.seat === 1, '评委 1 连上，收到自己的视图');
const j1b = connect(`${R}?role=judge&seat=1&token=${room.seats[0].token}&device=phone2`);
ok((await j1b.wait((m) => m.t === 'bye')).code === 'seat-taken', '另一台手机打开 1 号座位：已被占用');
await sleep(300);
ok((ctl.last('seats')?.seats ?? []).find((s) => s.seat === 1)?.online === true, '主控台看到 1 号座位在线');

// 比赛名跟着名单走：服务器留下来、限长，大屏收得到
const roster0 = ctl.last('feed').roster ?? (await ctl.wait((m) => m.t === 'feed' && m.full)).roster;
ok((await ctl.req({ t: 'roster', roster: { ...roster0, title: '  测试杯·半决赛' + '很长'.repeat(20) } })).ok, '主控台填比赛名');
const titled = await scr.wait((m) => m.t === 'feed' && m.roster?.title);
ok(titled.roster.title.startsWith('测试杯·半决赛') && titled.roster.title.length === 30, '大屏收到比赛名（去掉首尾空格、最多 30 字）');

// 3. 开赛、开题、正方发言
ok((await intent(ctl, { type: 'startMatch' })).ok, '开始比赛');
ok((await intent(ctl, { type: 'startTopic' })).ok, '开始本题');
ok((await intent(ctl, { type: 'setSpeaker', speaker: 'pro' })).ok, '正方发言');

// 4. 评委 1 投票、重发同一票
const v = await j1.req({ t: 'vote', voteId: 'phone1-1' });
ok(v.ok, '评委 1 投票成功');
const v2 = await j1.req({ t: 'vote', voteId: 'phone1-1' });
ok(v2.ok && v2.reason === 'duplicate', '同一个 voteId 重发：不重复计，但对评委算成功');
await sleep(200);
ok(ctl.last('feed').state.voteCount === 1, '主控台看到票数 1');
ok(scr.msgs.some((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'vote' && e.seat === 1)), '大屏收到 1 号评委的投票事件');

// 5. 主控代投到过线
for (let i = 0; i < 10; i++) {
  const seat = 2 + (i % 6);
  await intent(ctl, { type: 'proxyVote', seat, voteId: `proxy-${i}` });
}
await sleep(200);
ok(ctl.last('feed').state.phase === 'BONUS', '代投到 11 票：进入奖励时间');
ok(scr.msgs.some((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'crossed')), '大屏收到「过线」事件');
ok(j1.last('judge').view.state.phase === 'BONUS', '评委手机也看到奖励时间');

// 6. 换电脑接管
const ctl2 = connect(`${R}?role=control&key=${room.controlKey}&device=B&take=1`);
ok((await ctl2.wait((m) => m.t === 'hello')).canControl === true, '另一台电脑用口令进入：拿到操作权');
await ctl.wait((m) => m.t === 'control' && m.canControl === false);
ok(true, '原来的主控台收到「只读」');
const ro = await intent(ctl, { type: 'pause' });
ok(!ro.ok && ro.reason === 'read-only', '只读的主控台操作被拒绝');
ok((await ctl.req({ t: 'takeover' })).ok, '原来的主控台「接管」回来');
ok((await intent(ctl, { type: 'pause' })).ok && (await intent(ctl, { type: 'resume' })).ok, '接管后可以暂停、继续');

// 7. 重置座位
ok((await ctl.req({ t: 'resetSeat', seat: 1 })).ok, '主控重置 1 号座位');
await j1.closed;
ok(j1.msgs.some((m) => m.t === 'bye'), '原来的手机被告知座位已重置');
const j1c = connect(`${R}?role=judge&seat=1&token=${room.seats[0].token}&device=phone2`);
ok((await j1c.wait((m) => m.t === 'judge')).view.seat === 1, '另一台手机重新绑定 1 号座位');

// 8. 引信烧完（闹钟驱动）：11 格 × 1 秒，正方一直在说
const cleared = await scr.wait((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'cleared'), 20000).catch(() => null);
ok(!!cleared, '引信烧完：大屏收到「过关」（服务器闹钟到点推送）');
ok(!!(await ctl.wait((m) => m.t === 'feed' && m.state.phase === 'CLEARED').catch(() => null)), '主控台看到过关');

// 9. 重连即全量
const scr2 = connect(`${R}?role=screen&key=${room.screenKey}`);
const full = await scr2.wait((m) => m.t === 'feed' && m.full);
ok(full.state.phase === 'CLEARED' && full.events.some((e) => e.type === 'cleared'), '大屏重连：收到完整状态和最近的事件');

for (const c of [ctl, ctl2, scr, scr2, j1c]) c.ws.close();

// 10. 观众投票（方案第 11 节）：三种作用范围各建一个房间，20 位观众；默认 3 张、20% / 40% / 60%、最少 5 人
async function audienceRun(scope) {
  const T = `[观众 ${scope}]`;
  const r = await (
    await fetch(`${API}/api/rooms`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ params: { judgingMode: 'judges_plus_audience', audienceScope: scope, cellSeconds: 1, rechargeSeconds: 5 }, topicsText: '观众题一\n观众题二' }),
    })
  ).json();
  const AR = `/api/rooms/${r.roomId}/ws`;
  const c = connect(`${AR}?role=control&key=${r.controlKey}&device=A&take=1`);
  await c.wait((m) => m.t === 'feed' && m.full);
  const live0 = (await c.wait((m) => m.t === 'aud')).live;
  ok(live0.win === 'ready' && /^[A-Z0-9]{6}$/.test(live0.key), `${T} 主控台收到观众实况和观众口令`);
  const s = connect(`${AR}?role=screen&key=${r.screenKey}`);
  ok(!!(await s.wait((m) => m.t === 'aud')), `${T} 大屏也收到观众实况`);
  if (scope === 'both') {
    const wrong = connect(`${AR}?role=audience&a=WRONG&device=x`);
    ok((await wrong.wait((m) => m.t === 'bye')).code === 'bad-key', `${T} 观众口令不对：拒绝`);
    const noAud = connect(`/api/rooms/${room.roomId}/ws?role=audience&a=${live0.key}&device=x`);
    ok((await noAud.wait((m) => m.t === 'bye')).code === 'no-audience', `${T} 没开观众投票的房间：观众进不来`);
  }
  const key = live0.key;
  const crowd = Array.from({ length: 20 }, (_, i) => connect(`${AR}?role=audience&a=${key}&device=aud${i}`));
  const first = await Promise.all(crowd.map((a) => a.wait((m) => m.t === 'audience')));
  ok(first.every((m) => m.me && !m.me.ready && m.view.live.win === 'ready' && !('key' in m.view.live) && !m.view.pool), `${T} 20 位观众连上：看到「可以准备」，拿不到题库和口令`);
  const readies = await Promise.all(crowd.map((a) => a.req({ t: 'ready' })));
  ok(readies.every((x) => x.ok), `${T} 20 位观众在入场时按「准备投票」`);
  await sleep(400);
  ok(c.last('aud').live.ready === 20, `${T} 主控台看到准备 20 人`);
  ok((await intent(c, { type: 'startMatch' })).ok && (await intent(c, { type: 'startTopic', audienceReady: 999 })).ok, `${T} 开赛、开始本题`);
  await sleep(200);
  const a0 = c.last('feed').state.aud;
  const th = scope === 'fuse' ? 11 : 13;
  ok(a0?.on === true && a0.ready === 20 && a0.threshold === th, `${T} 本题开了观众票：分母 20（主控台发来的 999 不算），过线 ${th} 票`);
  const late = connect(`${AR}?role=audience&a=${key}&device=late`);
  await late.wait((m) => m.t === 'audience');
  const lr = await late.req({ t: 'ready' });
  ok(!lr.ok && lr.reason === 'window', `${T} 本题开始以后才按准备：拒绝（下一题再来）`);
  ok((await intent(c, { type: 'setSpeaker', speaker: 'pro' })).ok, `${T} 正方发言`);

  const voteN = async (from, to) => Promise.all(crowd.slice(from, to).map((a) => a.req({ t: 'avote' })));
  if (scope === 'fuse') {
    const early = await crowd[0].req({ t: 'avote' });
    ok(!early.ok && early.reason === 'scope', `${T} 闯关阶段投：拒绝（只续引信，过线后再投）`);
    for (let i = 0; i < 11; i++) await intent(c, { type: 'proxyVote', seat: 1 + (i % 7), voteId: `fp${i}` });
    await sleep(200);
    ok(c.last('feed').state.phase === 'BONUS' && c.last('feed').state.totalCells === 11, `${T} 评委 11 票过线（过线票数不变）`);
    await voteN(0, 12);
    await sleep(300);
    const st = c.last('feed').state;
    ok(st.aud.awarded === 3 && st.totalCells === 14, `${T} 奖励时间里 12 人投：3 张观众票，引信 11 → 14 格`);
  } else {
    await voteN(0, 4);
    await sleep(200);
    ok(c.last('feed').state.voteCount === 1 && c.last('feed').state.aud.awarded === 1, `${T} 4 人投（20%）：第 1 张观众票，票数 1`);
    await voteN(4, 8);
    await sleep(200);
    ok(c.last('feed').state.voteCount === 2, `${T} 8 人投（40%）：第 2 张`);
    await voteN(8, 12);
    await sleep(300);
    const st = c.last('feed').state;
    ok(st.voteCount === 3 && st.aud.awarded === 3 && st.aud.counted === 3, `${T} 12 人投（60%）：第 3 张，票数 3`);
    ok(s.msgs.some((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'vote' && e.audience === 3)), `${T} 大屏收到观众票事件（带第几张）`);
    const dup = await crowd[0].req({ t: 'avote' });
    ok(!dup.ok && dup.reason === 'voted', `${T} 同一个人再投：拒绝（每题 1 次）`);
    const nr = await late.req({ t: 'avote' });
    ok(!nr.ok && nr.reason === 'not-ready', `${T} 没准备的人投：拒绝`);
    for (let i = 0; i < 9; i++) await intent(c, { type: 'proxyVote', seat: 1 + (i % 7), voteId: `bp${i}` });
    await sleep(200);
    ok(c.last('feed').state.phase === 'PLAY' && c.last('feed').state.voteCount === 12, `${T} 评委 9 + 观众 3 = 12 票：还没过线（要 13）`);
    await intent(c, { type: 'proxyVote', seat: 3, voteId: 'bp9' });
    await sleep(200);
    ok(c.last('feed').state.phase === 'BONUS', `${T} 第 13 票：过线`);
    if (scope === 'cross') {
      const after = await crowd[12].req({ t: 'avote' });
      ok(!after.ok && after.reason === 'scope', `${T} 过线以后观众再投：拒绝（只帮过线）`);
    }
  }
  await sleep(400);
  const lv = c.last('aud').live;
  ok(lv.win === 'topic' && lv.awarded === 3 && lv.ready === 20 && lv.voters >= 12, `${T} 主控台的实况：已投 ${lv.voters} / 20，3 张都给出了`);
  const view = crowd[0].last('audience');
  ok(view.view.live.awarded === 3 && view.view.topic === c.last('feed').state.topic.text, `${T} 观众手机看到 3 张都给出了、看到辩题`);
  for (const x of [c, s, late, ...crowd]) x.ws.close();
}
for (const scope of ['both', 'cross', 'fuse']) await audienceRun(scope);

console.log(failed ? `\n${failed} 项没通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
