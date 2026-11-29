// 打包「双人成行」的测试版页面，部署房间服务器，打印测试链接。
// 用法（仓库根目录）：node srcx-server/scripts/deploy.mjs           打包 + 部署
//                    node srcx-server/scripts/deploy.mjs --build   只打包
//
// 测试版页面放在 https://srcx.yxzzxy.com/<不公开的路径>/srcx/ 下。路径是随机生成的，存在本机的
// srcx-server/.test-path（不进仓库：仓库是公开的）。要换一个路径（比如链接被别人知道了），删掉这个文件再部署一次。

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const server = join(root, 'srcx-server');
const pathFile = join(server, '.test-path');

if (!existsSync(pathFile)) {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  const secret = Array.from(randomBytes(20), (b) => alphabet[b % alphabet.length]).join('');
  writeFileSync(pathFile, secret + '\n');
}
const secret = readFileSync(pathFile, 'utf8').trim();

const run = (cmd, cwd = root) => execSync(cmd, { cwd, stdio: 'inherit', env: { ...process.env, SRCX_OUT: join(server, 'public', secret) } });

rmSync(join(server, 'public'), { recursive: true, force: true });
run('npx vite build -c vite.srcx.config.js --logLevel warn');

if (!process.argv.includes('--build')) {
  // 借 game/server 里装好的 wrangler；BUILD_ID 让房间知道服务器重启过（spec §11：恢复时一律暂停）
  const build = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  run(`npx wrangler deploy -c ../../srcx-server/wrangler.jsonc --var BUILD_ID:${build}`, join(root, 'game', 'server'));
}

const base = `https://srcx.yxzzxy.com/${secret}/srcx/`;
console.log('\n测试链接（不要公开）：');
console.log(`  主控台  ${base}control.html`);
console.log(`  入口    ${base}`);
console.log(`  大屏    ${base}screen            （联网时用主控台上给的大屏链接）`);
console.log(`  演示    ${base}screen?demo`);
console.log(`  导览    ${base}tour`);
console.log(`  规则动画 ${base}explain`);
console.log(`  模拟器  ${base}sim`);
console.log(`  观众页演示 ${base}audience?demo=vote        （真房间的观众链接在主控台和大屏的二维码上）`);
