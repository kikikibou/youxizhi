import { defineConfig } from 'vite';

// 「双人成行」测试版的单独打包：只打 srcx/ 的四个页面（大屏、主控台、评委端、音效试听），
// 输出到 srcx-server/public/<不公开的路径>/，由房间服务器（Cloudflare Worker 的静态资源）提供。
// 用法：node srcx-server/scripts/build-test.mjs（它会读本机的不公开路径，再调用这份配置）。
export default defineConfig(() => {
  const outDir = process.env.SRCX_OUT;
  if (!outDir) throw new Error('缺少 SRCX_OUT：请用 node srcx-server/scripts/build-test.mjs 打包');
  return {
    base: './',
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    build: {
      // 评委用各种手机的微信打开：语法降到老一点的 iOS / 安卓内核也认得（运行时 API 另外注意，见 engine.ts 的 clone）
      target: ['es2019', 'safari13', 'chrome80'],
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        input: {
          // 入口页（开设房间、赛制介绍、使用教程）
          srcx: 'srcx/index.html',
          srcxRules: 'srcx/rules.html',
          srcxGuide: 'srcx/guide.html',
          // 规则动画（放给观众看）
          srcxExplain: 'srcx/explain.html',
          srcxScreen: 'srcx/screen.html',
          srcxControl: 'srcx/control.html',
          srcxJudge: 'srcx/judge.html',
          // 观众投票（开了观众投票的联网房间，观众扫大屏上的二维码进来）
          srcxAudience: 'srcx/audience.html',
          // 音效候选的试听页（站主挑一套给大屏用）
          srcxSounds: 'srcx/sounds.html',
          srcxTour: 'srcx/tour.html',
          srcxSim: 'srcx/sim.html',
        },
      },
    },
  };
});
