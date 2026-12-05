// 「双人成行」入口页（/srcx/）：开设房间、赛制介绍、使用教程。内容写在 srcx/index.html 里，这里只带上样式。
// 旧的大屏链接（?room=、?demo …）由 index.html 头上那段脚本转到 ./screen.html，不会走到这里。
import '../fonts.css';
import '../control/parts.css';
import './style.css';
import { installErrorReport } from '../transport/report.ts';

// 公测：页面报错发给服务器的日志（不带个人信息，见 transport/report.ts）
installErrorReport();
