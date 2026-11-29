// 评委端入口（spec v0.2 §10.2）。界面见 app.tsx，演示模式见 demo.ts。
import '../fonts-judge.css';
// 运行时的字（辩题、人名……）用的 Noto Sans SC 分片，见 style 里的 --sys
import '@fontsource-variable/noto-sans-sc';
import './judge.css';

import { render } from 'preact';
import { App } from './app.tsx';

render(<App />, document.getElementById('app')!);
