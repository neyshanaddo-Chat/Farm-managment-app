import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronRight, Minus, Plus, Search, Trash2, X } from 'lucide-react';

export const day = (v?: string | null) => (v ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : null);
export const today = () => new Date().toISOString().slice(0, 10);
export const num = (n: number) => n.toLocaleString('en-GB');
/** Shows a value, or says plainly that nobody has entered it yet. */
export const Known = ({ v, none = 'Not recorded' }: { v: ReactNode; none?: string }) => (v === null || v === undefined || v === '' ? <span className="unset">{none}</span> : <>{v}</>);

export function Empty({ art, title, children, action }: { art?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty">{art && <span className="empty-art">{art}</span>}<b>{title}</b>{children && <p>{children}</p>}{action}</div>;
}
export const Panel = ({ title, aside, children, className = '' }: { title?: string; aside?: ReactNode; children: ReactNode; className?: string }) => <section className={`panel ${className}`}>{title && <header className="panel-head"><h2>{title}</h2>{aside}</header>}{children}</section>;
export function Row({ art, title, sub, value, onClick }: { art?: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode; onClick?: () => void }) {
  const inner = <>{art && <span className="row-art">{art}</span>}<span className="grow"><b>{title}</b>{sub && <small>{sub}</small>}</span>{value !== undefined && <strong>{value}</strong>}{onClick && <ChevronRight className="chev" size={20} />}</>;
  return onClick ? <button className="row" onClick={onClick}>{inner}</button> : <div className="row">{inner}</div>;
}
export const Tile = ({ art, label, badge, level = 'bad', warn, sub, onClick }: { art: ReactNode; label: string; badge?: number; level?: 'bad' | 'warn' | 'ok'; warn?: string; sub?: string; onClick: () => void }) => <button className="tile" onClick={onClick}>{!!badge && <i className={`badge ${level}`}>{badge}</i>}{warn && <i className="dot warn corner" role="img" aria-label={warn} title={warn} />}<span className="tile-art">{art}</span><b>{label}</b>{sub && <small>{sub}</small>}</button>;

/** A list of records: cards on a phone, a table on a computer. */
export type Rec = { id: string; art: ReactNode; title: ReactNode; name?: string; lines: ReactNode[]; cells: ReactNode[]; open?: () => void; remove?: () => void };
const Bin = ({ r }: { r: { name?: string; remove?: () => void } }) => <button className="icon bin" onClick={r.remove} aria-label={`Remove ${r.name ?? 'this'}`}><Trash2 size={20} /></button>;
export function Records({ heads, rows, empty }: { heads: string[]; rows: Rec[]; empty: ReactNode }) {
  if (!rows.length) return <>{empty}</>;
  return <>
    <div className="cards phone-only">{rows.map((r) => {
      const inner = <><span className="row-art">{r.art}</span><span className="grow"><b>{r.title}</b>{r.lines.map((l, i) => <small key={i}>{l}</small>)}</span>{r.open && <ChevronRight className="chev" size={20} />}</>;
      return r.open ? <button className="card" key={r.id} onClick={r.open}>{inner}</button> : <article className="card" key={r.id}>{inner}{r.remove && <Bin r={r} />}</article>;
    })}</div>
    <Table heads={heads} rows={rows} className="desk-only" />
  </>;
}
export function Table({ heads, rows, className = '' }: { heads: string[]; rows: { id: string; name?: string; cells: ReactNode[]; open?: () => void; remove?: () => void }[]; className?: string }) {
  return <div className={`table-wrap ${className}`}><table><thead><tr>{heads.map((h) => <th key={h}>{h}</th>)}{rows.some((r) => r.remove) && <th><span className="sr">Remove</span></th>}</tr></thead><tbody>{rows.map((r) => <tr key={r.id}>{r.cells.map((c, i) => <td key={i}>{i === 0 && r.open ? <button className="cell-link" onClick={r.open}>{c}</button> : c}</td>)}{r.remove && <td className="bin-cell"><Bin r={r} /></td>}</tr>)}</tbody></table></div>;
}
export const SearchBox = ({ value, set, label, count }: { value: string; set: (v: string) => void; label: string; count: string }) => <div className="toolbar"><label className="search"><Search size={18} /><input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => set(e.target.value)} /></label><small>{count}</small></div>;

