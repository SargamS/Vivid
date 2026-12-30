
import {useEffect,useState,type CSSProperties} from 'react'
import Dashboard from './Dashboard'
import Admin,{AdminForm} from './Admin'
import {Auth,Extension,Info,Landing,Onboarding,Profile,Settings} from './AccountViews'
import {Studio,ThemeDetails,Themes} from './ThemeViews'
import {CalendarView,ContestDetails,ContestView,EventForm,Notifications,ProblemDetails,ProblemView,ReminderView,nextEventTime} from './WorkspaceViews'
import {Avatar,Btn,Context,Dialog,Empty,Head,Icon,Pill,control,cx,go,panel,prettyDate,routeOf,useVivid} from './vivid-ui'
import {api,setAuthToken} from './api'
import {localValue,previewRepository,type Workspace,type Person} from './vivid-service'

const workNav=[['home','Dashboard','home'],['contests','Contests','trophy'],['problems','Daily problems','code'],['calendar','Calendar','calendar'],['themes','Themes','palette']]
const personalNav=[['reminders','Reminders','clock'],['notifications','Notifications','bell'],['profile','Profile','user'],['settings','Settings','settings']]
const extraNav=[['studio','Theme Studio'],['extension','Chrome extension'],['onboarding','Onboarding'],['admin','Admin console']]
const publicRoutes=['landing','login','signup','forgot','reset','verify','info']

type CurrentUser={
  id:string
  email:string
  role:string
  createdAt:string
  profile:{
    displayName:string
    bio:string|null
    avatarAssetId:string|null
  }
}

function Sidebar({page,close}:{page:string;close?:()=>void}){
  const {w}=useVivid()
  const user=w.people.find(p=>p.id===w.session)
  const unread=w.notices.filter(n=>!n.read).length
  const nav=(items:string[][])=>items.map(([r,title,icon])=>{
    const active=page===r||page==='studio'&&r==='themes'
    return <a key={r} href={`#${r}`} onClick={close} aria-current={active?'page':undefined} className={cx('flex min-h-11 items-center gap-3 rounded-[9px] px-3 text-sm font-bold transition-colors',active?'bg-[#ffe7d9] text-[#7f3619]':'text-muted hover:bg-paper hover:text-ink')}><Icon name={icon} size={17}/><span className="flex-1">{title}</span>{r==='notifications'&&unread>0&&<span className="rounded-full bg-[#fce1eb] px-1.5 py-0.5 text-xs font-extrabold text-[#812544]">{unread}</span>}</a>
  })
  return <div className="flex h-full flex-col">
    <div className="flex items-center justify-between px-[19px] pt-5 pb-6">
      <a href="#landing" onClick={close} aria-label="VIVID public home" className="flex min-h-11 items-center gap-2.5">
        <span className="grid size-9 place-items-center rounded-[9px] bg-brand text-[#221916]"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/></svg></span>
        <span className="font-display text-[29px] leading-none font-extrabold tracking-[-.09em]">VIVID<span className="text-brand">.</span></span>
      </a>{close&&<Btn icon="close" title="Close navigation" style="ghost" onClick={close}/>}
    </div>
    <nav aria-label="Workspace navigation" className="grid gap-5 px-3.5">
      <div><p className="mb-1.5 px-3 text-sm font-extrabold tracking-[.1em] text-muted uppercase">Workspace</p>{nav(workNav)}</div>
      <div><p className="mb-1.5 px-3 text-sm font-extrabold tracking-[.1em] text-muted uppercase">Personal</p>{nav(personalNav)}{user?.role==='Admin'&&nav([['admin','Admin console','shield']])}</div>
    </nav>
    <div className="mt-auto px-3.5 pt-5 pb-4">
      <a href="#extension" onClick={close} className="relative isolate block overflow-hidden rounded-xl bg-[#27211f] p-3.5 text-[#fff4eb] hover:bg-[#3b2c27]">
        <svg aria-hidden="true" className="absolute -right-2 -bottom-3 -z-10 size-24 opacity-80" viewBox="0 0 100 100" fill="none"><circle cx="69" cy="69" r="31" fill="#ef729d"/><circle cx="69" cy="69" r="20" stroke="#2d2223"/><ellipse cx="69" cy="69" rx="42" ry="12" transform="rotate(-35 69 69)" stroke="#ffb489"/><path d="M22 37h17m-8.5-8.5v17" stroke="#ffbc9b" strokeWidth="1.5"/></svg>
        <span className="mb-2 inline-grid size-8 place-items-center rounded-md bg-[#f8d3c1] text-[#392319]"><Icon name="chrome" size={17}/></span>
        <strong className="block text-sm">VIVID for Chrome</strong><span className="mt-1 flex items-center gap-1.5 text-sm text-[#f9cdb9]">Get the extension <Icon name="external" size={14}/></span>
      </a>
      <p className="mt-3 px-1 text-sm font-medium text-muted">Development preview</p>
    </div>
  </div>
}

