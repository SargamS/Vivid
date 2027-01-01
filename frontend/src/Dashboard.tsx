import {useEffect,useState} from 'react'
import {api} from './api'
import {dayKey,platformURLs,platforms,upcoming} from './vivid-service'
import {Btn,Empty,Icon,Pill,PlatformMark,Section,TimeLeft,cx,go,panel,prettyDate,useVivid} from './vivid-ui'

const ms=(value:any)=>value?new Date(value).getTime():Date.now()

const displayPlatform=(value:string)=>platforms.find(p=>p.toLowerCase()===String(value).toLowerCase())??platforms.find(p=>p.toLowerCase().replace(/[^a-z]/g,'')===String(value).toLowerCase().replace(/[^a-z]/g,''))??'Codeforces'

function mapContest(c:any){
  const start=ms(c.startsAt??c.start)
  const status=c.status??'upcoming'
  return {
    id:c.id,
    title:c.name??c.title??'Untitled contest',
    platform:displayPlatform(c.platform),
    start,
    duration:Math.max(1,Math.round(Number(c.durationSeconds??c.duration??3600)/60)),
    registration:status==='ongoing'?'Live':status==='completed'?'Closed':'Open'
  }
}

function mapProblem(row:any,date?:string){
  const p=row?.problem??row
  const progress=row?.progress
  return {
    id:p.id,
    title:p.title??'Daily problem',
    platform:displayPlatform(p.platform),
    difficulty:p.difficulty??'Easy',
    tags:Array.isArray(p.tags)?p.tags:[],
    date:date?ms(`${date}T12:00:00Z`):ms(p.date??p.createdAt),
    description:p.description??'Open the platform to view the full problem statement.',
    url:p.url??'',
    progress:progress?{
      status:progress.status==='SOLVED'?'Solved':progress.status==='ATTEMPTED'?'Attempted':'Unsolved',
      note:progress.notes??'',
      changed:ms(progress.updatedAt)
    }:undefined,
    bookmarked:!!progress?.bookmarked
  }
}

function mapReminder(r:any){
  return {
    id:r.id,
    title:r.title??'Reminder',
    start:ms(r.nextFireAt??r.at??r.scheduledAt??r.startsAt),
    kind:'Reminder' as const,
    category:r.contestId?'Contest':r.eventId?'Event':'Custom',
    repeat:r.rrule?.includes('DAILY')?'Daily':r.rrule?.includes('WEEKLY')?'Weekly':'Never',
    color:'#ff773d',
    enabled:true,
    source:r.contestId??r.eventId
  }
}

function mapNotice(n:any){
  return {
    id:n.id,
    title:n.title??'Notification',
    body:n.body??'',
    type:n.type??'Update',
    date:ms(n.createdAt),
    read:!!n.readAt
  }
}

const errorMessage=(e:any)=>e?.message??'Something went wrong. Please try again.'

