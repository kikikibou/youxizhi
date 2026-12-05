/**
 * 房间服务器的地址（联网模式、问题回报都用它）。
 * ?api= 可以指定；本机开发连 127.0.0.1:18790（wrangler dev）；
 * 页面本身就在房间服务器的域名上时（测试链接）用同源；其他情况（正式站）连 srcx.yxzzxy.com。
 */
export function apiBase(): string {
  const q = new URLSearchParams(location.search).get('api');
  if (q) return q.replace(/\/$/, '');
  const h = location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]') return 'http://127.0.0.1:18790';
  if (h.startsWith('srcx.')) return location.origin;
  return 'https://srcx.yxzzxy.com';
}
