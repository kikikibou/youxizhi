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
console.log(failed ? `\n${failed} 项没通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
