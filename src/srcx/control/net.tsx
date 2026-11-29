/**
 * 联网房间的信息：房间号、主控口令（请另存一份）、大屏链接、每个座位的专属链接和二维码、座位绑定 / 在线、重置座位、接管。
 * 座位码只在主控台上显示（spec §10.2），大屏不显示。
 */

import { useMemo } from 'preact/hooks';
import { renderSVG } from 'uqr';
import type { RoomDoc } from '../room/doc.ts';
import type { SeatStatus } from '../shared/protocol.ts';
import type { NetInfo } from '../transport/host.ts';
import { pageUrl, type RemoteHost } from '../transport/remote.ts';
import type { Ctl } from './ctl.ts';
import { copyText, type RemoteCreds } from './util.ts';
import { Dot, Eng, Key, Lamp, Panel, Stk } from './ui.tsx';

export const LINK_NAME: Record<NetInfo['link'], string> = {
  connecting: '连接中',
  open: '已连接',
  reconnecting: '重连中',
  closed: '已断开',
};

export function screenLink(creds: RemoteCreds | null, net?: NetInfo | null): string | null {
  const key = creds?.screenKey ?? net?.screenKey;
  const room = creds?.roomId ?? net?.roomId;
  return key && room ? pageUrl('screen.html', { room, key }) : null;
}

/** 座位 token：服务器在座位状态里发给主控台；建房那台电脑还记着建房时的 */
export function seatToken(net: NetInfo | null, creds: RemoteCreds | null, seat: number): string | null {
  const s = net?.seats.find((x) => x.seat === seat) as SeatStatus | undefined;
  return s?.token ?? creds?.seats?.find((x) => x.seat === seat)?.token ?? null;
}

export function seatLink(roomId: string, seat: number, token: string): string {
  return pageUrl('judge.html', { room: roomId, seat, token });
}

export function Qr({ text, class: cls }: { text: string; class?: string }) {
  const svg = useMemo(() => renderSVG(text, { border: 1, whiteColor: '#FFFFFF', blackColor: '#15191C' }), [text]);
  return <span class={`qr ${cls ?? ''}`} dangerouslySetInnerHTML={{ __html: svg }} />;
}

async function copy(ctl: Ctl, text: string, what: string) {
  const ok = await copyText(text);
  ctl.msg(ok ? 'ok' : 'reject', ok ? `已复制${what}` : '复制失败：浏览器不允许，请手动选中复制');
}

/** 房间号、口令、大屏链接 */
export function RoomCard({ ctl, doc }: { ctl: Ctl; doc: RoomDoc }) {
  const host = ctl.host as RemoteHost;
  const net = host.net;
  const creds = ctl.creds;
  const screen = screenLink(creds, net);
  return (
    <Panel class="sp sp-room" label={<Eng cn="房间" en="ROOM · NETWORK" />}>
      <div class="rm-grid">
        <span class="rm-l">房间号</span>
        <span class="rm-v rm-id">{net.roomId}</span>
        <span />
        <span class="rm-l">主控口令</span>
        <span class="rm-v rm-key">{creds?.controlKey ?? '—'}</span>
        <Key size="s" onPress={() => creds && copy(ctl, creds.controlKey, '主控口令')}>
          复制
        </Key>
        <span />
        <span class="rm-warn" style={{ gridColumn: 'span 2' }}>
          <Stk n="!" yellow>
            请另存一份
          </Stk>
          换电脑时凭房间号和这个口令接管主控台
        </span>
        <span class="rm-l">大屏</span>
        <span class="rm-v rm-url">{screen ?? '这台电脑没有大屏口令（不是在这里建的房）'}</span>
        {screen ? (
          <Key size="s" onPress={() => copy(ctl, screen, '大屏链接')}>
            复制
          </Key>
        ) : (
          <span />
        )}
        <span class="rm-l">机房</span>
        <span class="rm-v">{net.colo || '—'}</span>
        <span />
      </div>
      <div class="rm-status">
        <Lamp tone={net.link === 'open' ? 'green' : net.link === 'closed' ? 'red' : 'amber'} on>
          {LINK_NAME[net.link]}
        </Lamp>
        <Lamp tone={net.canControl ? 'green' : 'amber'} on>
          {net.canControl ? '有操作权' : '只读'}
        </Lamp>
        {!net.canControl && net.link === 'open' ? <TakeoverKey ctl={ctl} /> : null}
      </div>
      {doc.state ? null : <p class="note">正在等服务器发来房间状态…</p>}
    </Panel>
  );
}