export function OrbitArt(){return <svg aria-hidden="true" className="size-full animate-orbit-enter overflow-visible" viewBox="0 0 470 254" fill="none">
  <defs><pattern id="orbit-grid" width="26" height="26" patternUnits="userSpaceOnUse"><path d="M26 0H0v26" stroke="#652b20" strokeOpacity=".18" strokeWidth="1"/></pattern><pattern id="orbit-hatch" width="5" height="5" patternTransform="rotate(35)" patternUnits="userSpaceOnUse"><path d="M0 0v5" stroke="#181719" strokeWidth="1" opacity=".32"/></pattern></defs>
  <path d="M0 0h470v254H0z" fill="url(#orbit-grid)"/>
  <circle cx="286" cy="126" r="100" fill="#f6a4bd" stroke="#2a201d" strokeWidth="1.25"/>
  <path d="M286 26a100 100 0 0 1 0 200z" fill="#f88eaa"/>
  {[21,43,65,84].map(r=><ellipse key={r} cx="286" cy="126" rx={r} ry="100" stroke="#422625" strokeWidth=".9" opacity=".65"/>)}
  {[-68,-45,-22,0,22,45,68].map((y,i)=><ellipse key={y} cx="286" cy={126+y} rx={Math.sqrt(10000-y*y)} ry={[8,13,17,19,17,13,8][i]} stroke="#422625" strokeWidth=".8" opacity=".65"/>)}
  <circle cx="286" cy="126" r="100" stroke="#2a201d" strokeWidth="1.25"/>
  <ellipse cx="282" cy="126" rx="158" ry="36" transform="rotate(-24 282 126)" stroke="#32231b" strokeWidth="1.3"/>
  <path d="M190 181c28-2 65-13 104-30 79-35 135-76 126-93" stroke="#32231b" strokeWidth="1.3"/>
  <g transform="rotate(-11 276 124)"><rect x="234" y="95" width="91" height="58" rx="7" fill="#221d1b"/><rect x="229" y="90" width="91" height="58" rx="7" fill="#fff0dc" stroke="#221d1b" strokeWidth="1.5"/><path d="m254 109-11 10 11 10m39-20 11 10-11 10m-13-24-11 28" stroke="#221d1b" strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round"/></g>
  <circle cx="388" cy="184" r="31" fill="#394be0" stroke="#201d20" strokeWidth="1.3"/><circle cx="388" cy="184" r="31" fill="url(#orbit-hatch)"/>
  <circle cx="162" cy="169" r="8" fill="#fff1da" stroke="#241c18" strokeWidth="1.2"/>
  <path d="M159 50v28m-14-14h28m-24-10 20 20m0-20-20 20M418 116v18m-9-9h18M210 219v15m-7.5-7.5h15" stroke="#251d19" strokeWidth="1.4"/>
  <path d="M426 22h14v14m-290 190h-14v-14" stroke="#432b22" strokeOpacity=".7"/>
  <circle cx="420" cy="59" r="4" fill="#231d19"/><circle cx="183" cy="106" r="3" fill="#231d19"/>
</svg>}

export function getMetrics(w:ReturnType<typeof useVivid>['w'],now:number){
  const entries=Object.entries(w.progress).filter(([,p])=>p.status==='Solved')
  const keys=new Set(entries.map(([,p])=>dayKey(p.changed,w.prefs.timezone)))
  let streak=0
  let shift=keys.has(dayKey(now,w.prefs.timezone))?0:1
  while(keys.has(dayKey(now-shift*86400000,w.prefs.timezone))){streak++;shift++}
  return {
    entries,
    streak,
    weekly:entries.filter(([,p])=>now-p.changed<7*86400000).length,
    monthly:entries.filter(([,p])=>now-p.changed<30*86400000).length
  }
}

