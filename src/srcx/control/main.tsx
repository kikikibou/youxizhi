// 「双人成行」主控台入口（/srcx/control.html）。单机和联网两种模式，见 app.tsx。
import '../fonts.css';
// 运行时的字（辩题、人名……）用的 Noto Sans SC 分片，见 style 里的 --sys
import '@fontsource-variable/noto-sans-sc';
import './parts.css';
import './layout.css';

import { render } from 'preact';
import { App, type Boot } from './app.tsx';
import { installErrorReport } from '../transport/report.ts';

// 公测：页面报错发给服务器的日志（不带个人信息，见 transport/report.ts）
installErrorReport();

const root = document.getElementById('app')!;
const q = new URLSearchParams(location.search);

async function start() {
  let initial: Boot | undefined;
  // 开发服务器里 ?demo=<场景>：摆一个内存里的房间给截图用（不存盘、不广播）
  if (import.meta.env.DEV && q.has('demo')) {
    const { demoBoot } = await import('./demo.ts');
    initial = demoBoot(q.get('demo') || 'play', q);
  }
  render(<App initial={initial} />, root);
}

void start();