function Search({close}:{close:()=>void}){
  const {w,set,open}=useVivid()
  const [query,setQuery]=useState(''),[filter,setFilter]=useState('All'),[selected,setSelected]=useState(0)
  const admin=w.people.find(p=>p.id===w.session)?.role==='Admin'
  const entities=[
    ...w.contests.map(c=>({id:c.id,title:c.title,meta:c.platform,kind:'contest',group:'Contests'})),
    ...w.problems.map(p=>({id:p.id,title:p.title,meta:p.platform,kind:'problem',group:'Problems'})),
    ...w.themes.filter(t=>t.published||t.custom).map(t=>({id:t.id,title:t.name,meta:t.category,kind:'theme',group:'Themes'})),
    ...(admin?w.people.map(p=>({id:p.id,title:p.name,meta:p.email,kind:'admin-user',group:'Users'})):[]),
  ]
  const matched=entities.filter(e=>(filter==='All'||(filter==='Bookmarks'?w.bookmarks.includes(e.id):filter===e.group))&&`${e.title} ${e.meta}`.toLowerCase().includes(query.trim().toLowerCase()))
  const groups=filter==='Bookmarks'?['Contests','Problems']:['Contests','Problems','Themes',...(admin?['Users']:[])]
  const results=groups.flatMap(g=>matched.filter(e=>e.group===g).slice(0,query.trim()?6:3))
  const activate=(position:number)=>{const item=results[position];if(!item)return;const term=query.trim()||item.title;set(s=>({...s,recent:[term,...s.recent.filter(r=>r!==term)].slice(0,6)}));open(item.kind,item.id)}
  return <div onKeyDown={e=>{if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setSelected(s=>results.length?(s+(e.key==='ArrowDown'?1:-1)+results.length)%results.length:0)}else if(e.key==='Enter'&&e.target instanceof HTMLInputElement){e.preventDefault();activate(selected)}}} className="grid gap-3">
    <input className={control} placeholder="Search contests, problems, themes…" aria-label="Search workspace" autoFocus value={query} onChange={e=>{setQuery(e.target.value);setSelected(0)}}/>
    <div className="flex flex-wrap gap-2">{['All',...groups,'Bookmarks'].filter((v,i,a)=>a.indexOf(v)===i).map(s=><Btn key={s} pressed={filter===s} style={filter===s?'ink':'secondary'} onClick={()=>{setFilter(s);setSelected(0)}}>{s}</Btn>)}{filter==='Bookmarks'&&<Btn onClick={()=>{setFilter('Themes');setSelected(0)}}>Themes</Btn>}</div>
    {!query&&w.recent.length>0&&<div><p className="text-sm font-bold text-muted">Recent searches</p><div className="flex flex-wrap gap-2">{w.recent.map(r=><Btn key={r} style="ghost" onClick={()=>{setQuery(r);setSelected(0)}}>{r}</Btn>)}</div></div>}
    <div className="max-h-[42dvh] overflow-auto">{groups.map(g=>results.some(e=>e.group===g)&&<section key={g}><h3 className="mt-1 border-b border-line py-2 text-sm font-extrabold text-muted">{g}</h3>{results.map((r,i)=>r.group===g&&<button key={r.id} onClick={()=>activate(i)} ref={node=>{if(node&&selected===i&&query)node.scrollIntoView({block:'nearest'})}} className={cx('flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm hover:bg-paper',selected===i?'bg-paper':undefined)}><span className="font-bold">{r.title}</span><span className="text-muted">{r.meta}</span></button>)}</section>)}{!results.length&&<Empty title="No results found"/>}</div>
    <div className="flex justify-end"><Btn onClick={close}>Close search</Btn></div>
  </div>
}

const dialogNames:Record<string,string>={search:'Search VIVID',menu:'Navigation',account:'Your profile',problem:'Problem details',contest:'Contest details',theme:'Theme preview',notice:'Notification',event:'Calendar event',reminder:'Reminder','calendar-add':'Add to calendar','admin-user':'User details','admin-problem':'Edit sample problem','admin-contest':'Edit sample contest','admin-theme':'Theme category'}