export function Activity({detailed=false}:{detailed?:boolean}){
  const {w,now}=useVivid()
  const [range,setRange]=useState('Week')
  const {entries,monthly}=getMetrics(w,now)
  const buckets=range==='Week'?7:6
  const step=range==='Week'?1:5
  const data=Array.from({length:buckets},(_,i)=>{
    const days=(buckets-1-i)*step
    const keys=Array.from({length:step},(_,j)=>dayKey(now-(days+j)*86400000,w.prefs.timezone))
    const date=now-days*86400000
    const name=new Intl.DateTimeFormat('en-US',{timeZone:w.prefs.timezone,...(step===1?{weekday:'short'}:{month:'short',day:'numeric'})}).format(date)
    return {name,count:entries.filter(([,p])=>keys.includes(dayKey(p.changed,w.prefs.timezone))).length}
  })
  const max=Math.max(4,...data.map(d=>d.count))
  return <section className={cx(panel,'min-w-0 p-5')}>
    <Section title="Activity"><div className="flex rounded-lg border border-line bg-paper p-0.5">{['Week','Month'].map(x=><button key={x} type="button" aria-pressed={range===x} onClick={()=>setRange(x)} className={cx('min-h-11 rounded-md px-2.5 text-sm font-bold',range===x?'bg-panel text-ink shadow-sm':'text-muted')}>{x}</button>)}</div></Section>
    <p className="text-sm text-muted">Problems solved over time</p>
    <div className="mt-4 grid grid-cols-[24px_1fr] gap-2"><div className="flex h-29 flex-col justify-between text-xs text-muted">{[max,Math.ceil(max*.75),Math.ceil(max*.5),Math.ceil(max*.25),0].map((v,i)=><span key={i}>{v}</span>)}</div><div className="relative"><div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 flex h-29 flex-col justify-between">{Array.from({length:5},(_,i)=><div key={i} className="border-t border-dashed border-line"/>)}</div><div className="relative flex gap-1.5">{data.map(({name,count},i)=><div key={i} className="flex min-w-0 flex-1 flex-col items-center" title={`${name}: ${count} solved`}><div className="flex h-29 w-full items-end justify-center"><div className={cx('w-[68%] max-w-8 rounded-t-[5px] transition-[height]',i===data.length-2?'bg-brand':'bg-[#f4c7b1]')} style={{height:`${Math.max(3,100*count/max)}%`}}/></div><span className="mt-2 text-center text-xs text-muted">{name}</span><span className="sr-only">{count} solved</span></div>)}</div></div></div>
    {detailed&&<div className="mt-6 grid gap-4 border-t border-line pt-4 sm:grid-cols-2"><div><h3 className="font-bold">By platform</h3>{platforms.map(p=><p key={p} className="flex justify-between gap-2 py-1 text-sm text-muted">{p}<strong>{entries.filter(([id])=>w.problems.find(q=>q.id===id)?.platform===p).length}</strong></p>)}</div><div><h3 className="font-bold">By difficulty</h3>{['Easy','Medium','Hard'].map(p=><p key={p} className="flex justify-between gap-2 py-1 text-sm text-muted">{p}<strong>{entries.filter(([id])=>w.problems.find(q=>q.id===id)?.difficulty===p).length}</strong></p>)}<p className="mt-3 text-sm text-muted">{monthly} solved in the last 30 days</p></div></div>}
  </section>
}

