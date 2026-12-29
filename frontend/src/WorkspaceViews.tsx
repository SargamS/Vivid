import {useEffect,useState,type FormEvent} from 'react'
import {api} from './api'
import {dayKey,fromLocal,id,localValue,noticeTypes,platforms,stage,type EventItem} from './vivid-service'
import {Btn,Empty,Field,Head,Pill,PlatformMark,Select,Tabs,TimeLeft,control,cx,panel,prettyDate,useVivid} from './vivid-ui'

const includes=(value:string,query:string)=>value.toLowerCase().includes(query.trim().toLowerCase())
const ms=(value:any)=>value?new Date(value).getTime():Date.now()
const displayPlatform=(value:string)=>platforms.find(p=>p.toLowerCase()===String(value).toLowerCase())??platforms.find(p=>p.toLowerCase().replace(/[^a-z]/g,'')===String(value).toLowerCase().replace(/[^a-z]/g,''))??'Codeforces'
const apiError=(e:any)=>e?.message||'Something went wrong. Please try again.'
const repeatRule=(value:string)=>value==='Daily'?'FREQ=DAILY':value==='Weekly'?'FREQ=WEEKLY':null
const repeatLabel=(value:string|null)=>value?.includes('DAILY')?'Daily':value?.includes('WEEKLY')?'Weekly':'Never'
const asArray=(value:any):any[]=>Array.isArray(value)?value:[]

function mapContest(c:any){
  const start=ms(c.startsAt)
  return {
    id:c.id,
    title:c.name??c.title,
    platform:displayPlatform(c.platform),
    start,
    duration:Math.max(1,Math.round((Number(c.durationSeconds)||((ms(c.endsAt)-start)/1000))/60)),
    registration:c.status==='upcoming'?'Open':c.status==='ongoing'?'Live':'Closed',
    url:c.url??'',
  }
}

function mapProblem(p:any,date?:string){
  const problem=p.problem??p
  const progress=p.progress
  return {
    id:problem.id,
    title:problem.title,
    platform:displayPlatform(problem.platform),
    difficulty:problem.difficulty??'Easy',
    tags:Array.isArray(problem.tags)?problem.tags:[],
    date:date?ms(`${date}T12:00:00Z`):ms(problem.createdAt),
    // Keep the actual POTD calendar day separate from catalogue createdAt.
    // A problem's import date must never make it look like today's POTD.
    potdDay:date,
    potdKind:p.kind==='official'?'official':p.kind==='vivid_pick'?'vivid_pick':undefined,
    description:problem.description??'Open the platform to view the full problem statement.',
    url:problem.url??'',
    progress:progress?{status:progress.status==='SOLVED'?'Solved':progress.status==='ATTEMPTED'?'Attempted':'Unsolved',note:progress.notes??'',changed:ms(progress.updatedAt)}:undefined,
    bookmarked:!!progress?.bookmarked
  }
}

function mapNotice(n:any){
  const type=String(n.type??'').toLowerCase()
  const labels:Record<string,string>={contest:'Contest',starting_soon:'Starting soon',potd:'Daily problem',reminder:'Reminder',product_update:'Product update',account:'Account & extension',connected:'Account & extension'}
  return {id:n.id,title:n.title??'Notification',body:n.body??'',type:labels[type]??(type?type.replace(/_/g,' ').replace(/\b\w/g,x=>x.toUpperCase()):'Update'),date:ms(n.createdAt),read:!!n.readAt,target:n.url??undefined}
}

function mapEvent(e:any):EventItem{
  return {id:e.id,title:e.title,start:ms(e.startsAt),kind:'Event',category:'Custom',repeat:repeatLabel(e.rrule),color:'#ff773d',enabled:true}
}

function mapReminder(r:any):EventItem{
  return {id:r.id,title:r.title,start:ms(r.nextFireAt??r.startsAt),kind:'Reminder',category:r.contestId?'Contest':r.eventId?'Event':'Custom',repeat:repeatLabel(r.rrule),color:'#ff773d',enabled:true,source:r.contestId??r.eventId??undefined}
}

