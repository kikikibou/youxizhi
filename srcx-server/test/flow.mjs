// 房间服务器端到端测试：真的建房、真的连 WebSocket，走一遍主要流程。
// 用法：先起本机服务器（.claude/launch.json 里的 srcx-server，或 wrangler dev），再
//   node srcx-server/test/flow.mjs [http://127.0.0.1:18790]
// 也可以对线上跑：node srcx-server/test/flow.mjs https://srcx.yxzzxy.com
// 网络慢（比如走代理，一来一回要一两秒）时加 SLOW=3：等消息的上限、和「等消息传过去」的短停顿（≤ 0.5 秒）都乘 3，
// 故意卡着时间的那几处（三选一倒计时、评委 3 秒间隔）不变。

const API = (process.argv[2] ?? 'http://127.0.0.1:18790').replace(/\/$/, '');
const WS = API.replace(/^http/, 'ws');
let failed = 0;
const ok = (cond, label) => {
  console.log(`${cond ? '✓' : '✗'} ${label}`);
  if (!cond) failed++;
};
const SLOW = Number(process.env.SLOW || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms <= 500 ? ms * SLOW : ms));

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
        setTimeout(() => reject(new Error('等消息超时')), ms * SLOW);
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

// 11. 观众选题（方案第 12.1 节）：题库点赞、限时三选一、观众投稿
const mkRoom = async (params, topicsText) =>
  (await fetch(`${API}/api/rooms`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ params, topicsText }) })).json();
const ids = (st) => st.pick.cands.map((t) => t.id);
/** 观众自己的状态（广播的观众视图不带 me，只有单发给这个人的带） */
const lastMe = (a) => a.msgs.filter((m) => m.t === 'audience' && m.me).at(-1)?.me;