export function TakeoverKey({ ctl }: { ctl: Ctl }) {
  const host = ctl.host as RemoteHost;
  return (
    <Key
      lit="orange"
      onPress={async () => {
        const r = await host.takeover();
        ctl.msg(r.ok ? 'ok' : 'reject', r.ok ? '已接管：原来的主控台变成只读' : (r.message ?? '接管失败'));
      }}
    >
      接管操作权
    </Key>
  );
}

/** 每个座位：链接、二维码、绑定 / 在线、重置 */
export function SeatsCard({ ctl, doc, judgeCount }: { ctl: Ctl; doc: RoomDoc; judgeCount: number }) {
  const host = ctl.host as RemoteHost;
  const net = host.net;
  const rows = Array.from({ length: judgeCount }, (_, i) => i + 1);
  const bound = net.seats.filter((s) => s.seat <= judgeCount && s.bound).length;
  const online = net.seats.filter((s) => s.seat <= judgeCount && s.online).length;
  return (
    <Panel class="sp sp-seats" label={<Eng cn="座位" en="SEATS · §10.2" />}>
      <p class="note">
        每个座位一个专属链接，第一台打开的手机绑定这个座位。座位码只在这里显示：点二维码放大给评委扫，或者复制链接私下发。已入座 <b>{bound}</b> / {judgeCount}，在线 <b>{online}</b>。
      </p>
      <div class="st-list">
        {rows.map((seat) => {
          const st = net.seats.find((x) => x.seat === seat);
          const token = seatToken(net, ctl.creds, seat);
          const link = token ? seatLink(net.roomId, seat, token) : null;
          const name = doc.roster.judges[seat - 1]?.name ?? `评委 ${seat}`;
          return (
            <div class="st" key={seat}>
              <Stk n={String(seat).padStart(2, '0')} />
              <span class="st-name">{name}</span>
              <span class="st-state">
                <Dot tone={st?.online ? 'green' : st?.bound ? 'white' : 'off'} />
                {st ? (st.bound ? (st.online ? '在线' : '离线') : '未绑定') : '—'}
              </span>
              {link ? (
                <button type="button" class="st-qr" title="放大二维码" onClick={() => ctl.open({ k: 'qr', seat })}>
                  <Qr text={link} />
                </button>
              ) : (
                <span class="st-qr st-qr-none">无链接</span>
              )}
              <span class="st-k">
                <Key size="s" onPress={() => (link ? copy(ctl, link, `${seat} 号座位链接`) : ctl.msg('reject', '还没拿到这个座位的链接'))}>
                  复制链接
                </Key>
                <Key
                  size="s"
                  locked={ctl.locked}
                  onPress={() =>
                    ctl.open({
                      k: 'confirm',
                      title: `重置 ${seat} 号座位`,
                      body: `${seat} 号座位和现在这台手机解除绑定，下一台打开链接的手机重新绑定。评委手里的票不变。`,
                      ok: '重置座位',
                      run: async () => {
                        const r = await host.resetSeat(seat);
                        ctl.msg(r.ok ? 'ok' : 'reject', r.ok ? `${seat} 号座位已重置` : (r.message ?? '重置失败'));
                      },
                    })
                  }
                >
                  重置
                </Key>
              </span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/** 放大的座位二维码 */
export function SeatQr({ ctl, doc, seat }: { ctl: Ctl; doc: RoomDoc; seat: number }) {
  const net = ctl.host.net;
  const token = seatToken(net, ctl.creds, seat);
  if (!net || !token) return <p>还没拿到这个座位的链接。</p>;
  const link = seatLink(net.roomId, seat, token);
  return (
    <div class="qr-big">
      <Qr text={link} class="qr-l" />
      <div class="qr-who">
        <Stk n={String(seat).padStart(2, '0')}>评委</Stk>
        <span class="qr-name">{doc.roster.judges[seat - 1]?.name ?? `评委 ${seat}`}</span>
      </div>
      <p class="note qr-url">{link}</p>
      <p class="note">请评委用微信扫码；微信里打不开时，复制链接到手机浏览器打开。</p>
    </div>
  );
}
