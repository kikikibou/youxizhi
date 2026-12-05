import { defineConfig } from 'vite';

// 「双人成行」的单独打包（只打 srcx/ 的页面）。和主站分开，是因为评委用各种手机的微信打开，语法要降到老内核也认得。两种用法：
// - 正式站：npm run build 的第二步（主站先打进 dist/），不带 SRCX_OUT，打进同一个 dist/（页面在 dist/srcx/），不清空 dist/。
// - 测试版：node srcx-server/scripts/deploy.mjs 带 SRCX_OUT=srcx-server/public/<不公开的路径>/，清空重打，由房间服务器的静态资源提供。
export default defineConfig(() => {
  const test = !!process.env.SRCX_OUT;
  const outDir = process.env.SRCX_OUT || 'dist';
  return {
    base: './',
    // 正式站：public/ 主站那一步已经复制过了
    ...(test ? {} : { publicDir: false }),
    oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
    build: {
      // 评委用各种手机的微信打开：语法降到老一点的 iOS / 安卓内核也认得（运行时 API 另外注意，见 engine.ts 的 clone）
      target: ['es2019', 'safari13', 'chrome80'],
      outDir,
      emptyOutDir: test,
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
