/** 房间文档：题库解析、立场字和引擎题号对得上、日志只追加、名单跟着评委人数伸缩。 */

import { describe, expect, it } from 'vitest';
import { dispatch, newDoc, parseTopics, recentEvents, setRoster } from '../doc.ts';

const TEXT = ['AI 时代，学一门外语还有没有必要｜有必要｜没必要', '', '  只有题目的一行  ', '如果可以删除一段记忆，你会删吗|会删|不删'].join('\n');

describe('题库', () => {
  it('一行一题，空行跳过；立场字按引擎的题号（t1、t2……）记', () => {
    const { topics, stances } = parseTopics(TEXT);
    expect(topics).toEqual(['AI 时代，学一门外语还有没有必要', '只有题目的一行', '如果可以删除一段记忆，你会删吗']);
    expect(stances).toEqual({ t1: ['有必要', '没必要'], t3: ['会删', '不删'] });
  });

  it('引擎抽到的题和立场字对得上', () => {
    const r = newDoc({ topicsText: TEXT, seed: 3, now: 0, id: 'r1' });
    if (!r.ok) throw new Error(r.message);
    let doc = dispatch(r.doc, { type: 'startMatch' }, 10).doc;
    const seen = new Map<string, string>();
    for (let i = 0; i < 3; i++) {
      seen.set(doc.state.topic!.id, doc.state.topic!.text);
      const next = dispatch(doc, { type: 'redraw' }, 20 + i);
      if (!next.result.ok) break;
      doc = next.doc;
    }
    expect(seen.get('t1')).toBe('AI 时代，学一门外语还有没有必要');
    expect(seen.get('t3')).toBe('如果可以删除一段记忆，你会删吗');
    expect(doc.stances.t3).toEqual(['会删', '不删']);
  });

  it('入场阶段重新贴题库，立场字跟着换', () => {
    const r = newDoc({ topicsText: TEXT, seed: 3, now: 0, id: 'r1' });
    if (!r.ok) throw new Error(r.message);
    const d = dispatch(r.doc, { type: 'setPoolText', text: '新题｜甲｜乙' }, 5).doc;
    expect(d.state.pool.map((t) => t.text)).toEqual(['新题']);
    expect(d.stances).toEqual({ t1: ['甲', '乙'] });
  });
});

describe('日志（§12）', () => {
  it('只追加、序号连续；意图和引擎发出的事件都记，被拒绝的意图带原因', () => {
    const r = newDoc({ topicsText: TEXT, seed: 1, now: 0, id: 'r1' });
    if (!r.ok) throw new Error(r.message);
    let d = r.doc;
    d = dispatch(d, { type: 'startMatch' }, 1000).doc;
    d = dispatch(d, { type: 'startTopic' }, 2000).doc;
    const earlier = d.log.slice();
    d = dispatch(d, { type: 'skip', side: 'pro' }, 3000).doc;
    d = dispatch(d, { type: 'skip', side: 'pro' }, 4000).doc; // 抽题阶段不能跳题
    expect(d.log.slice(0, earlier.length)).toEqual(earlier); // 旧的条目一条都没变
    expect(d.log.length).toBeGreaterThan(earlier.length);
    expect(d.log.map((e) => e.seq)).toEqual(d.log.map((_, i) => i + 1));
    const rejected = d.log.filter((e) => e.type === 'intent' && e.payload.ok === false);
    expect(rejected.at(-1)?.payload.reason).toBe('phase');
    expect(d.log.some((e) => e.type === 'skip')).toBe(true);
  });

  it('代投记成带 manual 的 vote，带当时和 3 秒前的发言方', () => {
    const r = newDoc({ topicsText: TEXT, seed: 1, now: 0, id: 'r1' });
    if (!r.ok) throw new Error(r.message);
    let d = r.doc;
    d = dispatch(d, { type: 'startMatch' }, 0).doc;
    d = dispatch(d, { type: 'startTopic' }, 0).doc;
    d = dispatch(d, { type: 'setSpeaker', speaker: 'pro' }, 1000).doc;
    d = dispatch(d, { type: 'setSpeaker', speaker: 'con' }, 5000).doc;
    d = dispatch(d, { type: 'proxyVote', seat: 2, voteId: 'x' }, 6000).doc;
    const v = d.log.find((e) => e.type === 'vote')!;
    expect(v.payload).toMatchObject({ seat: 2, manual: true, phase: 'PLAY', speaker: 'con', speaker3sAgo: 'pro' });
    expect(recentEvents(d, 5500).map((e) => e.type)).toContain('vote');
  });
});

describe('名单', () => {
  it('改评委人数时名单跟着伸缩，已有的名字保留', () => {
    const r = newDoc({ topicsText: TEXT, seed: 1, now: 0, id: 'r1' });
    if (!r.ok) throw new Error(r.message);
    let d = setRoster(r.doc, { ...r.doc.roster, judges: r.doc.roster.judges.map((j, i) => ({ ...j, name: `甲${i + 1}` })) }, 1);
    d = dispatch(d, { type: 'setJudgeCount', judgeCount: 5 }, 2).doc;
    expect(d.roster.judges.map((j) => j.name)).toEqual(['甲1', '甲2', '甲3', '甲4', '甲5']);
    d = dispatch(d, { type: 'setJudgeCount', judgeCount: 6 }, 3).doc;
    expect(d.roster.judges.map((j) => j.name)).toEqual(['甲1', '甲2', '甲3', '甲4', '甲5', '评委 6']);
  });
});