const luminance=(hex:string)=>{
  if(!/^#[0-9a-f]{6}$/i.test(hex))return 0.4
  const values=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return values[0]*.2126+values[1]*.7152+values[2]*.0722
}

export default function App() {
  const [w,set]=useState<Workspace>(()=>({...previewRepository.load(),session:null,contestBookmarks:[]}))
  const [authLoading,setAuthLoading]=useState(true)
  const [route,setRoute]=useState(routeOf)
  const [now,setNow]=useState(Date.now())
  const [dialog,setDialog]=useState<{type:string;itemId?:string}|null>(null)
  const [message,toast]=useState('')
  const [systemDark,setSystemDark]=useState(()=>matchMedia('(prefers-color-scheme: dark)').matches)
  const [saveError,setSaveError]=useState(false)

  const [page,extra]=route.split('/')
  const user=w.people.find(p=>p.id===w.session&&!p.suspended)
  const dark=w.prefs.mode==='dark'||w.prefs.mode==='system'&&systemDark
  const theme=w.themes.find(t=>t.id===w.prefs.theme)
  const unread=w.notices.filter(n=>!n.read).length
  const isPublic=publicRoutes.includes(page)||page==='extension'&&!user

  const prefs=(change:Partial<Workspace['prefs']>)=>set(s=>({...s,prefs:{...s.prefs,...change}}))
  const close=()=>setDialog(null)

  const open=(type:string,itemId?:string)=>{
    if(type==='notice')set(s=>({...s,notices:s.notices.map(n=>n.id===itemId?{...n,read:true}:n)}))
    setDialog({type,itemId})
  }

  // Restore the real backend session when the app starts or the page is refreshed.
  useEffect(()=>{
    let active=true

    const restoreSession=async()=>{
      // Always ask the backend to restore the session. The HttpOnly vivid_session
      // cookie survives browser restarts even when sessionStorage has been cleared.
      try{
        const me=await api.get<CurrentUser>('/users/me')

        if(!active)return

        const person:Person={
          id:me.id,
          name:me.profile?.displayName||me.email.split('@')[0],
          email:me.email,
          bio:me.profile?.bio||'',
          avatar:'',
          role:['ADMIN','SUPER_ADMIN'].includes(me.role)?'Admin':'Member',
          joined:Date.parse(me.createdAt)||Date.now(),
          suspended:false
        }

        set(s=>({
          ...s,
          session:person.id,
          people:[...s.people.filter(p=>p.id!==person.id),person]
        }))
      }catch{
        if(active){
          setAuthToken(null)
          set(s=>({...s,session:null}))
        }
      }finally{
        if(active)setAuthLoading(false)
      }
    }

    void restoreSession()

    return ()=>{active=false}
  },[])

  useEffect(()=>{
    const handle=()=>{setRoute(routeOf());setDialog(null);window.scrollTo(0,0)}
    window.addEventListener('hashchange',handle)
    return ()=>window.removeEventListener('hashchange',handle)
  },[])

  useEffect(()=>{
    if(!authLoading&&!user&&!isPublic)go('login')
  },[user,isPublic,authLoading])

  useEffect(()=>{
    if(!authLoading&&user&&(page==='login'||page==='signup'))go('home')
  },[user,authLoading,page])

  useEffect(()=>{
    try{
      previewRepository.save(w)
      setSaveError(false)
    }catch{
      setSaveError(true)
    }
  },[w])

  useEffect(()=>{
    const ticker=setInterval(()=>setNow(Date.now()),1000)
    return ()=>clearInterval(ticker)
  },[])

  useEffect(()=>{
    if(!message)return
    const t=setTimeout(()=>toast(''),3000)
    return ()=>clearTimeout(t)
  },[message])

  useEffect(()=>{
    const m=matchMedia('(prefers-color-scheme: dark)')
    const handler=()=>setSystemDark(m.matches)
    m.addEventListener('change',handler)
    return ()=>m.removeEventListener('change',handler)
  },[])

  useEffect(()=>{
    const hotkey=(e:KeyboardEvent)=>{
      if(user&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault()
        setDialog({type:'search'})
      }
    }
    window.addEventListener('keydown',hotkey)
    return ()=>window.removeEventListener('keydown',hotkey)
  },[user])

  useEffect(()=>{
    if(!user||!w.prefs.channels.includes('In-app')||!w.prefs.noticeTypes.includes('Reminder'))return

    const clock=localValue(now,w.prefs.timezone).slice(11,16)
    const {quietFrom,quietTo}=w.prefs

    if(quietFrom&&quietTo&&quietFrom!==quietTo&&(quietFrom<quietTo?clock>=quietFrom&&clock<quietTo:clock>=quietFrom||clock<quietTo))return

    for(const e of w.events.filter(e=>e.kind==='Reminder'&&e.enabled)){
      const time=nextEventTime(e,now-60000,w.prefs.timezone)
      if(time>now||now-time>=60000)continue

      const key=`reminder-${e.id}-${time}`

      if(w.logs.includes(key))continue

      set(s=>s.logs.includes(key)?s:{
        ...s,
        logs:[key,...s.logs],
        notices:[{id:key,title:e.title,body:'Your scheduled preview reminder is due.',type:'Reminder',date:time,read:false,target:'reminders'},...s.notices]
      })
    }
  },[now,user,w.events,w.logs,w.prefs])

  const title=[...workNav,...personalNav,...extraNav].find(([r])=>r===page)?.[1]??'Workspace'

  const palette:CSSProperties=theme?{
    '--v-brand':luminance(theme.primary)>.25?theme.primary:'#ff773d',
    ...(dark&&luminance(theme.bg)<.08||!dark&&luminance(theme.bg)>.66?{'--v-paper':theme.bg}:{}),
    '--font-sans':`${['Manrope','DM Sans','monospace','Georgia'].includes(theme.font)?theme.font:'DM Sans'}, sans-serif`,
  } as CSSProperties:{}

  const currentNotice=w.notices.find(n=>n.id===dialog?.itemId)

  const signOut=()=>{
    // Start the logout request while the current token is still available.
    void api.post('/auth/logout').catch(()=>{})
    setAuthToken(null)
    set(s=>({...s,session:null}))
    close()
    go('landing')
    toast('Signed out successfully.')
  }

  let screen

  switch(page){
    case 'landing':screen=<Landing/>;break
    case 'info':screen=<Info page={extra}/>;break
    case 'login':case 'signup':case 'forgot':case 'reset':case 'verify':screen=<Auth key={page} page={page}/>;break
    case 'extension':screen=<Extension/>;break
    case 'contests':screen=extra?<><Head tag="Contests / Details" title="Contest details" desc="Schedule, registration and reminders." action={<Btn icon="left" href="#contests">All contests</Btn>}/><section className={cx(panel,'max-w-2xl p-6')}><ContestDetails itemId={extra} close={()=>go('contests')}/></section></>:<ContestView/>;break
    case 'problems':screen=extra?<><Head tag="Practice / Daily problem" title="Problem details" desc="Review the problem and track your progress." action={<Btn icon="left" href="#problems">All problems</Btn>}/><section className={cx(panel,'max-w-2xl p-6')}><ProblemDetails key={extra} itemId={extra}/></section></>:<ProblemView/>;break
    case 'calendar':screen=<CalendarView/>;break
    case 'reminders':screen=<ReminderView/>;break
    case 'notifications':screen=<Notifications/>;break
    case 'themes':screen=<Themes/>;break
    case 'studio':screen=<Studio key={route} itemId={extra}/>;break
    case 'profile':screen=user?<Profile/>:null;break
    case 'settings':screen=user?<Settings key={route} initial={extra}/>:null;break
    case 'onboarding':screen=<Onboarding/>;break
    case 'admin':screen=<Admin key={route} initial={extra}/>;break
    case 'home':screen=<Dashboard/>;break
    default:screen=<Empty title="Page not found" body="Use the sidebar to return to your workspace."/>
  }

  return <Context.Provider value={{w,set,now,toast,open,prefs}}>
    <div className="min-h-dvh bg-paper font-sans text-ink" data-mode={dark?'dark':'light'} style={palette}>
      {!isPublic&&user?<div className="min-h-dvh lg:grid lg:grid-cols-[216px_minmax(0,1fr)] 2xl:grid-cols-[236px_minmax(0,1fr)]">
        <aside className="sticky top-0 hidden h-dvh overflow-auto border-r border-line bg-panel lg:block"><Sidebar page={page}/></aside>
        <div className="min-w-0">
          <header className="sticky top-0 z-20 flex min-h-[68px] items-center justify-between gap-2 border-b border-line bg-panel px-4 sm:px-7">
            <div className="flex min-w-0 items-center gap-2.5 text-sm"><Btn icon="menu" title="Open navigation" style="ghost" className="lg:hidden" onClick={()=>open('menu')}/><span className="hidden font-semibold text-muted sm:inline">Workspace</span><span className="hidden text-muted sm:inline">/</span><strong className="truncate">{title}</strong></div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
              <button onClick={()=>open('search')} aria-label="Search workspace (Control or Command K)" className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-[9px] border border-line bg-paper px-2.5 text-sm text-muted hover:border-muted sm:min-w-[212px] sm:justify-start"><Icon name="search" size={17}/><span className="hidden sm:inline">Search anything…</span><kbd className="ml-auto hidden rounded border border-line bg-panel px-1.5 py-0.5 text-sm sm:inline">⌘ K</kbd></button>
              <button onClick={()=>prefs({mode:dark?'light':'dark'})} aria-label={dark?'Switch to light mode':'Switch to dark mode'} title={dark?'Light mode':'Dark mode'} className="grid size-11 place-items-center rounded-lg text-ink hover:bg-paper"><Icon name={dark?'sun':'moon'}/></button>
              <a href="#notifications" aria-label={`Notifications, ${unread} unread`} className="relative grid size-11 place-items-center rounded-lg text-ink hover:bg-paper"><Icon name="bell"/>{unread>0&&<span aria-hidden="true" className="absolute top-[9px] right-[10px] size-2 rounded-full border border-panel bg-[#db3970]"/>}</a>
              <span className="hidden h-7 border-l border-line sm:block"/>
              <button onClick={()=>open('account')} title="Account menu" className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-1 text-left hover:bg-paper"><Avatar name={user.name} image={user.avatar}/><span className="hidden text-sm font-bold md:inline">{user.name}</span><span className="hidden sm:inline"><Icon name="down" size={14}/></span></button>
            </div>
          </header>
          <main key={route} className={cx('mx-auto max-w-[1540px] animate-view-enter px-4 sm:px-7',w.prefs.compact?'py-3':'py-6 sm:py-7')}>{screen}</main>
        </div>
      </div>:authLoading?<main className="grid min-h-dvh place-items-center p-6"><p className="text-sm font-bold text-muted">Restoring your VIVID session…</p></main>:isPublic?page==='extension'?<main className="mx-auto max-w-5xl p-5 sm:p-8"><Btn className="mb-5" href="#landing" icon="left">VIVID home</Btn>{screen}</main>:screen:<main className="p-5"><Btn href="#login">Log in to VIVID</Btn></main>}

      {dialog&&user&&<Dialog key={`${dialog.type}/${dialog.itemId??''}`} title={dialogNames[dialog.type]??'VIVID'} onClose={close} wide={dialog.type==='search'}>
        {dialog.type==='menu'?<Sidebar page={page} close={close}/>:dialog.type==='search'?<Search close={close}/>:dialog.type==='account'?<div className="grid gap-3"><div className="flex items-center gap-3"><Avatar name={user.name} image={user.avatar}/><div><strong>{user.name}</strong><p className="text-sm text-muted">{user.email}</p></div></div><div className="flex flex-wrap gap-2">{[['profile','Profile'],['settings','Settings'],['landing','Public site'],['onboarding','Onboarding']].map(([r,t])=><Btn href={`#${r}`} key={r} onClick={close}>{t}</Btn>)}<Btn style="ink" icon="logout" onClick={signOut}>Sign out</Btn></div></div>:dialog.type==='contest'?<ContestDetails itemId={dialog.itemId??''} close={close}/>:dialog.type==='problem'?<ProblemDetails itemId={dialog.itemId??''}/>:dialog.type==='theme'?<ThemeDetails itemId={dialog.itemId??''}/>:dialog.type==='notice'?currentNotice?<div className="grid gap-3"><Pill>{currentNotice.type}</Pill><h3 className="text-lg font-extrabold">{currentNotice.title}</h3><p>{currentNotice.body}</p><p className="text-sm text-muted">{prettyDate(currentNotice.date,w.prefs)}</p><div className="flex flex-wrap gap-2">{currentNotice.target&&<Btn style="primary" after="arrow" href={`#${currentNotice.target}`}>Open related view</Btn>}<Btn icon="trash" onClick={()=>{set(s=>({...s,notices:s.notices.filter(x=>x.id!==currentNotice.id)}));close()}}>Dismiss</Btn></div></div>:<Empty title="Notification dismissed"/>:dialog.type.startsWith('admin-')?<AdminForm kind={dialog.type} itemId={dialog.itemId} close={close}/>:<EventForm kind={dialog.type} itemId={dialog.itemId} close={close}/>}
      </Dialog>}

      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-40 grid max-w-[calc(100%-2rem)] gap-2">{saveError&&<p className={cx(panel,'px-4 py-3 text-sm font-bold shadow-lg')}>Browser storage is unavailable. Changes will last only until reload.</p>}{message&&<p className="rounded-xl bg-[#251e1a] px-4 py-3 text-sm font-bold text-white shadow-xl">{message}</p>}</div>
    </div>
  </Context.Provider>
}
