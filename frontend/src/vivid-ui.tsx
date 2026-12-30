import {createContext, useContext, useEffect, useRef, type ReactNode, type Dispatch, type SetStateAction} from 'react'
import {countdown, dayKey, platforms, type Contest, type Platform, type Preferences, type Theme, type Workspace} from './vivid-service'

const paths:Record<string,string> = {
  home:'M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z', trophy:'M8 3h8v7a4 4 0 0 1-8 0zM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4m-4 3v5m-4 2h8',
  code:'m8 6-6 6 6 6m8-12 6 6-6 6m-2-15-4 18', calendar:'M5 4h14a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm2-2v5m10-5v5M3 10h18',
  palette:'M12 3a9 9 0 0 0 0 18h1.5a1.8 1.8 0 0 0 1.4-3c-.8-1 .1-2.5 1.4-2.5H18a3 3 0 0 0 3-3C21 7 17 3 12 3zM7.5 11h.01m3-4h.01m5 1h.01m2 4h.01',
  bell:'M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8m-8 12a2 2 0 0 0 4 0', user:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2',
  settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm0-6 2 3 3-.3 1 3 3 1v4l-3 1-1 3-3-.3-2 3-2-3-3 .3-1-3-3-1v-4l3-1 1-3 3 .3z', shield:'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM9 12l2 2 4-4',
  search:'M21 21l-4-4m2-6a8 8 0 1 1-16 0 8 8 0 0 1 16 0z', arrow:'M4 12h15m-6-6 6 6-6 6', external:'M7 17 17 7M7 7h10v10', down:'m6 9 6 6 6-6', left:'m15 6-6 6 6 6', right:'m9 6 6 6-6 6',
  clock:'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', bookmark:'M6 4h12v17l-6-4-6 4z', check:'m4 12 5 5L20 6', plus:'M12 5v14M5 12h14', close:'m6 6 12 12M6 18 18 6', menu:'M4 6h16M4 12h16M4 18h16',
  flame:'M12 22c-5 0-7-3-7-7 0-3 2-6 4-8 0 3 2 4 2 4 2-3 3-6 2-9 5 3 7 8 7 13 0 4-3 7-8 7zm0 0c-2 0-3-2-3-4s2-4 3-5c1 1 3 3 3 5s-1 4-3 4z',
  chart:'M4 4v16h16M8 15l4-5 3 2 5-6', bolt:'m13 2-9 12h7l-1 8 10-12h-7z', puzzle:'M3 4h7a2.5 2.5 0 1 1 5 0h5v6a2.5 2.5 0 1 1 0 5v5h-6a2.5 2.5 0 1 0-5 0H3v-6a2.5 2.5 0 1 0 0-5z',
  heart:'M20 5a5 5 0 0 0-8 2 5 5 0 0 0-8-2c-3 3 0 7 8 14 8-7 11-11 8-14z', note:'M5 3h14v13l-5 5H5zM8 8h8m-8 4h8', list:'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01', star:'M12 2l2.8 6 6.7 1-4.8 4.7 1.1 6.7-5.8-3.1-5.8 3.1 1.1-6.7L2.5 9l6.7-1z',
  edit:'m5 16 11-11 3 3L8 19H5zm9-9 3 3', trash:'M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 3v8m4-8v8', chrome:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zm-6 0a4 4 0 1 1-8 0 4 4 0 0 1 8 0zm-4-4h9.2M8.5 14l-4.6-8m11.6 8-4.6 8',
  globe:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM2 12h20m-10 10c-5-5-5-15 0-20 5 5 5 15 0 20z', sliders:'M4 7h16M4 17h16M9 4v6m6 4v6', logout:'M10 3H4v18h6m4-5 4-4-4-4m-6 4h13', moon:'M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5 8.5 8.5 0 1 0 20.5 14.5z', sun:'M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'
}
export function Icon({name,size=19,fill='none'}:{name:string;size?:number;fill?:string}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d={paths[name]??paths.bolt}/></svg>}
export const go = (route:string) => {window.location.hash=route}
export const routeOf = () => decodeURIComponent(location.hash.slice(1)).replace(/^\/+/,'') || 'home'
export const cx = (...values:(string|false|undefined)[]) => values.filter(Boolean).join(' ')
export const panel = 'rounded-[18px] border border-line bg-panel'
export const control = 'min-h-11 w-full rounded-[9px] border border-line bg-panel px-3 py-2 text-sm text-ink placeholder:text-muted'
export const label = 'text-sm font-semibold'
const styles={primary:'bg-brand text-[#25170d] border-transparent hover:brightness-95',ink:'bg-[#241e1a] text-white border-transparent hover:bg-[#44362d]',secondary:'bg-panel border-line text-ink hover:border-muted',ghost:'bg-transparent border-transparent text-ink hover:bg-paper'}
export function Btn({children,onClick,href,style='secondary',icon,after,className,external=false,submit=false,disabled=false,title,pressed}:{children?:ReactNode;onClick?:()=>void;href?:string;style?:keyof typeof styles;icon?:string;after?:string;className?:string;external?:boolean;submit?:boolean;disabled?:boolean;title?:string;pressed?:boolean}){
  const cls=cx('inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-[9px] border px-3.5 py-2 text-sm font-bold transition-colors disabled:opacity-50',styles[style],className)
  const body=<>{icon&&<Icon name={icon} size={17}/>} {children} {after&&<Icon name={after} size={16}/>}</>
  return href?<a className={cls} href={href} title={title} target={external?'_blank':undefined} rel={external?'noreferrer':undefined}>{body}</a>:<button type={submit?'submit':'button'} className={cls} title={title} aria-label={title} aria-pressed={pressed} onClick={onClick} disabled={disabled}>{body}</button>
}
export function Pill({children,tone='neutral'}:{children:ReactNode;tone?:string}) {const colors:Record<string,string>={neutral:'bg-paper text-muted border-line',orange:'bg-[#ffede1] text-[#833b18] border-transparent',pink:'bg-[#fce5ed] text-[#8a284e] border-transparent',blue:'bg-[#e8ebff] text-[#313d9d] border-transparent',green:'bg-[#e8f2df] text-[#355b30] border-transparent'};return <span className={cx('inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold',colors[tone]??colors.neutral)}>{children}</span>}
export function Select({value,onChange,options,name}:{value:string;onChange:(s:string)=>void;options:readonly (string|{value:string;label:string})[];name:string}) {return <select aria-label={name} className={control} value={value} onChange={e=>onChange(e.target.value)}>{options.map(x=>typeof x==='string'?<option key={x}>{x}</option>:<option key={x.value} value={x.value}>{x.label}</option>)}</select>}
export function Field({name,children}:{name:string;children:ReactNode}){return <label className="grid gap-1.5 text-sm font-bold">{name}{children}</label>}
export function Empty({title='Nothing to show',body='Try changing your filters.',icon='search'}:{title?:string;body?:string;icon?:string}){return <div className="grid place-items-center gap-2 py-12 text-center text-muted"><Icon name={icon} size={25}/><strong className="text-ink">{title}</strong><p className="text-sm">{body}</p></div>}
export function Tabs({items,value,onChange}:{items:readonly string[];value:string;onChange:(s:string)=>void}){return <div className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-panel p-1.5" aria-label="Views">{items.map(i=><Btn key={i} style={i===value?'ink':'ghost'} pressed={value===i} onClick={()=>onChange(i)}>{i}</Btn>)}</div>}
export function Head({tag,title,desc,action}:{tag:string;title:string;desc:string;action?:ReactNode}){return <header className="mb-7 flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-sm font-extrabold uppercase tracking-[.16em] text-muted">{tag}</p><h1 className="font-display text-4xl font-extrabold tracking-[-.055em] sm:text-5xl">{title}</h1><p className="mt-2 text-sm text-muted">{desc}</p></div>{action}</header>}
export function Section({title,icon,children}:{title:string;icon?:string;children?:ReactNode}){return <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-display text-xl font-extrabold tracking-[-.035em]">{icon&&<Icon name={icon}/>} {title}</h2>{children}</div>}
export function Dialog({title,children,onClose,wide=false}:{title:string;children:ReactNode;onClose:()=>void;wide?:boolean}) {
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{const dialog=ref.current;dialog?.showModal();return ()=>{if(dialog?.open)dialog.close()}},[])
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}} className={cx('fixed inset-0 m-auto max-h-[88dvh] w-[calc(100%-2rem)] overflow-auto rounded-[20px] border border-line bg-panel p-0 text-ink shadow-xl',wide?'max-w-3xl':'max-w-lg')}><div className="p-5 sm:p-7"><div className="mb-5 flex items-center justify-between gap-4"><h2 id="dialog-title" className="font-display text-2xl font-extrabold tracking-tight">{title}</h2><Btn title="Close dialog" icon="close" style="ghost" onClick={onClose}/></div>{children}</div></dialog>
}
export type AppCtx = {w:Workspace;set:Dispatch<SetStateAction<Workspace>>;now:number;toast:(message:string)=>void;open:(type:string,id?:string)=>void;prefs:(change:Partial<Preferences>)=>void}
export const Context = createContext<AppCtx>(null!)
export const useVivid=()=>useContext(Context)
export const prettyDate=(time:number,prefs:Preferences,format:'full'|'day'|'time'|'short'='short')=>{
  if(format==='day'&&prefs.dateFormat==='ISO') return dayKey(time,prefs.timezone)
  const clock={hour:'numeric',minute:'2-digit',hour12:prefs.timeFormat!=='24-hour'} as const
  const d:Intl.DateTimeFormatOptions=format==='full'?{weekday:'long',month:'long',day:'numeric',year:'numeric'}:format==='day'?{month:'short',day:'numeric',year:'numeric'}:format==='time'?clock:{month:'short',day:'numeric',...clock}
  return new Intl.DateTimeFormat('en-US',{...d,timeZone:prefs.timezone}).format(time)
}

