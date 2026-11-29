// 引擎跑在三个地方：浏览器（单机模式）、Cloudflare Workers（房间服务器）、Node（测试）。
// 三处都有 structuredClone，但 es2023 的 lib 里没有它的类型，这里补一句声明。
declare function structuredClone<T>(value: T): T;