export default function Dashboard(){
  const {w,set,now,open,toast}=useVivid()
  const [platform,setPlatform]=useState('All')
  const [profileAccounts,setProfileAccounts]=useState<any[]>([])
  const [profilesLoading,setProfilesLoading]=useState(true)

  useEffect(()=>{
    let live=true
    async function load(){
      const results=await Promise.allSettled([
        api.get<any[]>('/contests',{limit:100,page:1}),
        api.get<any>('/potd'),
        api.get<any[]>('/problems',{limit:100,page:1}),
        api.get<any[]>('/reminders'),
        api.get<any[]>('/notifications',{limit:10,page:1}),
        api.get<any[]>('/platform-accounts/status')
      ])
      if(!live)return

      const [contestResult,potdResult,problemResult,reminderResult,noticeResult,profileResult]=results
      const patch:any={}

      if(contestResult.status==='fulfilled'){
        patch.contests=(contestResult.value??[]).map(mapContest)
      }

      if(problemResult.status==='fulfilled'){
        const problemRows=problemResult.value??[]
        const mapped=problemRows.map(row=>mapProblem(row))
        patch.problems=mapped
        patch.progress=Object.fromEntries(mapped.filter(p=>p.progress).map(p=>[p.id,p.progress]))
        patch.bookmarks=mapped.filter(p=>p.bookmarked).map(p=>p.id)
      }

      if(potdResult.status==='fulfilled'&&potdResult.value){
        const result=potdResult.value
        const potd=result.problem??result
        if(potd?.id){
          const mapped=mapProblem(potd,result.date??result.day)
          patch.problems=[...(patch.problems??w.problems.filter(p=>p.id!==mapped.id)),mapped]
        }
      }

      if(reminderResult.status==='fulfilled'){
        patch.events=[
          ...w.events.filter(e=>e.kind!=='Reminder'),
          ...(reminderResult.value??[]).map(mapReminder)
        ]
      }

      if(noticeResult.status==='fulfilled'){
        patch.notices=(noticeResult.value??[]).map(mapNotice)
      }

      if(profileResult.status==='fulfilled')setProfileAccounts(profileResult.value??[])
      setProfilesLoading(false)

      if(Object.keys(patch).length){
        set(s=>({...s,...patch}))
      }

      results.forEach((r,i)=>{
        if(r.status==='rejected'&&i!==1){
          if(i===5)setProfilesLoading(false)
          toast(errorMessage(r.reason))
        }
      })
    }
    load()
    return()=>{live=false}
  },[])

  // Keep the dashboard in step with profile syncs completed in Settings or by
  // the backend scheduler, without requiring a full page reload.
  useEffect(()=>{
    let live=true
    const refreshProfiles=async()=>{
      try{
        const rows=await api.get<any[]>('/platform-accounts/status')
        if(live)setProfileAccounts(rows??[])
      }catch{/* Keep the last known profile snapshot visible during transient errors. */}
    }
    const onFocus=()=>{if(document.visibilityState==='visible')void refreshProfiles()}
    const timer=window.setInterval(refreshProfiles,30000)
    window.addEventListener('focus',onFocus)
    document.addEventListener('visibilitychange',onFocus)
    return()=>{live=false;window.clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus)}
  },[])

  const user=w.people.find(p=>p.id===w.session)
  const active=upcoming(w,now)
  const next=active[0]
  const today=w.problems.find(p=>dayKey(p.date,w.prefs.timezone)===dayKey(now,w.prefs.timezone))??w.problems[0]
  const {entries,streak,weekly}=getMetrics(w,now)
  const connectedProfiles=profileAccounts.filter(row=>row.handle)
  const platformReportedSolved=connectedProfiles.reduce((total,row)=>{
    const value=Number(row.profileData?.totalSolved)
    return total+(Number.isFinite(value)&&value>0?value:0)
  },0)
  const syncedProfiles=connectedProfiles.filter(row=>row.profileSyncAt).length

  const stats=[
    {label:'Platform-reported solved',value:platformReportedSolved,icon:'code',color:'bg-[#ffeadf] text-[#873c1b]',hint:`Across ${connectedProfiles.length} connected profile${connectedProfiles.length===1?'':'s'}`},
    {label:'Verified in VIVID',value:entries.length,icon:'check',color:'bg-[#e5f3e9] text-[#28633c]',hint:`+${weekly} this week`},
    {label:'Current streak',value:`${streak} days`,icon:'flame',color:'bg-[#fde6ee] text-[#9b3153]',hint:'Daily practice'},
    {label:'Upcoming contests',value:active.length,icon:'trophy',color:'bg-[#e8ebff] text-[#3843a4]',hint:'Across your platforms'},
    {label:'Reminders',value:w.events.filter(e=>e.kind==='Reminder'&&e.enabled&&(e.repeat!=='Never'||e.start>now)).length,icon:'bell',color:'bg-[#f5ebd5] text-[#765320]',hint:'Active reminders'}
  ]

  const reminder=w.events.filter(e=>e.kind==='Reminder'&&e.enabled&&e.start>now).sort((a,b)=>a.start-b.start)[0]

  const updateProblem=async(problem:any)=>{
    const solved=w.progress[problem.id]?.status!=='Solved'
    const status=solved?'SOLVED':null
    const bookmarked=w.bookmarks.includes(problem.id)
    try{
      await api.put(`/problems/${problem.id}/progress`,{
        status,
        bookmarked,
        notes:w.progress[problem.id]?.note??null
      })
      set(s=>({...s,progress:{
        ...s.progress,
        [problem.id]:{
          status:solved?'Solved':'Unsolved',
          note:s.progress[problem.id]?.note??'',
          changed:Date.now()
        }
      }}))
      toast(solved?'Problem marked solved.':'Problem marked unsolved.')
    }catch(e){toast(errorMessage(e))}
  }

  const updateBookmark=async(problem:any)=>{
    const bookmarked=!w.bookmarks.includes(problem.id)
    try{
      await api.put(`/problems/${problem.id}/progress`,{
        status:w.progress[problem.id]?.status==='Solved'?'SOLVED':w.progress[problem.id]?.status==='Attempted'?'ATTEMPTED':null,
        bookmarked,
        notes:w.progress[problem.id]?.note??null
      })
      set(s=>({...s,bookmarks:bookmarked?[...new Set([...s.bookmarks,problem.id])]:s.bookmarks.filter(x=>x!==problem.id)}))
      toast(bookmarked?'Problem bookmarked.':'Bookmark removed.')
    }catch(e){toast(errorMessage(e))}
  }

  return <div className="space-y-5">
    <section className="relative isolate overflow-hidden rounded-[20px] bg-brand px-6 py-7 text-[#241b16] sm:px-8 sm:py-7 lg:min-h-[254px]">
      <div className="pointer-events-none absolute inset-y-0 right-0 -z-10 hidden w-[53%] max-w-[530px] sm:block [mask-image:linear-gradient(to_right,transparent,black_14%)]"><OrbitArt/></div>
      <div className="relative max-w-[520px] sm:w-[62%]">
        <div className="mb-3.5 flex items-center gap-2 text-sm font-bold"><Icon name="calendar" size={15}/>{prettyDate(now,w.prefs,'full')}</div>
        <h1 className="font-display text-[clamp(2.3rem,4.6vw,4.35rem)] leading-[.99] font-extrabold tracking-[-.078em]">Hello, <em className="font-editorial font-medium tracking-[-.085em]">{user?.name.split(' ')[0]??'coder'}.</em></h1>
        <p className="mt-3 max-w-[340px] text-sm font-medium sm:text-base">{weekly>0?`You’ve solved ${weekly} problems this week. Let’s make today count.`:"A fresh day, a new problem, and your next contest. Let’s make today count."}</p>
        <div className="mt-5 flex flex-wrap gap-2.5"><Btn style="ink" after="arrow" href="#contests">Explore contests</Btn><Btn className="border-[#663621] bg-transparent text-[#251b17] hover:bg-[#ffd0ba]" icon="calendar" href="#calendar">My calendar</Btn></div>
      </div>
    </section>

    <section aria-label="At a glance" className="grid grid-cols-2 gap-3 xl:grid-cols-5 xl:gap-4">
      {stats.map(s=><article key={s.label} className={cx(panel,'flex min-w-0 flex-col gap-2 p-3.5 min-[480px]:flex-row min-[480px]:items-start sm:p-4')}><div className={cx('grid size-9 shrink-0 place-items-center rounded-[9px]',s.color)}><Icon name={s.icon} size={18}/></div><div className="min-w-0"><p className="text-sm font-semibold text-muted">{s.label}</p><strong className="block font-display text-[26px] leading-tight font-extrabold tracking-[-.055em]">{s.value}</strong><p className="mt-1 text-sm text-muted">{s.hint}</p></div></article>)}
    </section>

    <section className={cx(panel,'min-w-0 p-5')}>
      <Section title="Connected coding profiles">
        <button type="button" onClick={()=>go('settings/Account')} className="min-h-10 text-sm font-bold text-brand hover:underline">Manage profiles</button>
      </Section>
      {profilesLoading?<p className="mt-3 text-sm text-muted">Loading connected profile statistics…</p>
      :connectedProfiles.length===0?<p className="mt-3 text-sm text-muted">No coding profiles connected yet. Add any platforms you use in Settings.</p>
      :<div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {connectedProfiles.map(row=>{
          const profile=row.profileData??{}
          const solved=Number(profile.totalSolved)
          const hasSolved=Number.isFinite(solved)&&solved>=0
          const status=row.profileSyncError?'Profile sync failed':row.profileSyncAt?'Profile synced':'Awaiting first sync'
          const statusClass=row.profileSyncError?'text-red-600':row.profileSyncAt?'text-green-700':'text-muted'
          return <article key={row.platform} className="min-w-0 rounded-xl border border-line bg-paper p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="truncate text-sm font-bold">{displayPlatform(row.platform)}</div>
              <PlatformMark platform={displayPlatform(row.platform)}/>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <strong className="font-display text-2xl font-extrabold tracking-tight">{hasSolved?solved.toLocaleString():'—'}</strong>
              <span className="text-xs text-muted">solved</span>
            </div>
            <p className="mt-1 truncate text-xs text-muted">@{row.handle}</p>
            <p className={cx('mt-2 text-xs font-semibold',statusClass)}>{status}</p>
            {row.profileSyncError&&<p className="mt-1 line-clamp-2 text-xs text-red-600">{row.profileSyncError}</p>}
            {row.profileSyncAt&&<p className="mt-1 text-[11px] text-muted">Updated {new Date(row.profileSyncAt).toLocaleString()}</p>}
          </article>
        })}
      </div>}
      {connectedProfiles.length>0&&<p className="mt-3 text-xs text-muted">{syncedProfiles} of {connectedProfiles.length} connected profiles successfully fetched. Platform totals are reported by each platform; verified VIVID problem progress is counted separately.</p>}
    </section>

    <div className="grid gap-4 md:grid-cols-2">
      <section className={cx(panel,'min-w-0 p-5')}>
        <Section title="Today's focus"><span className="flex items-center gap-1.5 text-xs font-extrabold tracking-[.09em] text-muted"><Icon name="bolt" size={15}/> DAILY PROBLEM</span></Section>
        {today?<><div className="mt-4 flex items-center gap-3"><PlatformMark platform={today.platform}/><div className="min-w-0"><div className="text-sm font-semibold text-muted">{today.platform}</div><button onClick={()=>open('problem',today.id)} className="min-h-7 text-left font-display text-base font-extrabold tracking-[-.02em] hover:underline">{today.title}</button></div><div className="ml-auto shrink-0"><Pill tone={today.difficulty==='Hard'?'pink':'orange'}>{today.difficulty}</Pill></div></div>
        <div className="mt-4 flex flex-wrap gap-2"><Btn style="ink" after="external" href={today.url} external>Solve problem</Btn><Btn title={w.progress[today.id]?.status==='Solved'?'Mark unsolved':'Mark solved'} pressed={w.progress[today.id]?.status==='Solved'} icon="check" onClick={()=>updateProblem(today)}/><Btn title="Bookmark problem" pressed={w.bookmarks.includes(today.id)} icon="bookmark" className={w.bookmarks.includes(today.id)?'bg-[#ffeadf] text-[#6b321d]':undefined} onClick={()=>updateBookmark(today)}/><Btn title="Open notes and attempt status" icon="note" onClick={()=>open('problem',today.id)}/></div></>:<Empty title="No daily problem available" body="Check back when a daily problem is published."/>}
      </section>

      <section className="min-w-0 rounded-[18px] border border-[#ebc8d4] bg-[#fae5ed] p-5 text-[#2e1b24]">
        <Section title="Next contest"><span className="flex items-center gap-1.5 text-xs font-extrabold tracking-[.09em] text-[#713c55]"><Icon name="clock" size={15}/> COUNTDOWN</span></Section>
        {next?<><div className="mt-4 flex items-center gap-3"><PlatformMark platform={next.platform}/><div className="min-w-0"><p className="text-sm font-semibold text-[#713c55]">{next.platform} <span aria-hidden="true">·</span> {prettyDate(next.start,w.prefs)}</p><button onClick={()=>open('contest',next.id)} className="min-h-7 text-left font-display text-base font-extrabold tracking-[-.02em] hover:underline">{next.title}</button></div></div>
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3"><TimeLeft contest={next} large/><div className="flex gap-2"><Btn className="border-[#ebc8d4] bg-[#fff5f8] text-[#32202a]" title="Add contest to calendar" icon="calendar" onClick={()=>open('calendar-add',next.id)}/><Btn className="border-[#ebc8d4] bg-[#fff5f8] text-[#32202a]" title="Visit contest platform" after="external" href={platformURLs[next.platform]} external>Visit</Btn></div></div></>:<p className="mt-4 text-sm">No upcoming contests right now.</p>}
      </section>
    </div>

    <div className="grid items-start gap-4 xl:grid-cols-[1.55fr_1fr]">
      <section className={cx(panel,'min-w-0 p-5')}><Section title="Upcoming contests"><Btn style="ghost" href="#contests" after="arrow">View all</Btn></Section>
        <div className="mt-1 flex flex-wrap gap-1.5">{['All','Codeforces','LeetCode','CodeChef','AtCoder'].map(p=><button key={p} onClick={()=>setPlatform(p)} aria-pressed={platform===p} className={cx('min-h-11 rounded-full border px-2.5 text-sm font-semibold',platform===p?'border-[#241e1a] bg-[#241e1a] text-white':'border-transparent text-muted hover:bg-paper')}>{p}</button>)}</div>
        <div className="mt-2 divide-y divide-line border-t border-line">{active.filter(c=>platform==='All'||c.platform===platform).slice(0,4).map(c=><button key={c.id} onClick={()=>open('contest',c.id)} className="flex min-h-16 w-full items-center gap-3 text-left hover:bg-paper"><PlatformMark platform={c.platform}/><span className="min-w-0 flex-1"><strong className="block text-sm">{c.title}</strong><span className="text-sm text-muted">{prettyDate(c.start,w.prefs)} · {c.duration} min</span></span><span className="hidden sm:block"><Pill tone={c.registration==='Open'?'green':'orange'}>{c.registration}</Pill></span><span className="text-sm font-bold"><TimeLeft contest={c}/></span></button>)}{!active.some(c=>platform==='All'||c.platform===platform)&&<Empty title="No matching contests"/>}</div>
      </section>
      <Activity/>
    </div>

    <div className="grid gap-4 md:grid-cols-2">
      <section className={cx(panel,'p-5')}><Section title="Reminders"><Btn href="#reminders" style="ghost" after="arrow">Manage</Btn></Section><p className="mt-2 text-sm text-muted">{reminder?`Next: ${reminder.title} · ${prettyDate(reminder.start,w.prefs)}`:'No upcoming reminders.'}</p><div className="mt-3 flex flex-wrap gap-2"><Btn icon="plus" onClick={()=>open('reminder')}>New reminder</Btn></div></section>
      <section className={cx(panel,'p-5')}><Section title="Recent notifications"><Btn href="#notifications" style="ghost" after="arrow">View all</Btn></Section><p className="text-sm text-muted">{w.notices.filter(n=>!n.read).length} unread</p>{w.notices.slice(0,2).map(n=><button className="min-h-11 w-full border-b border-line text-left text-sm font-bold hover:underline" key={n.id} onClick={()=>open('notice',n.id)}>{n.title}</button>)}</section>
    </div>

    <section className={cx(panel,'flex flex-wrap gap-2 p-4')} aria-label="Quick navigation">{[['palette','Browse themes','themes'],['calendar','Open calendar','calendar'],['trophy','View contests','contests'],['puzzle','Explore problems','problems']].map(([i,t,r])=><Btn icon={i} key={r} onClick={()=>go(r)}>{t}</Btn>)}</section>
  </div>
}