async function topicRun() {
  const T = '[观众选题]';
  const r = await mkRoom(
    { topicLikes: true, likesPerPerson: 3, topicPick: true, pickSeconds: 5, topicSubmit: true, submitsPerPerson: 2, cellSeconds: 1 },
    '选题一｜是｜否\n选题二\n选题三\n选题四\n选题五\n选题六',
  );
  const TR = `/api/rooms/${r.roomId}/ws`;
  const c = connect(`${TR}?role=control&key=${r.controlKey}&device=A&take=1`);
  await c.wait((m) => m.t === 'feed' && m.full);
  const live0 = (await c.wait((m) => m.t === 'aud')).live;
  ok(live0.feat.judge === false && live0.feat.likes && live0.feat.pick && live0.feat.submit && /^[A-Z0-9]{6}$/.test(live0.key), `${T} 只开观众选题也有观众链接，功能开关对`);
  const s = connect(`${TR}?role=screen&key=${r.screenKey}`);
  const saud = await s.wait((m) => m.t === 'aud');
  ok(saud.live.pending === 0 && !!saud.live.key, `${T} 大屏收到观众实况（有二维码口令，不带待审数）`);
  const crowd = Array.from({ length: 6 }, (_, i) => connect(`${TR}?role=audience&a=${live0.key}&device=tp${i}`));
  await Promise.all(crowd.map((a) => a.wait((m) => m.t === 'audience')));
  const pool0 = await crowd[0].wait((m) => m.t === 'pool');
  ok(pool0.topics.length === 6 && pool0.topics[0].pro === '是', `${T} 观众拿到公开的题库（6 道，带立场字）`);

  // 点赞：每人最多 3 道，可以改
  const like = (a, topic, on = true) => a.req({ t: 'like', topic, on });
  ok((await like(crowd[0], 't1')).ok && (await like(crowd[0], 't2')).ok && (await like(crowd[0], 't3')).ok, `${T} 观众点 3 道`);
  const l4 = await like(crowd[0], 't4');
  ok(!l4.ok && l4.reason === 'max', `${T} 第 4 道：拒绝（每人最多 3 道）`);
  ok((await like(crowd[0], 't3', false)).ok && (await like(crowd[0], 't4')).ok, `${T} 取消一道再点别的：可以`);
  const again = await like(crowd[0], 't4');
  ok(!again.ok && again.reason === 'already', `${T} 同一道点两次：拒绝`);
  for (const a of crowd.slice(1, 4)) await like(a, 't2');
  const likes = (await c.wait((m) => m.t === 'likes' && m.likes.t2 === 4, 4000).catch(() => null))?.likes;
  ok(!!likes && likes.t1 === 1 && likes.t2 === 4 && likes.t4 === 1 && !likes.t3, `${T} 主控台收到赞数：t2 4 个、t1 1 个、t4 1 个`);
  ok(!!(await crowd[5].wait((m) => m.t === 'likes' && m.likes.t2 === 4, 4000).catch(() => null)), `${T} 观众也收到赞数`);
  const me0 = lastMe(crowd[0]);
  ok(me0.likes?.length === 3 && me0.likes.includes('t4') && !me0.likes.includes('t3'), `${T} 观众自己的赞：t1、t2、t4`);

  // 投稿：限长、太快、重复；进待审；大屏看不到
  const sub = (a, text, pro, con) => a.req({ t: 'submit', text, pro, con });
  ok((await sub(crowd[1], '观众投稿一', '是', '否')).ok, `${T} 观众投稿`);
  const fast = await sub(crowd[1], '观众投稿一点五');
  ok(!fast.ok && fast.reason === 'slow', `${T} 同一个人 5 秒内再投：拒绝`);
  const long = await sub(crowd[2], '长'.repeat(41));
  ok(!long.ok && long.reason === 'long', `${T} 超过 40 个字：拒绝`);
  const dupe = await sub(crowd[2], '选题三');
  ok(!dupe.ok && dupe.reason === 'dup', `${T} 和题库里的题重复：拒绝`);
  ok((await sub(crowd[2], '观众投稿二')).ok && (await sub(crowd[3], '不太好的投稿')).ok, `${T} 另外两位观众投稿`);
  const subs = (await c.wait((m) => m.t === 'subs' && m.items.filter((x) => x.status === 'pending').length === 3)).items;
  ok(subs.length === 3 && subs[0].text === '观众投稿一' && subs[0].pro === '是', `${T} 主控台的待审列表：3 条，先来的在上`);
  ok(!s.msgs.some((m) => JSON.stringify(m).includes('观众投稿一')), `${T} 没审过的投稿不会到大屏`);
  const sidOf = (text) => subs.find((x) => x.text === text).sid;
  const notMine = await crowd[0].req({ t: 'sub', sid: sidOf('观众投稿一'), act: 'approve' });
  ok(!notMine.ok, `${T} 观众不能审稿`);
  const direct = await intent(c, { type: 'addTopic', text: '主控台直接加的', audience: true });
  ok(!direct.ok && direct.reason === 'bad-request', `${T} 主控台不能绕过投稿列表直接加观众题`);
  ok((await c.req({ t: 'sub', sid: sidOf('观众投稿一'), act: 'approve' })).ok, `${T} 通过一条`);
  ok((await c.req({ t: 'sub', sid: sidOf('不太好的投稿'), act: 'reject' })).ok, `${T} 不通过一条`);
  ok((await c.req({ t: 'sub', sid: sidOf('观众投稿二'), act: 'next' })).ok, `${T} 一条「下一题用它」`);
  const twice = await c.req({ t: 'sub', sid: sidOf('观众投稿一'), act: 'approve' });
  ok(!twice.ok && twice.reason === 'done', `${T} 已经进题库的再审：拒绝`);
  const pool1 = await crowd[0].wait((m) => m.t === 'pool' && m.topics.some((t) => t.text === '观众投稿一'));
  const u1 = pool1.topics.find((t) => t.text === '观众投稿一');
  ok(u1.aud === true && u1.pro === '是' && u1.con === '否', `${T} 通过的投稿进了观众看到的题库（标观众题，带立场字）`);
  const rej = await crowd[3].wait((m) => m.t === 'audience' && m.me?.subs?.[0]?.status === 'rejected').catch(() => null);
  ok(!!rej, `${T} 投稿的人看到自己的稿没通过`);
  ok(c.msgs.some((m) => m.t === 'log' && m.entries?.some((e) => e.type === 'subReject')), `${T} 不通过记进日志`);

  // 开赛：「下一题用它」的那条直接上，不开三选一
  ok((await intent(c, { type: 'startMatch' })).ok, `${T} 开赛`);
  await sleep(200);
  let st = c.last('feed').state;
  ok(st.topic?.text === '观众投稿二' && st.topic.audience === true && !st.pick, `${T} 第一题就是「下一题用它」的投稿（观众题），没开三选一`);
  ok(s.last('feed').state.topic?.audience === true, `${T} 大屏收到观众题的标记`);

  // 下一题：开三选一
  await intent(c, { type: 'startTopic' });
  await intent(c, { type: 'forceClear' });
  ok((await intent(c, { type: 'next' })).ok, `${T} 下一题`);
  await sleep(200);
  st = c.last('feed').state;
  ok(st.phase === 'DRAW' && st.pick && st.pick.cands.length === 3 && !st.topic && st.pick.secs === 5, `${T} 抽题阶段开了一轮三选一：3 道备选，5 秒`);
  const sst = s.last('feed').state;
  ok(sst.pick?.cands?.length === 3 && sst.pick.cands[0].text && sst.pool.length === 0, `${T} 大屏看得到备选的字（还是拿不到题库）`);
  const ap = await crowd[4].wait((m) => m.t === 'audience' && m.view.pick?.round === st.pick.round);
  ok(ap.view.pick.cands.length === 3 && ap.view.pick.secs === 5, `${T} 观众手机看到这一轮的备选`);
  const [c0, c1] = ids(st);
  const pv = (a, topic) => a.req({ t: 'pick', topic });
  for (const a of crowd.slice(0, 3)) await pv(a, c0);
  await pv(crowd[3], c1);
  ok((await pv(crowd[3], c0)).ok, `${T} 投了可以改`);
  const bad = await pv(crowd[4], 't999');
  ok(!bad.ok && bad.reason === 'gone', `${T} 投不是备选的题：拒绝`);
  ok((await like(crowd[5], c0)).ok, `${T} 三选一进行中也能给备选点赞`);
  // 等改票以后的那次实况（网络慢时，改票之前「4 人、3 : 1」的那次会先到）
  const lv = (await c.wait((m) => m.t === 'aud' && m.live.pick?.voters === 4 && m.live.pick.counts?.[c0] === 4).catch(() => c.last('aud') ?? { live: { pick: { counts: {} } } })).live.pick;
  ok(lv.counts[c0] === 4 && !lv.counts[c1], `${T} 主控台的实况：${c0} 4 票（改过的那票算新的）`);
  ok(!!(await s.wait((m) => m.t === 'aud' && m.live.pick?.voters === 4)), `${T} 大屏也收到票数`);
  ok((await intent(c, { type: 'pickTopic', tally: { [c1]: 99 } })).ok, `${T} 主持人按 Enter 提前截止（主控台发来的票数不算）`);
  await sleep(200);
  st = c.last('feed').state;
  ok(st.topic?.id === c0 && st.pick.how === 'votes' && st.pick.winner === c0 && st.pick.tally[0] === 4, `${T} 得票最多的当选`);
  const late = await pv(crowd[5], c1);
  ok(!late.ok && late.reason === 'closed', `${T} 截止以后再投：拒绝`);
  await sleep(1300);
  ok(!(c0 in (c.last('likes')?.likes ?? { [c0]: 1 })), `${T} 抽中的题的赞作废`);
  ok(s.msgs.some((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'pickResult' && e.how === 'votes')), `${T} 大屏收到「定了」的事件`);

  // 跳题以后：倒计时减半；没人投 → 闹钟到点截止，随机
  await intent(c, { type: 'startTopic' });
  ok((await intent(c, { type: 'skip', side: 'pro' })).ok, `${T} 跳题`);
  await sleep(200);
  st = c.last('feed').state;
  ok(st.pick?.secs === 2.5 && !st.pick.winner, `${T} 跳题以后的三选一只有一半时间（2.5 秒）`);
  const rnd = await s.wait((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'pickResult' && e.how === 'random'), 6000).catch(() => null);
  ok(!!rnd, `${T} 没人投：到点自动截止，随机抽一道（服务器闹钟）`);
  await sleep(200);
  st = c.last('feed').state;
  ok(st.topic && st.pick.cands.some((t) => t.id === st.topic.id), `${T} 随机的那道在备选里`);

  // 平票：在平票的几道里抽
  await intent(c, { type: 'startTopic' });
  await intent(c, { type: 'forceClear' });
  await intent(c, { type: 'next' });
  await sleep(200);
  st = c.last('feed').state;
  const [d0, d1] = ids(st);
  await pv(crowd[0], d0);
  await pv(crowd[1], d1);
  const tie = await s.wait((m) => m.t === 'feed' && m.events?.some((e) => e.type === 'pickResult' && e.round === st.pick.round), 7000).catch(() => null);
  const te = tie?.events.find((e) => e.type === 'pickResult');
  ok(te?.how === 'tie' && [d0, d1].includes(te.topicId) && te.among.length === 2, `${T} 1 : 1 平票：在平的两道里抽（${te?.topicId}）`);
  for (const x of [c, s, ...crowd]) x.ws.close();

  // 开了观众判决：投选题票就算「准备投票」
  const J = '[选题 + 判决]';
  const r2 = await mkRoom({ judgingMode: 'judges_plus_audience', topicPick: true, pickSeconds: 20 }, '甲\n乙\n丙\n丁');
  const JR = `/api/rooms/${r2.roomId}/ws`;
  const c2 = connect(`${JR}?role=control&key=${r2.controlKey}&device=A&take=1`);
  const k2 = (await c2.wait((m) => m.t === 'aud')).live.key;
  const a2 = connect(`${JR}?role=audience&a=${k2}&device=jp0`);
  await a2.wait((m) => m.t === 'audience');
  await intent(c2, { type: 'startMatch' });
  await sleep(200);
  const p2 = c2.last('feed').state.pick;
  ok((await a2.req({ t: 'pick', topic: p2.cands[0].id })).ok, `${J} 观众投选题票`);
  ok(!!(await c2.wait((m) => m.t === 'aud' && m.live.ready === 1).catch(() => null)), `${J} 同时算「准备投票」：准备 1 人`);
  for (const x of [c2, a2]) x.ws.close();
}
await topicRun();