export function ContestView(){
  const {w,set,now,open,toast}=useVivid()
  const [status,setStatus]=useState('Upcoming'),[platform,setPlatform]=useState('All platforms'),[sort,setSort]=useState('Start date'),[search,setSearch]=useState(''),[date,setDate]=useState(''),[layout,setLayout]=useState('List')

  useEffect(()=>{
    let live=true

    const contestPages=Array.from({length:10},(_,i)=>api.get<any[]>('/contests',{limit:100,page:i+1}))
    Promise.all([
      ...contestPages,
      w.session?api.get<string[]>('/contests/bookmarks').catch(e=>{if(live)toast(apiError(e));return [] as string[]}):Promise.resolve([] as string[])
    ])
      .then(results=>{
        if(!live)return
        const pages=results.slice(0,10) as any[][]
        const saved=results[10] as string[]
        const rows=pages.flatMap(asArray)
        const unique=[...new Map(rows.map(c=>[c.id,c])).values()]
        set(s=>({...s,contests:unique.map(mapContest),contestBookmarks:saved}))
      })
      .catch(e=>{
        if(live)toast(apiError(e))
      })

    return()=>{live=false}
  },[w.session])

  const saveContestBookmark=async(c:any)=>{
    if(!w.session){toast('Sign in to save contest bookmarks to your account.');return}
    const next=!w.contestBookmarks.includes(c.id)
    try{
      await api.put(`/contests/${c.id}/bookmark`,{bookmarked:next})
      set(s=>({...s,contestBookmarks:next?[...new Set([...s.contestBookmarks,c.id])]:s.contestBookmarks.filter(x=>x!==c.id)}))
      toast(next?'Contest bookmarked.':'Contest bookmark removed.')
    }catch(e){toast(apiError(e))}
  }

  const contests=w.contests.filter(c=>(status==='Bookmarks'?w.contestBookmarks.includes(c.id):stage(c,now)===status)&&(platform==='All platforms'||platform===c.platform)&&includes(c.title,search)&&(!date||dayKey(c.start,w.prefs.timezone)===date)).sort((a,b)=>sort==='Duration'?a.duration-b.duration:sort==='Platform'?a.platform.localeCompare(b.platform):status==='Past'?b.start-a.start:a.start-b.start)

  return <><Head tag="01 / Competition" title="Contests" desc="Live contest listings from your connected VIVID backend." action={<Tabs items={['List','Calendar']} value={layout} onChange={setLayout}/>}/>
    <div className="grid gap-4">
      <Tabs items={['Upcoming','Ongoing','Past','Bookmarks']} value={status} onChange={setStatus}/>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input className={control} aria-label="Search contests" placeholder="Search contests…" value={search} onChange={e=>setSearch(e.target.value)}/>
        <Select name="Platform" value={platform} onChange={setPlatform} options={['All platforms',...platforms]}/>
        <Select name="Sort contests" value={sort} onChange={setSort} options={['Start date','Duration','Platform']}/>
        <input type="date" aria-label="Filter by start date" className={control} value={date} onChange={e=>setDate(e.target.value)}/>
      </div>

      {layout==='List'?<div className="grid gap-3">
        {contests.map(c=>{
          const bookmarked=w.contestBookmarks.includes(c.id)
          return <article key={c.id} className={cx(panel,'flex flex-wrap items-center gap-4 overflow-hidden p-5 transition-all hover:border-brand hover:shadow-md sm:gap-5 sm:p-6')}>
            <button type="button" onClick={()=>open('contest',c.id)} className="flex min-w-0 flex-1 flex-wrap items-center gap-4 text-left sm:gap-5">
              <span className="shrink-0 scale-110 sm:scale-125"><PlatformMark platform={c.platform}/></span>
              <span className="min-w-[180px] flex-1">
                <strong className="block text-lg font-extrabold sm:text-xl">{c.title}</strong>
                <span className="mt-1 block text-sm text-muted sm:text-base">{c.platform} · {prettyDate(c.start,w.prefs)} · {c.duration} min</span>
                <span className="mt-2 block text-xs font-semibold text-muted">View contest details</span>
              </span>
              <span className="flex flex-wrap items-center gap-3 sm:gap-4">
                <Pill tone={stage(c,now)==='Past'?'orange':stage(c,now)==='Ongoing'?'green':'orange'}>{stage(c,now)==='Past'?'Closed':stage(c,now)==='Ongoing'?'Live':c.registration}</Pill>
                <strong className="min-w-24 text-sm sm:text-base"><TimeLeft contest={c}/></strong>
              </span>
            </button>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Btn icon="bookmark" pressed={bookmarked} onClick={()=>void saveContestBookmark(c)} title={bookmarked?'Remove bookmark':'Bookmark contest'}>{bookmarked?'Saved':'Save'}</Btn>
              {c.url&&<Btn href={c.url} external after="external">Open contest</Btn>}
            </div>
          </article>
        })}
        {!contests.length&&<Empty title="No matching contests" body="Try a different date, search, or platform."/>}
      </div>:<CalendarBoard/>}
    </div>
  </>
}