export function PlatformMark({platform}:{platform:Platform}) {
  const raw = String(platform).toLowerCase().replace(/[^a-z0-9]/g,'')

  const key =
    ['code360','codingninja','codingninjas','naukricode360'].includes(raw)
      ? 'code360'
      : raw

  const backgrounds:Record<string,string> = {
    codeforces:'bg-[#e9eeff]',
    leetcode:'bg-[#fff0dd]',
    codechef:'bg-[#eee7df]',
    atcoder:'bg-[#e8e9f0]',
    geeksforgeeks:'bg-[#e7f2e9]',
    hackerrank:'bg-[#e2f5e9]',
    topcoder:'bg-[#e8edff]',
    code360:'bg-[#fff0e5]'
  }

  const logos:Record<string,string> = {
    leetcode:'https://cdn.simpleicons.org/leetcode/FFA116',
    codechef:'https://cdn.simpleicons.org/codechef/5B4638',
    geeksforgeeks:'https://cdn.simpleicons.org/geeksforgeeks/2F8D46',
    hackerrank:'https://cdn.simpleicons.org/hackerrank/2EC866'
  }

  return (
    <span
      aria-label={String(platform)}
      title={String(platform)}
      className={cx(
        'grid size-9 shrink-0 place-items-center overflow-hidden rounded-[9px]',
        backgrounds[key] ?? 'bg-paper'
      )}
    >
      {key === 'code360' ? (
        <svg
          viewBox="0 0 40 40"
          className="size-8"
          role="img"
          aria-label="Code360 logo"
        >
          <rect width="40" height="40" rx="9" fill="#FFF0E5"/>
          <path
            d="M23.8 8.5a12.5 12.5 0 1 0 0 23"
            fill="none"
            stroke="#E66B2E"
            strokeWidth="5"
            strokeLinecap="round"
          />
          <path
            d="M25 13.5h6.5v6.2H25a3.1 3.1 0 1 0 0 6.2h6.5"
            fill="none"
            stroke="#E66B2E"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : key === 'topcoder' ? (
        <svg
          viewBox="0 0 40 40"
          className="size-8"
          role="img"
          aria-label="Topcoder logo"
        >
          <rect width="40" height="40" rx="9" fill="#E8EDFF"/>
          <path
            d="M8 10h24v5H22v17h-5V15H8z"
            fill="#168BCB"
          />
          <path
            d="M25 23h7v9h-7z"
            fill="#168BCB"
            opacity=".75"
          />
        </svg>
      ) : key === 'codeforces' ? (
        <svg width="25" height="25" viewBox="0 0 32 32" fill="none" aria-label="Codeforces logo">
          <rect x="3" y="13" width="6" height="16" rx="1.5" fill="#F5A623"/>
          <rect x="13" y="4" width="6" height="25" rx="1.5" fill="#2878D0"/>
          <rect x="23" y="9" width="6" height="20" rx="1.5" fill="#E34B4B"/>
        </svg>
      ) : key === 'atcoder' ? (
        <img
          src="https://img.atcoder.jp/assets/atcoder.png"
          alt="AtCoder"
          className="size-7 object-contain"
          onError={e => { e.currentTarget.style.display = 'none' }}
        />
      ) : logos[key] ? (
        <img
          src={logos[key]}
          alt={String(platform)}
          loading="lazy"
          className="size-6 object-contain"
          onError={e => {
            e.currentTarget.style.display = 'none'
          }}
        />
      ) : (
        <span className="text-xs font-extrabold">
          {String(platform).slice(0,2).toUpperCase()}
        </span>
      )}
    </span>
  )
}
export function TimeLeft({contest,large=false}:{contest:Contest;large?:boolean}){const {now}=useVivid();if(contest.start<=now)return <span>{contest.start+contest.duration*60000>now?'Live now':'Ended'}</span>;const [d,h,m,s]=countdown(contest.start,now);return large?<div className="flex items-start gap-2.5" aria-label={`${d} days, ${h} hours, ${m} minutes`} role="timer">{[d,h,m,s].map((value,i)=><div key={i} className="min-w-10 text-center"><div className="rounded-lg border border-[#e8c8d5] bg-[#fff4f7] px-2 py-1 font-display text-xl leading-none font-extrabold tabular-nums">{String(value).padStart(2,'0')}</div><div className="mt-1 text-xs font-bold tracking-wider text-[#6f4357]">{['DAY','HRS','MIN','SEC'][i]}</div></div>)}</div>:<span className="tabular-nums">{d?`${d}d ${h}h`:`${h}h ${m}m`}</span>}
export function Avatar({name,image,size='size-9'}:{name:string;image?:string;size?:string}) {return <span className={cx('relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-[#f6d9c9] font-bold text-[#6b321d]',size)}>{name.split(' ').map(n=>n[0]).slice(0,2).join('')}{image&&<img src={image} alt="" className="absolute inset-0 size-full object-cover" onError={e=>e.currentTarget.hidden=true}/>}</span>}
export function download(name:string,content:string,type='application/json') {const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
export function ThemeArt({theme}:{theme:Theme}) {return <div className="relative isolate h-37 overflow-hidden rounded-t-[16px] border-b border-line" style={{background:theme.gradient?`linear-gradient(130deg,${theme.bg} 40%,${theme.secondary})`:theme.bg,color:theme.text}}>{theme.image&&<img src={theme.image} alt="" onError={e=>e.currentTarget.hidden=true} className="absolute inset-0 -z-10 size-full object-cover"/>}<svg aria-hidden="true" viewBox="0 0 320 148" className="absolute inset-0 size-full" preserveAspectRatio="xMidYMid slice"><circle cx="235" cy="75" r="50" fill={theme.primary} opacity=".88"/><path d="M215 123 290 24h45l-75 99z" fill={theme.secondary} opacity=".8"/><path d="M0 120h320M0 96h320M0 72h320M0 48h320M0 24h320" stroke="currentColor" opacity=".12"/></svg><div className="absolute bottom-5 left-5 rounded-lg px-3 py-2 text-xl font-extrabold" style={{fontFamily:theme.font,background:theme.bg}}>{'{ Aa }'}</div></div>}