// 12. 点赞加权（抽样看一眼）：两道题，赞的那道权重 20 倍（抽中约 95%）；主控台发来的赞数不算
{
  const N = 16;
  let hit = 0;
  for (let i = 0; i < N; i++) {
    const r = await mkRoom({ topicLikes: true, likeBoost: 20 }, '没人赞的题\n赞了的题');
    const WR = `/api/rooms/${r.roomId}/ws`;
    const c = connect(`${WR}?role=control&key=${r.controlKey}&device=A&take=1`);
    const k = (await c.wait((m) => m.t === 'aud')).live.key;
    const a = connect(`${WR}?role=audience&a=${k}&device=w${i}`);
    await a.wait((m) => m.t === 'audience');
    await a.req({ t: 'like', topic: 't2' });
    await intent(c, { type: 'startMatch', likes: { t1: 1000 } });
    await sleep(100);
    if (c.last('feed').state.topic?.id === 't2') hit++;
    for (const x of [c, a]) x.ws.close();
  }
  ok(hit >= 12, `[点赞加权] ${N} 个房间里赞了的题抽中 ${hit} 次（应该在 12 次以上；等概率的话一般 8 次左右）`);
}

// 13. 随机事件（方案第 12.2 节）：主控手动出卡（警报 → 服务器闹钟到点揭晓）、Esc 取消、发言锁定拒绝换人、
//     白金时刻评委票不扣（用完了也能投）、同一位评委两票隔 3 秒、窗口里够票就过线（9 位评委：总票数 27，平时 14 票过线，白金时刻 10 票）
{
  const E = '[随机事件]';
  const events = {
    on: true, chance: 0, after: 45, before: 150, cards: ['lock', 'platinum'],
    lockVotes: 2, lockMinSeconds: 90, meleeSeconds: 15, platWindow: 60, platGap: 3, doubleSeconds: 30,
    challengeSeconds: 45, challengeVotes: 4, challengeDelta: 2, aidSeconds: 60, aidBelow: 180, lowerDelta: 2, freezeSeconds: 10,
  };
  const r = await mkRoom({ events, judgeCount: 9 }, '事件题一｜会｜不会\n事件题二');
  ok(r.ok, `${E} 建房（开随机事件，只开发言锁定、白金时刻）`);
  const WR = `/api/rooms/${r.roomId}/ws`;
  const c = connect(`${WR}?role=control&key=${r.controlKey}&device=A&take=1`);
  await c.wait((m) => m.t === 'feed' && m.full);
  const sc = connect(`${WR}?role=screen&key=${r.screenKey}`);
  await sc.wait((m) => m.t === 'feed' && m.full);
  const J = [1, 2, 3, 4, 5].map((n) => connect(`${WR}?role=judge&seat=${n}&token=${r.seats[n - 1].token}&device=ev${n}`));
  for (const j of J) await j.wait((m) => m.t === 'judge');
  const has = (type, pred = () => true) => (m) => m.t === 'feed' && !!m.events?.some((e) => e.type === type && pred(e));
  let vid = 0;
  const vote = (n) => J[n - 1].req({ t: 'vote', voteId: `ev${n}-${++vid}` });
  const st = () => c.last('feed').state;

  await intent(c, { type: 'startMatch' });
  await intent(c, { type: 'startTopic' });
  await intent(c, { type: 'setSpeaker', speaker: 'pro' });

  // 手动出卡 + 警报里取消
  ok((await intent(c, { type: 'triggerEvent', card: 'lock' })).ok, `${E} 主控按 E 出一张（发言锁定）`);
  ok(!!(await sc.wait(has('evAlarm')).catch(() => null)), `${E} 大屏收到警报`);
  ok((await intent(c, { type: 'cancelEvent' })).ok, `${E} 警报响着时 Esc 取消`);
  ok(!!(await sc.wait(has('evCancel')).catch(() => null)), `${E} 大屏收到取消`);
  ok(!(await intent(c, { type: 'cancelEvent' })).ok, `${E} 没有警报时再取消：拒绝`);

  // 再出一张，等服务器闹钟揭晓
  const t0 = Date.now();
  ok((await intent(c, { type: 'triggerEvent', card: 'lock' })).ok, `${E} 再出一张发言锁定`);
  const rev = await sc.wait(has('evReveal', (e) => e.card === 'lock'), 6000).catch(() => null);
  ok(!!rev, `${E} 服务器闹钟到点揭晓：发言锁定（按 E 之后 ${Date.now() - t0} 毫秒）`);
  const busy = await intent(c, { type: 'triggerEvent' });
  ok(!busy.ok && busy.reason === 'busy', `${E} 揭晓中再按 E：拒绝（${busy.reason}）`);
  const lk = await intent(c, { type: 'setSpeaker', speaker: 'con' });
  ok(!lk.ok && lk.reason === 'locked', `${E} 锁定中换反方发言：拒绝（${lk.reason}）`);
  ok(!!(await sc.wait(has('evLive'), 9000).catch(() => null)), `${E} 停表结束，大屏收到「生效」（按 E 之后 ${Date.now() - t0} 毫秒）`);
  ok((await vote(1)).ok && (await vote(2)).ok, `${E} 评委 1、2 各投一票`);
  ok(!!(await sc.wait(has('evEnd', (e) => e.why === 'unlocked')).catch(() => null)), `${E} 拿够 2 票：解锁`);
  ok((await intent(c, { type: 'setSpeaker', speaker: 'con' })).ok && (await intent(c, { type: 'setSpeaker', speaker: 'pro' })).ok, `${E} 解锁以后可以换人`);

  // 白金时刻放到第二题（票数从 0 开始）：评委 1 先把手里的 3 票投完
  ok((await intent(c, { type: 'forceClear' })).ok && (await intent(c, { type: 'next' })).ok && (await intent(c, { type: 'startTopic' })).ok, `${E} 强制过关，开第二题`);
  await intent(c, { type: 'setSpeaker', speaker: 'pro' });
  ok((await vote(1)).ok && (await vote(1)).ok && (await vote(1)).ok, `${E} 评委 1 把 3 票投完`);
  const used = await vote(1);
  ok(!used.ok && used.reason === 'no-votes', `${E} 平时票用完了再投：拒绝（${used.reason}）`);
  ok((await intent(c, { type: 'triggerEvent', card: 'platinum' })).ok, `${E} 出一张白金时刻`);
  ok(!!(await sc.wait(has('evReveal', (e) => e.card === 'platinum'), 6000).catch(() => null)), `${E} 揭晓：白金时刻`);
  await sc.wait(has('evLive', (e) => e.card === 'platinum'), 9000).catch(() => null);
  const before = st().voteCount;
  ok((await vote(1)).ok, `${E} 白金时刻：票用完的评委 1 照样能投`);
  const fast = await vote(1);
  ok(!fast.ok && fast.reason === 'too-fast', `${E} 评委 1 马上再投：拒绝（${fast.reason}），两票隔 3 秒`);
  for (const n of [2, 3, 4, 5]) await vote(n);
  await sleep(200);
  const s1 = st();
  ok(s1.judges.find((j) => j.seat === 1).votes === 0 && s1.voteCount === before + 5 && s1.phase === 'PLAY', `${E} 5 票计入，评委 1 手里还是 0 票，还没过线（窗口 5 / 10）`);
  await sleep(3100);
  ok((await vote(1)).ok, `${E} 隔了 3 秒，评委 1 又能投`);
  for (const n of [2, 3, 4, 5]) await vote(n);
  await sleep(200);
  const crossed = sc.msgs.some(has('crossed'));
  ok(st().phase === 'BONUS' && crossed && st().voteCount < 14, `${E} 60 秒发言里拿到 10 票（总票数 27 的 1/3 以上）：过线，这道题一共 ${st().voteCount} 票，不到平时的 14 票`);
  for (const x of [c, sc, ...J]) x.ws.close();
}

console.log(failed ? `\n${failed} 项没通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