export function Donut({ done, inProgress, total }: { done: number; inProgress: number; total: number }) {
  const r = 52, c = 2 * Math.PI * r, a = total ? done / total : 0, b = total ? inProgress / total : 0, pct = Math.round(a * 100);
  return <div className="donut-row">
    <div className="donut" role="img" aria-label={`${pct}% of today's jobs completed`}><svg viewBox="0 0 130 130" aria-hidden="true"><circle cx="65" cy="65" r={r} />{a > 0 && <circle cx="65" cy="65" r={r} className="d-done" strokeDasharray={`${a * c} ${c}`} />}{b > 0 && <circle cx="65" cy="65" r={r} className="d-doing" strokeDasharray={`${b * c} ${c}`} strokeDashoffset={-a * c} />}</svg><span><b>{pct}%</b><small>completed</small></span></div>
    <ul className="legend"><li className="l-done">Completed <b>{done}</b></li><li className="l-doing">In progress <b>{inProgress}</b></li><li className="l-wait">To do <b>{Math.max(0, total - done - inProgress)}</b></li></ul>
  </div>;
}
/** Births and deaths in each of the last six months, counted from the records people entered. */
export function MonthBars({ births, deaths }: { births: { on: string; n: number }[]; deaths: { on: string; n: number }[] }) {
  const now = new Date(), months = [5, 4, 3, 2, 1, 0].map((i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)));
  const sum = (l: { on: string; n: number }[], m: Date) => l.filter((x) => x.on.slice(0, 7) === m.toISOString().slice(0, 7)).reduce((t, x) => t + x.n, 0);
  const data = months.map((m) => ({ name: m.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }), b: sum(births, m), d: sum(deaths, m) })), top = Math.max(1, ...data.flatMap((x) => [x.b, x.d]));
  if (!data.some((x) => x.b || x.d)) return <Empty title="Nothing to chart yet">This fills in from the births and deaths you record.</Empty>;
  return <figure className="bars">
    <div className="bar-grid">{data.map((x) => <div className="bar-month" key={x.name} role="img" aria-label={`${x.name}: ${x.b} born alive, ${x.d} deaths`}><div className="bar-pair">{([['b', x.b], ['d', x.d]] as const).map(([k, v]) => <span key={k} className={`bar bar-${k}`} style={{ height: `${(v / top) * 100}%` }}>{v > 0 && <i>{v}</i>}</span>)}</div><small>{x.name}</small></div>)}</div>
    <figcaption><span className="key-b">Born alive</span><span className="key-d">Deaths</span></figcaption>
  </figure>;
}

export function Sheet({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', onKey); document.body.classList.add('locked');
    return () => { removeEventListener('keydown', onKey); document.body.classList.remove('locked'); };
  }, [close]);
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-label={title}><header><h2>{title}</h2><button className="icon" onClick={close} aria-label="Close"><ArrowLeft className="sheet-back" size={24} /><X className="sheet-x" size={24} /></button></header>{children}</section></div>;
}
export const Field = ({ label, need, children }: { label: string; need?: boolean; children: ReactNode }) => <label className="form-field"><span>{label}{need && <em> *</em>}</span>{children}</label>;
/** A number with big minus and plus buttons. Starts empty when the person must fill it in. */
export function Stepper({ name, label, start = '', min = 0, need }: { name: string; label: string; start?: string; min?: number; need?: boolean }) {
  const [v, setV] = useState(start);
  const move = (by: number) => setV(v === '' ? String(min) : String(Math.max(min, Number(v) + by)));
  return <div className="stepper-row"><span>{label}{need && <em> *</em>}</span><div className="stepper"><button type="button" aria-label={`${label}: one less`} onClick={() => move(-1)}><Minus size={20} /></button><input name={name} aria-label={label} type="number" inputMode="numeric" min={min} required={need} value={v} onChange={(e) => setV(e.target.value)} /><button type="button" aria-label={`${label}: one more`} onClick={() => move(1)}><Plus size={20} /></button></div></div>;
}
