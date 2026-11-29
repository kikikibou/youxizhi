/**
 * 名单：双方辩手和每位评委的名字、照片。照片在本机压到长边 320px、JPEG 0.8 再存（单机模式的 localStorage 只有几 MB）。
 * 名字在输入框失焦或按回车时才提交，免得每敲一个字记一条日志。
 */

import { useEffect, useRef, useState } from 'preact/hooks';
import type { Person, RoomDoc, Roster } from '../room/doc.ts';
import type { Ctl } from './ctl.ts';
import { shrinkPhoto } from './util.ts';
import { Eng, Lamp, Panel, Stk } from './ui.tsx';

export function RosterPanel({ doc, ctl, compact }: { doc: RoomDoc; ctl: Ctl; compact?: boolean }) {
  const r = doc.roster;
  const save = async (next: Roster) => {
    const res = await ctl.host.setRoster(next);
    if (!res.ok) ctl.msg('reject', res.message ?? '名单没有存上');
    else if (ctl.host.saveError) ctl.msg('reject', `存盘失败：${ctl.host.saveError}`);
  };
  const body = (
    <>
      <div class="rs-group">
        <TitleRow title={r.title ?? ''} locked={ctl.locked} onChange={(title) => save({ ...r, title: title || undefined })} />
      </div>
      <div class="rs-group">
        <PersonRow tag="A" role="正方" person={r.pro} locked={ctl.locked} ctl={ctl} onChange={(p) => save({ ...r, pro: p })} />
        <PersonRow tag="B" role="反方" person={r.con} locked={ctl.locked} ctl={ctl} onChange={(p) => save({ ...r, con: p })} />
      </div>
      <div class="rs-group">
        {r.judges.map((j, i) => (
          <PersonRow
            key={i}
            tag={String(i + 1).padStart(2, '0')}
            role="评委"
            person={j}
            locked={ctl.locked}
            ctl={ctl}
            onChange={(p) => save({ ...r, judges: r.judges.map((x, k) => (k === i ? p : x)) })}
          />
        ))}
      </div>
      {ctl.host.saveError ? (
        <div class="chk">
          <Lamp tone="red" on>
            存盘
          </Lamp>
          <span>
            {ctl.host.mode === 'local' ? '存盘失败' : '和服务器'}：{ctl.host.saveError}
            {ctl.host.mode === 'local' ? '。可能是照片太多、本机存储满了：删掉几张照片再试' : ''}
          </span>
        </div>
      ) : null}
      <p class="note">照片会在本机缩小（长边 320 像素）再存；大屏上统一显示成冷色单色。</p>
    </>
  );
  if (compact) return <div class="rs">{body}</div>;
  return (
    <Panel class="sp sp-roster rs" label={<Eng cn="名单" en="CREW · JUDGES" />}>
      {body}
    </Panel>
  );
}

/** 比赛名：大屏入场画面的大字。空着 = 「双人成行」 */
function TitleRow({ title, onChange, locked }: { title: string; onChange: (t: string) => void; locked: boolean }) {
  const [v, setV] = useState(title);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setV(title);
  }, [title]);
  const commit = () => {
    editing.current = false;
    const t = v.trim();
    if (t !== title) onChange(t);
  };
  return (
    <div class="pr pr-t">
      <Stk n="T">比赛名</Stk>
      <input
        class="inp pr-name"
        value={v}
        disabled={locked}
        maxLength={30}
        placeholder="双人成行"
        title="大屏入场画面显示的大字；空着就显示「双人成行」"
        onFocus={() => (editing.current = true)}
        onInput={(e) => setV((e.target as HTMLInputElement).value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.isComposing) (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setV(title);
            editing.current = false;
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
    </div>
  );
}

function PersonRow({ tag, role, person, onChange, locked, ctl }: { tag: string; role: string; person: Person; onChange: (p: Person) => void; locked: boolean; ctl: Ctl }) {
  const [name, setName] = useState(person.name);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // 名单从外面变了（另一台设备、撤销……）时跟上，除非正在改
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setName(person.name);
  }, [person.name]);

  const commit = () => {
    editing.current = false;
    const v = name.trim();
    if (!v) {
      setName(person.name);
      return;
    }
    if (v !== person.name) onChange({ ...person, name: v });
  };
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const photo = await shrinkPhoto(f);
      onChange({ ...person, photo });
    } catch (e) {
      ctl.msg('reject', `照片读不了：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  return (
    <div class="pr">
      <Stk n={tag}>{role}</Stk>
      <button
        type="button"
        class={`pr-ph ${person.photo ? 'has' : ''}`}
        disabled={locked || busy}
        title={person.photo ? '换照片' : '上传照片'}
        onClick={() => file.current?.click()}
      >
        {person.photo ? <img src={person.photo} alt="" /> : <span>{busy ? '…' : '照片'}</span>}
      </button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => pick((e.target as HTMLInputElement).files?.[0])} />
      <input
        class="inp pr-name"
        value={name}
        disabled={locked}
        maxLength={24}
        onFocus={() => (editing.current = true)}
        onInput={(e) => setName((e.target as HTMLInputElement).value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.isComposing) (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            setName(person.name);
            editing.current = false;
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      {person.photo && !locked ? (
        <button type="button" class="pr-x" title="去掉照片" onClick={() => onChange({ name: person.name })}>
          ×
        </button>
      ) : (
        <span class="pr-x-sp" />
      )}
    </div>
  );
}