export function ProblemView(){
  const {w,set,now,toast}=useVivid()
  const [mode,setMode]=useState('Today'),[platform,setPlatform]=useState('All platforms'),[difficulty,setDifficulty]=useState('All difficulties'),[tag,setTag]=useState('All topics'),[status,setStatus]=useState('All statuses'),[search,setSearch]=useState(''),[date,setDate]=useState(''),[page,setPage]=useState(0)
  const [dailyProblems,setDailyProblems]=useState<ReturnType<typeof mapProblem>[]>([])

  useEffect(()=>{
    let live=true
    const today=new Date().toISOString().slice(0,10)
    const from=new Date(Date.now()-365*86400000).toISOString().slice(0,10)

    Promise.all([
      api.get<any[]>('/problems',{limit:100,page:1}),
      api.get<any[]>('/potd',{date:today}),
      api.get<any[]>('/potd/history',{limit:100,page:1,from,to:today}),
    ]).then(([problemResponse,todayResponse,historyResponse])=>{
      if(!live)return

      const byId=new Map<string,any>()
      asArray(problemResponse).forEach(row=>{
        const mapped=mapProblem(row)
        if(mapped.id)byId.set(mapped.id,mapped)
      })

      const dailyById=new Map<string,ReturnType<typeof mapProblem>>()
      ;[...asArray(historyResponse),...asArray(todayResponse)].forEach(row=>{
        const mapped=mapProblem(row,row.day)
        if(!mapped.id)return
        const old=byId.get(mapped.id)
        byId.set(mapped.id,{...old,...mapped})
        dailyById.set(mapped.id,{...dailyById.get(mapped.id),...mapped})
      })

      // Today and Archive are driven only by rows in the POTD table.
      // The /problems endpoint is the general catalogue; createdAt is its
      // import timestamp, not the day on which VIVID selected the problem.
      setDailyProblems([...dailyById.values()])

      const all=[...byId.values()]
      set(s=>({...s,
        problems:all,
        progress:{...s.progress,...Object.fromEntries(all.filter(p=>p.progress).map(p=>[p.id,p.progress]))},
        bookmarks:[...new Set([...s.bookmarks,...all.filter(p=>p.bookmarked).map(p=>p.id)])]
      }))
    }).catch(e=>{
      if(live)toast(apiError(e))
    })

    return()=>{live=false}
  },[])

  const today=new Date().toISOString().slice(0,10)
  const sourceRows:any[]=mode==='Today'||mode==='Archive'?dailyProblems:w.problems
  const rows=sourceRows.filter(p=>(mode==='Today'?p.potdDay===today:mode==='Bookmarks'?w.bookmarks.includes(p.id):true)&&(platform==='All platforms'||p.platform===platform)&&(difficulty==='All difficulties'||p.difficulty===difficulty)&&(tag==='All topics'||p.tags.includes(tag))&&(status==='All statuses'||(w.progress[p.id]?.status??'Unsolved')===status)&&includes(p.title,search)&&(!date||(p.potdDay??dayKey(p.date,w.prefs.timezone))===date))
  const pages=Math.max(1,Math.ceil(rows.length/12)),current=Math.min(page,pages-1)
  const change=(fn:(x:string)=>void)=>(x:string)=>{fn(x);setPage(0)}

  return <><Head tag="02 / Practice" title="Daily problems" desc="Practice problems and track your progress across platforms."/>
    <div className="grid gap-4">
      <Tabs items={['Today','Archive','Bookmarks']} value={mode} onChange={change(setMode)}/>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <input aria-label="Search problems" placeholder="Search problems…" className={control} value={search} onChange={e=>change(setSearch)(e.target.value)}/>
        <Select name="Platform" value={platform} onChange={change(setPlatform)} options={['All platforms',...platforms]}/>
        <Select name="Difficulty" value={difficulty} onChange={change(setDifficulty)} options={['All difficulties','Easy','Medium','Hard']}/>
        <Select name="Topic" value={tag} onChange={change(setTag)} options={['All topics',...new Set(w.problems.flatMap(p=>p.tags))]}/>
        <Select name="Completion status" value={status} onChange={change(setStatus)} options={['All statuses','Solved','Attempted','Unsolved']}/>
        {mode!=='Today'&&<input className={control} type="date" aria-label="Problem archive date" value={date} onChange={e=>change(setDate)(e.target.value)}/>}
      </div>
      {mode==='Archive'&&<div className="flex flex-wrap gap-2">{Array.from({length:7},(_,i)=>dayKey(now-86400000*i,w.prefs.timezone)).map(d=><Btn key={d} pressed={d===date} style={d===date?'ink':'secondary'} onClick={()=>change(setDate)(d===date?'':d)}>{d.slice(5)}</Btn>)}</div>}
      {mode==='Today'&&(platform==='All platforms'||platform==='Code360')&&(
        <section className="grid gap-3">
          <div className="flex items-center gap-3">
            <PlatformMark platform="Code360"/>
            <div>
              <h2 className="font-display text-xl font-extrabold">Code360</h2>
              <p className="text-sm text-muted">Problem of the Day</p>
            </div>
          </div>

          <article className={cx(panel,'flex flex-wrap items-center gap-4 p-4 sm:p-5')}>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <strong className="font-display text-lg font-extrabold">
                  Code360 Problem of the Day
                </strong>
                <Pill tone="blue">Direct site</Pill>
              </div>
              <p className="text-sm text-muted">
                Open the daily problem directly on the Code360 website.
              </p>
            </div>

            <Btn
              external
              href="https://www.naukri.com/code360/problem-of-the-day"
              after="external"
            >
              Open on Code360
            </Btn>
          </article>
        </section>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.slice(current*12,current*12+12).map(p=><article key={p.id} className={cx(panel,'flex flex-col gap-3 p-4')}>
          <div className="flex items-center gap-2.5"><PlatformMark platform={p.platform}/><div className="flex-1 text-sm text-muted">{p.platform}</div>{p.potdKind&&<Pill tone={p.potdKind==='official'?'green':'blue'}>{p.potdKind==='official'?'Official POTD':'VIVID Pick'}</Pill>}<Pill tone={p.difficulty==='Hard'?'pink':p.difficulty==='Medium'?'orange':'green'}>{p.difficulty}</Pill></div>
          <h2 className="font-display text-lg font-extrabold">{p.title}</h2>
          <div className="flex flex-wrap gap-1.5">{p.tags.map(t=><Pill key={t}>{t}</Pill>)}</div>
          <p className="text-sm text-muted">{prettyDate(p.date,w.prefs,'day')} · {w.progress[p.id]?.status??'Unsolved'}</p>
          <Btn className="mt-auto self-start" after="arrow" href={`#problems/${p.id}`}>View problem</Btn>
        </article>)}
      </div>
      {!rows.length&&!(mode==='Today'&&platform==='Code360')&&<Empty title={mode==='Today'?'No daily problems yet':'No matching problems'} body={mode==='Today'?'The daily problem feed has not returned a problem for today yet.':'Try changing your filters.'}/>}
      {pages>1&&<div className="flex items-center justify-center gap-3"><Btn icon="left" title="Previous page" disabled={current===0} onClick={()=>setPage(current-1)}/><span className="text-sm">Page {current+1} of {pages}</span><Btn icon="right" title="Next page" disabled={current===pages-1} onClick={()=>setPage(current+1)}/></div>}
    </div>
  </>
}

type CalendarEntry={id:string;title:string;start:number;type:string;color:string;url?:string}
const utcDate=(key:string)=>new Date(`${key}T12:00:00Z`)
const keyFrom=(d:Date)=>d.toISOString().slice(0,10)
const move=(d:Date,n:number)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()+n,12))

