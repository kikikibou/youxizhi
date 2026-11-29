// 评委端入口（spec v0.2 §10.2）。界面见 app.tsx，演示模式见 demo.ts。
import '../fonts.css';
import './judge.css';

import { render } from 'preact';
import { App } from './app.tsx';

render(<App />, document.getElementById('app')!);