export function nextEventTime(event:EventItem,now:number,zone:string){
  if(event.start>now||event.repeat==='Never')return event.start
  const base=localValue(event.start,zone),step=event.repeat==='Daily'?1:7
  const days=Math.floor((+utcDate(dayKey(now,zone)) - +utcDate(base.slice(0,10)))/86400000)
  let cursor=move(utcDate(base.slice(0,10)),Math.floor(days/step)*step)
  let time=fromLocal(keyFrom(cursor)+base.slice(10),zone)
  if(time<=now){cursor=move(cursor,step);time=fromLocal(keyFrom(cursor)+base.slice(10),zone)}
  return time
}

function CalendarBoard(){
  const {w,now,open,toast}=useVivid()
  const zone=w.prefs.timezone
  const [view,setView]=useState('Month'),[cursor,setCursor]=useState(()=>utcDate(dayKey(now,zone))),[filter,setFilter]=useState('All categories'),[remote,setRemote]=useState<CalendarEntry[]>([])

  useEffect(()=>{
    let live=true
    const apiView=view==='Week'?'week':view==='Day'?'day':'month'

    const load=async()=>{
      try{
        const result=await api.get<any>('/calendar',{
          view:apiView,
          date:keyFrom(cursor)
        })

        if(!live)return

        const colors:Record<string,string>={
          contest:'#404dd0',
          potd:'#d33772',
          event:'#ff773d',
          reminder:'#29966b'
        }

        setRemote(asArray(result.items).map((e:any)=>({
          id:e.id,
          title:e.title,
          start:ms(e.start),
          type:e.type==='potd'
            ?'Daily problem'
            :e.type==='contest'
              ?'Contest'
              :e.type==='reminder'
                ?'Reminder'
                :'Event',
          color:colors[e.type]??'#ff773d',
          url:e.url??undefined
        })))
      }catch(e){
        if(live)toast(apiError(e))
      }
    }

    load()

    const refresh=()=>load()
    window.addEventListener('vivid-calendar-refresh',refresh)

    return()=>{
      live=false
      window.removeEventListener('vivid-calendar-refresh',refresh)
    }
  },[view,cursor])

  const monthFirst=new Date(Date.UTC(cursor.getUTCFullYear(),cursor.getUTCMonth(),1,12))
  const start=view==='Month'?move(monthFirst,-monthFirst.getUTCDay()):view==='Week'?move(cursor,-cursor.getUTCDay()):cursor
  const length=view==='Month'?42:view==='Week'?7:view==='Agenda'?30:1
  const days=Array.from({length},(_,i)=>move(start,i)),today=dayKey(now,zone)
  const heading=view==='Month'?new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(cursor):view==='Day'?keyFrom(cursor):`${keyFrom(days[0])} — ${keyFrom(days[days.length-1])}`
  const selectDay=(d:number)=>setCursor(prev=>view==='Month'?new Date(Date.UTC(prev.getUTCFullYear(),prev.getUTCMonth()+d,1,12)):move(prev,d*length))
  const rows=(key:string)=>remote.filter(e=>dayKey(e.start,zone)===key&&(filter==='All categories'||filter===e.type)).sort((a,b)=>a.start-b.start)
  const horizontal=view==='Week'||view==='Month'

  return <div className={cx(panel,'min-w-0 overflow-hidden')}>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
      <Tabs items={['Month','Week','Day','Agenda']} value={view} onChange={setView}/>
      <div className="w-full sm:w-44"><Select name="Calendar category" value={filter} onChange={setFilter} options={['All categories','Contest','Daily problem','Event','Reminder']}/></div>
    </div>
    <div className="flex flex-wrap items-center gap-2 p-4">
      <Btn icon="left" title="Previous period" onClick={()=>selectDay(-1)}/>
      <Btn icon="right" title="Next period" onClick={()=>selectDay(1)}/>
      <Btn onClick={()=>setCursor(utcDate(today))}>Today</Btn>
      <h2 className="font-display text-lg font-extrabold sm:ml-2">{heading}</h2>
    </div>
    {horizontal&&<div className="hidden grid-cols-7 border-t border-line text-center text-sm font-semibold text-muted md:grid">{['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d=><span className="p-2" key={d}>{d}</span>)}</div>}
    <div className={cx(horizontal?'grid grid-cols-1 md:grid-cols-7':'grid grid-cols-1','border-t border-line')}>
      {days.map((d,i)=>{
        const key=keyFrom(d),entries=rows(key)
        return <section key={key} className={cx('min-w-0 border-b border-line p-2',horizontal?'md:min-h-25 md:border-r':'px-4',horizontal&&d.getUTCMonth()!==cursor.getUTCMonth()?'bg-paper':undefined,((view==='Agenda')&&!entries.length)||horizontal&&!entries.length&&i!==0?'hidden md:block':undefined,view==='Agenda'&&!entries.length?'md:hidden':undefined)}>
          <button className={cx('min-h-11 rounded-lg px-2 text-sm font-bold hover:bg-paper',key===today?'bg-brand text-[#21170f]':'text-ink')} onClick={()=>{setCursor(d);setView('Day')}}>
            {horizontal?<><span className="md:hidden">{key}</span><span className="hidden md:inline">{d.getUTCDate()}</span></>:key}
          </button>
          {entries.map((e,j)=><button key={`${e.id}${j}`} onClick={()=>e.url?window.open(e.url,'_blank','noopener,noreferrer'):open(e.type==='Contest'?'contest':e.type==='Daily problem'?'problem':e.type==='Reminder'?'reminder':'event',e.id)} className="mb-1 block min-h-11 w-full rounded-md border-l-4 bg-paper px-2 py-1 text-left text-sm font-semibold break-words hover:underline" style={{borderColor:e.color}}>
            <span className="sr-only">{e.type}: </span>{e.title}
            {!horizontal&&<span className="block text-sm text-muted">{prettyDate(e.start,w.prefs,'time')}</span>}
          </button>)}
          {!horizontal&&view==='Day'&&!entries.length&&<Empty title="No events today" body="Create an event or choose another date."/>}
        </section>
      })}
    </div>
    {view==='Agenda'&&!days.some(d=>rows(keyFrom(d)).length)&&<Empty title="No events in this period"/>}
  </div>
}

export function CalendarView(){
  const {open,w}=useVivid()
  return <><Head tag="03 / Your schedule" title="Calendar" desc={`Contests, practice and personal events · ${w.prefs.timezone}`} action={<Btn style="primary" icon="plus" onClick={()=>open('event')}>New event</Btn>}/><CalendarBoard/></>
}

export function ReminderView(){
  const {w,set,now,open,toast}=useVivid()
  const [view,setView]=useState('Upcoming')

  useEffect(()=>{
    let live=true
    api.get<any[]>('/reminders').then(rows=>{
      if(live)set(s=>({...s,events:[...s.events.filter(e=>e.kind!=='Reminder'),...asArray(rows).map(mapReminder)]}))
    }).catch(e=>{
      if(live)toast(apiError(e))
    })
    return()=>{live=false}
  },[])

  const events=w.events.filter(e=>e.kind==='Reminder'&&(view==='History'?e.start<=now&&e.repeat==='Never':e.start>now||e.repeat!=='Never')).sort((a,b)=>nextEventTime(a,now,w.prefs.timezone)-nextEventTime(b,now,w.prefs.timezone))

  return <><Head tag="04 / Stay on track" title="Reminders" desc="Schedule contest alerts, practice nudges and custom reminders." action={<Btn style="primary" icon="plus" onClick={()=>open('reminder')}>New reminder</Btn>}/>
    <Tabs items={['Upcoming','History']} value={view} onChange={setView}/>
    <div className={cx(panel,'mt-4 divide-y divide-line px-4')}>
      {events.map(e=><div key={e.id} className="flex flex-wrap items-center gap-3 py-3">
        <div className="min-w-40 flex-1"><h2 className="font-bold">{e.title}</h2><p className="text-sm text-muted">{prettyDate(nextEventTime(e,now,w.prefs.timezone),w.prefs)} · {e.category} · {e.repeat==='Never'?'One time':e.repeat}</p></div>
        <Btn icon="trash" title={`Delete ${e.title}`} onClick={async()=>{if(!confirm(`Delete ${e.title}?`))return;try{await api.delete(`/reminders/${e.id}`);set(s=>({...s,events:s.events.filter(x=>x.id!==e.id)}));toast('Reminder deleted.')}catch(err){toast(apiError(err))}}}/>
      </div>)}
      {!events.length&&<Empty title={`No ${view.toLowerCase()} reminders`}/>}
    </div>
    <div className="mt-4"><Btn href="#settings/Notifications" icon="settings">Quiet hours and delivery</Btn></div>
  </>
}

export function EventForm({kind,itemId,close}:{kind:string;itemId?:string;close:()=>void}){
  const {w,set,now,toast}=useVivid()
  const item=w.events.find(e=>e.id===itemId),contest=w.contests.find(c=>c.id===itemId)
  const reminder=kind==='reminder'
  const [timing,setTiming]=useState(contest&&reminder?w.prefs.reminder:'Custom')
  const [error,setError]=useState('')
  const zone=w.prefs.timezone

  const save=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const offset:Record<string,number>={'24 hours before':1440,'1 hour before':60,'15 minutes before':15}
    const start=contest&&reminder&&timing!=='Custom'?contest.start-offset[timing]*60000:fromLocal(String(f.get('start')),zone)

    if(!Number.isFinite(start)||reminder&&start<now&&!item){setError('Choose a valid time in the future.');return}

    const title=String(f.get('title')??'').trim()
    if(!title){setError('Enter a name.');return}

    const repeat=String(f.get('repeat')??'Never')
    const rule=repeatRule(repeat)

    try{
      if(reminder){
        if(item)await api.delete(`/reminders/${item.id}`)
        const body=contest&&timing!=='Custom'?{contestId:contest.id,title,offsetMinutes:offset[timing],timezone:zone}:{at:new Date(start).toISOString(),title,offsetMinutes:0,timezone:zone,rrule:rule}
        const saved=await api.post<any>('/reminders',body)
        set(s=>({...s,events:[...s.events.filter(x=>x.id!==item?.id),mapReminder(saved)]}))
      }else{
        const startsAt=new Date(start).toISOString()
        const endsAt=new Date(start+3600000).toISOString()
        const body={title,startsAt,endsAt,timezone:zone,rrule:rule}
        const saved=item?await api.patch<any>(`/calendar/events/${item.id}`,body):await api.post<any>('/calendar/events',body)
        set(s=>({...s,events:[...s.events.filter(x=>x.id!==item?.id),mapEvent(saved)]}))
      }

      window.dispatchEvent(new Event('vivid-calendar-refresh'))
      toast(reminder?'Reminder saved.':'Event saved.')
      close()
    }catch(err){
      setError(apiError(err))
    }
  }

  return <form className="grid gap-3" onSubmit={save}>
    <Field name="Title"><input name="title" className={control} required maxLength={100} defaultValue={item?.title??contest?.title}/></Field>
    {contest&&reminder&&<Field name="Timing"><Select name="Timing" value={timing} onChange={setTiming} options={['24 hours before','1 hour before','15 minutes before','Custom']}/></Field>}
    {(!contest||!reminder||timing==='Custom')&&<Field name={`Date & time (${zone})`}><input className={control} type="datetime-local" name="start" required defaultValue={localValue(item?.start??contest?.start??now+3600000,zone)}/></Field>}
    {!contest&&<Field name="Category"><select className={control} name="category" defaultValue={item?.category??'Custom'}>{['Custom','Contest','Daily problem','Practice'].map(t=><option key={t}>{t}</option>)}</select></Field>}
    <div className="grid grid-cols-2 gap-3">
      <Field name="Repeat"><select name="repeat" className={control} defaultValue={item?.repeat??'Never'}>{['Never','Daily','Weekly'].map(t=><option key={t}>{t}</option>)}</select></Field>
      {!reminder&&<Field name="Event color"><input className={control} type="color" name="color" defaultValue={item?.color??'#ff773d'}/></Field>}
    </div>
    {error&&<p role="alert" className="text-sm font-bold text-ink">{error}</p>}
    <div className="mt-2 flex flex-wrap gap-2">
      <Btn style="primary" submit>Save {reminder?'reminder':'event'}</Btn>
      {item&&<Btn icon="trash" onClick={async()=>{if(!confirm(`Delete ${item.title}?`))return;try{if(reminder)await api.delete(`/reminders/${item.id}`);else await api.delete(`/calendar/events/${item.id}`);set(s=>({...s,events:s.events.filter(x=>x.id!==item.id)}));window.dispatchEvent(new Event('vivid-calendar-refresh'));toast('Deleted.');close()}catch(err){setError(apiError(err))}}}>Delete</Btn>}
    </div>
  </form>
}

export function Notifications(){
  const {w,set,open,toast}=useVivid()
  const [status,setStatus]=useState('All'),[type,setType]=useState('All types'),[search,setSearch]=useState(''),[page,setPage]=useState(0)

  useEffect(()=>{
    let live=true
    api.get<any[]>('/notifications',{limit:100,page:1}).then(rows=>{
      if(live)set(s=>({...s,notices:asArray(rows).map(mapNotice)}))
    }).catch(e=>{
      if(live)toast(apiError(e))
    })
    return()=>{live=false}
  },[])

  const rows=w.notices.filter(n=>(status==='All'||(status==='Unread'?!n.read:n.read))&&(type==='All types'||type===n.type)&&includes(`${n.title} ${n.body}`,search)).sort((a,b)=>b.date-a.date)
  const pages=Math.max(1,Math.ceil(rows.length/6)),current=Math.min(page,pages-1)
  const mark=async(n:{id:string;read:boolean})=>{try{await api.post('/notifications/read',{ids:[n.id],read:!n.read});set(s=>({...s,notices:s.notices.map(x=>x.id===n.id?{...x,read:!n.read}:x)}))}catch(e){toast(apiError(e))}}

  return <><Head tag="Inbox" title="Notifications" desc={`${w.notices.filter(n=>!n.read).length} unread updates in your workspace.`} action={<div className="flex flex-wrap gap-2"><Btn icon="check" onClick={async()=>{try{await api.post('/notifications/read',{all:true});set(s=>({...s,notices:s.notices.map(n=>({...n,read:true}))}))}catch(e){toast(apiError(e))}}}>Mark all read</Btn><Btn icon="settings" href="#settings/Notifications">Preferences</Btn></div>}/>
    <Tabs items={['All','Unread','Read']} value={status} onChange={setStatus}/>
    <div className="my-4 grid gap-2 sm:grid-cols-2">
      <input className={control} aria-label="Search notifications" placeholder="Search notifications…" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/>
      <Select name="Notification type" value={type} onChange={s=>{setType(s);setPage(0)}} options={['All types',...noticeTypes]}/>
    </div>
    <div className={cx(panel,'divide-y divide-line px-4')}>
      {rows.slice(current*6,current*6+6).map(n=><div key={n.id} className="flex flex-wrap items-center gap-2 py-3">
        <button className="min-h-11 min-w-44 flex-1 text-left" onClick={()=>open('notice',n.id)}>
          <span className="flex items-center gap-2 font-bold">{!n.read&&<span aria-label="Unread" className="size-2 rounded-full bg-brand"/>}{n.title}</span>
          <span className="block text-sm text-muted">{n.body}</span>
          <span className="text-sm text-muted">{prettyDate(n.date,w.prefs)}</span>
        </button>
        <Pill>{n.type}</Pill>
        <Btn icon={n.read?'bell':'check'} title={n.read?'Mark unread':'Mark read'} onClick={()=>mark(n)}/>
        <Btn icon="trash" title={`Dismiss ${n.title}`} onClick={async()=>{try{await api.delete(`/notifications/${n.id}`);set(s=>({...s,notices:s.notices.filter(x=>x.id!==n.id)}))}catch(e){toast(apiError(e))}}}/>
      </div>)}
      {!rows.length&&<Empty title="No matching notifications"/>}
    </div>
    {pages>1&&<div className="mt-4 flex items-center justify-center gap-3"><Btn icon="left" title="Previous page" disabled={!current} onClick={()=>setPage(current-1)}/><span className="text-sm">{current+1} of {pages}</span><Btn icon="right" title="Next page" disabled={current===pages-1} onClick={()=>setPage(current+1)}/></div>}
  </>
}

export function ContestDetails({itemId,close}:{itemId:string;close:()=>void}){
  const {w,set,open,toast}=useVivid()
  const c=w.contests.find(x=>x.id===itemId)
  if(!c)return <Empty title="Contest not found"/>

  const bookmarked=w.contestBookmarks.includes(c.id)
  const toggleContestBookmark=async()=>{
    if(!w.session){toast('Sign in to save contest bookmarks to your account.');return}
    const next=!bookmarked
    try{
      await api.put(`/contests/${c.id}/bookmark`,{bookmarked:next})
      set(s=>({...s,contestBookmarks:next?[...new Set([...s.contestBookmarks,c.id])]:s.contestBookmarks.filter(x=>x!==c.id)}))
      toast(next?'Contest bookmarked.':'Contest bookmark removed.')
    }catch(e){toast(apiError(e))}
  }

  return <div className="grid gap-4">
    <div className="flex items-center gap-3"><PlatformMark platform={c.platform}/><div><strong>{c.title}</strong><p className="text-sm text-muted">{c.platform} · {c.duration} min</p></div></div>
    <p>{prettyDate(c.start,w.prefs)} · {w.prefs.timezone} · <TimeLeft contest={c}/></p>
    <p className="text-sm text-muted">Contest information is loaded from the VIVID contest feed.</p>
    <div className="flex flex-wrap gap-2">
      {c.url
        ?<Btn style="primary" external href={c.url} after="external">Open contest</Btn>
        :<span className="self-center text-sm text-muted">Exact contest URL unavailable.</span>}
      <Btn icon="calendar" onClick={()=>open('calendar-add',c.id)}>Add to calendar</Btn>
      <Btn icon="bell" onClick={()=>open('reminder',c.id)}>Set reminder</Btn>
      <Btn icon="bookmark" pressed={bookmarked} onClick={()=>void toggleContestBookmark()}>{bookmarked?'Bookmarked':'Bookmark'}</Btn>
      <Btn style="ghost" onClick={close}>Done</Btn>
    </div>
  </div>
}

export function ProblemDetails({itemId}:{itemId:string}){
  const {w,set,open,toast}=useVivid()
  const p=w.problems.find(x=>x.id===itemId)
  const saved=w.progress[itemId]
  const [note,setNote]=useState(saved?.note??'')
  const [status,setStatus]=useState(saved?.status??'Unsolved')
  const [bookmarked,setBookmarked]=useState(w.bookmarks.includes(itemId))

  useEffect(()=>{
    setNote(saved?.note??'')
    setStatus(saved?.status??'Unsolved')
    setBookmarked(w.bookmarks.includes(itemId))
  },[itemId])

  if(!p)return <Empty title="Problem not found"/>

  const save=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    try{
      await api.put(`/problems/${p.id}/progress`,{status:status==='Unsolved'?null:status.toUpperCase(),bookmarked,notes:note||null})
      set(s=>({...s,progress:{...s.progress,[p.id]:{status,note,changed:Date.now()}},bookmarks:bookmarked?[...new Set([...s.bookmarks,p.id])]:s.bookmarks.filter(x=>x!==p.id)}))
      toast('Problem progress saved.')
    }catch(err){
      toast(apiError(err))
    }
  }

  const toggleBookmark=async()=>{
    const next=!bookmarked
    try{
      await api.put(`/problems/${p.id}/progress`,{status:status==='Unsolved'?null:status.toUpperCase(),bookmarked:next,notes:note||null})
      setBookmarked(next)
      set(s=>({...s,bookmarks:next?[...new Set([...s.bookmarks,p.id])]:s.bookmarks.filter(x=>x!==p.id)}))
    }catch(err){
      toast(apiError(err))
    }
  }

  return <div className="grid gap-4">
    <div className="flex items-center gap-3"><PlatformMark platform={p.platform}/><div><h3 className="text-lg font-extrabold">{p.title}</h3><p className="text-sm text-muted">{p.platform} · {prettyDate(p.date,w.prefs,'day')}</p></div><Pill tone={p.difficulty==='Hard'?'pink':'orange'}>{p.difficulty}</Pill></div>
    <div className="flex flex-wrap gap-2">{p.tags.map(t=><Pill key={t}>{t}</Pill>)}</div>
    <p className="text-sm">{p.description}</p>
    <div className="flex flex-wrap gap-2">
      <Btn href={p.url} style="primary" external after="external">Open on {p.platform}</Btn>
      <Btn icon="bookmark" pressed={bookmarked} onClick={toggleBookmark}>{bookmarked?'Bookmarked':'Bookmark'}</Btn>
    </div>
    <form className="grid gap-3" onSubmit={save}>
      <Field name="Completion status"><Select name="Completion status" value={status} onChange={setStatus} options={['Unsolved','Attempted','Solved']}/></Field>
      <Field name="Personal notes"><textarea className={control} rows={3} value={note} onChange={e=>setNote(e.target.value)} maxLength={2500}/></Field>
      <Btn submit style="ink" className="justify-self-start">Save progress</Btn>
    </form>
    {saved&&<p className="text-sm text-muted">Status last changed {prettyDate(saved.changed,w.prefs)}</p>}
    <div>
      <h4 className="mb-1 font-bold">Related practice</h4>
      {w.problems.filter(q=>q.id!==p.id&&q.tags.some(t=>p.tags.includes(t))).slice(0,3).map(q=><button key={q.id} className="block min-h-11 text-sm font-bold hover:underline" onClick={()=>open('problem',q.id)}>{q.title}</button>)}
    </div>
  </div>
}
