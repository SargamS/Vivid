import {useEffect,useState,type FormEvent} from 'react'
import {Activity,getMetrics,OrbitArt} from './Dashboard'
import {browserZone,id,noticeTypes,platforms,toggle,type Person,type Preferences} from './vivid-service'
import {Avatar,Btn,Empty,Field,Head,Icon,Pill,Section,Select,Tabs,ThemeArt,control,cx,download,go,panel,prettyDate,useVivid} from './vivid-ui'
import {api,setAuthToken} from './api'

const settings=['Account','Notifications','Regional','Extension']
const zones=[...new Set([browserZone,'UTC','America/Los_Angeles','America/Denver','America/Chicago','America/New_York','America/Toronto','America/Sao_Paulo','Europe/London','Europe/Paris','Europe/Berlin','Africa/Lagos','Asia/Dubai','Asia/Kolkata','Asia/Singapore','Asia/Tokyo','Australia/Sydney','Pacific/Auckland'])]
const info:Record<string,{title:string;body:string}>={
  docs:{title:'Documentation',body:'Use the workspace to find sample contests, track daily problems, manage your calendar, and design themes. This preview saves data only in this browser.'},
  contact:{title:'Contact',body:'A production support address has not been configured for this preview.'},
  privacy:{title:'Privacy',body:'The preview stores workspace changes in this browser. It does not transmit account data, deliver external notifications, or contact coding platforms on your behalf.'},
  terms:{title:'Terms',body:'VIVID’s development preview uses illustrative schedules and accounts. Refer to the official coding platforms for registration, rules and current schedules.'},
}

export function Info({page}:{page:string}){
  const data=info[page]??info.docs
  return <div className="mx-auto max-w-3xl p-6 sm:py-18">
    <Head tag="VIVID / Information" title={data.title} desc={data.body}/>
    <Btn href="#landing" icon="left">Back to VIVID</Btn>
  </div>
}

export function Landing(){
  const {w}=useVivid()
  return <div className="mx-auto max-w-7xl px-5 sm:px-8">
    <header className="flex flex-wrap items-center justify-between gap-2 py-4">
      <a href="#landing" className="font-display text-3xl font-extrabold tracking-[-.09em]">VIVID<span className="text-brand">.</span></a>
      <div className="flex gap-2">
        <Btn href="#login">Log in</Btn>
        <Btn style="primary" href={w.session?'#home':'#signup'} after="arrow">{w.session?'Open workspace':'Get started'}</Btn>
      </div>
    </header>
    <section className="relative isolate overflow-hidden rounded-[24px] bg-brand p-7 text-[#211815] sm:p-14">
      <div className="absolute inset-y-0 right-0 -z-10 hidden w-[52%] md:block"><OrbitArt/></div>
      <p className="mb-4 text-sm font-extrabold tracking-[.18em] uppercase">The competitive coding workspace</p>
      <h1 className="max-w-[760px] font-display text-[clamp(3rem,7.5vw,7.5rem)] leading-[.96] font-extrabold tracking-[-.09em]">Your coding world, <em className="font-editorial font-medium">reimagined.</em></h1>
      <p className="mt-5 max-w-md text-base">Contests, daily practice and design-led coding themes. One place for everything you’re working toward.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Btn href="#signup" style="ink" after="arrow">Create an account</Btn>
        <Btn href={w.session?'#home':'#login'} after="arrow">Explore the dashboard</Btn>
      </div>
    </section>
    <section className="my-7 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-line py-4" aria-label="Supported platforms">
      <span className="text-sm font-extrabold uppercase tracking-wider text-muted">Platforms</span>
      {platforms.map(p=><strong key={p} className="text-sm">{p}</strong>)}
    </section>
    <section className="mb-7 grid gap-4 md:grid-cols-[1fr_1.3fr]">
      <div className={cx(panel,'grid content-center gap-3 p-6')}>
        <Pill tone="orange">WORKSPACE PREVIEW</Pill>
        <h2 className="font-display text-3xl font-extrabold tracking-tight">A clearer picture of progress.</h2>
        <p className="text-muted">Build a streak, see your activity over time, and find what to tackle next.</p>
        <Btn className="justify-self-start" href={w.session?'#home':'#login'} after="arrow">Open dashboard</Btn>
      </div>
      <Activity/>
    </section>
    <section className="grid gap-4 md:grid-cols-3">
      {[
        ['trophy','Unified contests','Search upcoming rounds across the platforms you use.','contests'],
        ['puzzle','Daily problems','Track practice, save notes, and revisit your solves.','problems'],
        ['calendar','Calendar & reminders','Organise training and plan for your next contest.','calendar']
      ].map(([icon,title,desc,view])=><article key={title} className={cx(panel,'grid gap-3 p-5')}>
        <Icon name={icon}/>
        <h2 className="font-display text-xl font-extrabold">{title}</h2>
        <p className="text-muted">{desc}</p>
        <Btn href={w.session?`#${view}`:'#login'} className="justify-self-start" after="arrow">Explore</Btn>
      </article>)}
    </section>
    <section className="my-8">
      <Section title="A workspace with personality">
        <Btn href={w.session?'#themes':'#login'} after="arrow">Browse themes</Btn>
      </Section>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {w.themes.filter(t=>t.featured).slice(0,3).map(t=><article key={t.id} className={cx(panel,'overflow-hidden')}>
          <ThemeArt theme={t}/>
          <h3 className="p-3 font-bold">{t.name}</h3>
        </article>)}
      </div>
    </section>
    <section className="my-8 flex flex-wrap justify-between gap-4 rounded-[18px] bg-[#3446ce] p-6 text-white">
      <div><p className="font-bold">VIVID FOR CHROME</p><h2 className="font-display text-3xl font-extrabold">Bring your look with you.</h2></div>
      <Btn href="#extension" after="arrow">Installation guide</Btn>
    </section>
    <section className={cx(panel,'grid gap-4 p-6')}>
      <h2 className="font-display text-3xl font-extrabold">How VIVID works</h2>
      <ol className="grid list-inside list-decimal gap-3 sm:grid-cols-3">
        <li>Choose your coding platforms.</li>
        <li>Plan practice around your contests.</li>
        <li>Make your workspace your own.</li>
      </ol>
      <Btn className="justify-self-start" href="#signup" style="primary" after="arrow">Create an account</Btn>
    </section>
    <footer className="flex flex-wrap items-center justify-between gap-4 py-7">
      <strong>VIVID.</strong>
      <div className="flex flex-wrap gap-2">
        {Object.entries(info).map(([key,v])=><Btn key={key} href={`#info/${key}`} style="ghost">{v.title}</Btn>)}
      </div>
    </footer>
  </div>
}

const authTitles:Record<string,string>={
  login:'Welcome back.',
  signup:'Make it VIVID.',
  forgot:'Reset your password.',
  reset:'Set a new password.',
  verify:'Verify your email.'
}

export function Auth({page}:{page:string}){
  const {set,toast}=useVivid()
  const [error,setError]=useState('')
  const [loading,setLoading]=useState(false)

  const [loginStep,setLoginStep]=useState<'email'|'otp'>('email')
  const [loginEmail,setLoginEmail]=useState('')

  const [forgotStep,setForgotStep]=useState<'email'|'otp'>('email')
  const [forgotEmail,setForgotEmail]=useState('')

  const [verifyEmail,setVerifyEmail]=useState('')

  const finishLogin=async(token:string)=>{
    setAuthToken(token)

    const me=await api.get<{
      id:string
      email:string
      role:string
      createdAt:string
      profile?:{
        displayName?:string
        bio?:string
        avatarUrl?:string
      }
    }>('/users/me')

    const person:Person={
      id:me.id,
      name:me.profile?.displayName||me.email.split('@')[0],
      email:me.email,
      bio:me.profile?.bio||'',
      avatar:me.profile?.avatarUrl||'',
      role:['ADMIN','SUPER_ADMIN'].includes(me.role)?'Admin':'Member',
      joined:Date.parse(me.createdAt)||Date.now(),
      suspended:false
    }

    set(s=>({
      ...s,
      session:person.id,
      people:[...s.people.filter(p=>p.id!==person.id),person]
    }))

    toast('Welcome to VIVID!')
    go(person.role==='Admin'?'admin':'home')
  }

  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    setError('')
    setLoading(true)

    const f=new FormData(e.currentTarget)
    const email=String(f.get('email')??'').toLowerCase().trim()
    const password=String(f.get('password')??'')
    const token=String(f.get('token')??'').trim()

    try{
      if(page==='signup'){
        const name=String(f.get('name')??'').trim()

        if(password!==f.get('confirm')){
          throw Error('The passwords do not match.')
        }

        await api.post('/auth/register',{
          email,
          password,
          displayName:name,
          timezone:browserZone
        })

        setVerifyEmail(email)
        toast('Verification code sent. Check your inbox.')
        go('verify')
      }

      else if(page==='login'){
        if(loginStep==='email'){
          const result=await api.post<{
            message?:string
            needsVerification?:boolean
          }>('/auth/login/request',{email})

          setLoginEmail(email)

          if(result.needsVerification){
            setVerifyEmail(email)
            toast('Verify your email before signing in.')
            go('verify')
          }else{
            setLoginStep('otp')
            toast('If your account can sign in, a code has been sent.')
          }
        }else{
          if(!token||!/^\d{6}$/.test(token)){
            throw Error('Enter the 6-digit code sent to your email.')
          }

          const result=await api.post<{token:string}>(
            '/auth/login/verify',
            {email:loginEmail,token}
          )

          await finishLogin(result.token)
        }
      }

      else if(page==='verify'){
        if(!token||!/^\d{6}$/.test(token)){
          throw Error('Enter the 6-digit verification code.')
        }

        const result=await api.post<{token?:string}>(
          '/auth/verify-email',
          {token}
        )

        if(result.token){
          await finishLogin(result.token)
        }else{
          toast('Email verified! You can now sign in.')
          go('login')
        }
      }

      else if(page==='forgot'){
        if(forgotStep==='email'){
          await api.post('/auth/forgot-password',{email})
          setForgotEmail(email)
          setForgotStep('otp')
          toast('If an account exists, a reset code has been sent.')
        }else{
          if(!token||!/^\d{6}$/.test(token)){
            throw Error('Enter the 6-digit password reset code.')
          }

          const newPassword=String(f.get('password')??'')

          if(newPassword.length<10){
            throw Error('Your new password must have at least 10 characters.')
          }

          if(newPassword!==f.get('confirm')){
            throw Error('The passwords do not match.')
          }

          await api.post('/auth/reset-password',{
            token,
            password:newPassword
          })

          toast('Password reset successfully. Sign in with your email.')
          setForgotStep('email')
          go('login')
        }
      }

      else if(page==='reset'){
        if(!token||!/^\d{6}$/.test(token)){
          throw Error('Enter the 6-digit password reset code.')
        }

        if(password.length<10){
          throw Error('Your new password must have at least 10 characters.')
        }

        if(password!==f.get('confirm')){
          throw Error('The passwords do not match.')
        }

        await api.post('/auth/reset-password',{token,password})
        toast('Password reset successfully.')
        go('login')
      }
    }catch(err){
      setError(err instanceof Error?err.message:'Something went wrong. Please try again.')
    }finally{
      setLoading(false)
    }
  }

  const resend=async()=>{
    setError('')
    setLoading(true)

    try{
      if(page==='login'){
        await api.post('/auth/login/request',{email:loginEmail})
        toast('If your account can sign in, a new code has been sent.')
      }else{
        await api.post('/auth/resend-verification',{email:verifyEmail})
        toast('A new verification code has been sent.')
      }
    }catch(err){
      setError(err instanceof Error?err.message:'Unable to resend the code.')
    }finally{
      setLoading(false)
    }
  }

  const title=
    page==='signup'?'Make it VIVID.':
    page==='login'?'Welcome back.':
    page==='verify'?'Verify your email.':
    page==='forgot'?'Reset your password.':
    'Set a new password.'

  const description=
    page==='signup'?'Create your account and verify your email address.':
    page==='login'
      ?loginStep==='email'
        ?'Enter your email and we’ll send you a sign-in code.'
        :'Enter the 6-digit code sent to your email.'
    :page==='verify'?'Enter the 6-digit verification code sent to your email.':
    page==='forgot'
      ?forgotStep==='email'
        ?'Enter your email to receive a password reset code.'
        :'Enter your reset code and choose a new password.'
    :'Enter your reset code and choose a new password.'

  return <div className="grid min-h-dvh md:grid-cols-2">
    <div className="relative hidden overflow-hidden bg-brand p-10 text-[#211815] md:grid md:content-start">
      <a href="#landing" className="font-display text-4xl font-extrabold tracking-[-.08em]">VIVID.</a>
      <h2 className="mt-14 font-display text-5xl font-extrabold tracking-[-.07em]">
        Your coding world, <em className="font-editorial font-medium">reimagined.</em>
      </h2>
      <div className="absolute bottom-[5%] left-[2%] h-[53%] w-[96%]"><OrbitArt/></div>
    </div>

    <main className="mx-auto grid w-full max-w-lg content-center p-6 sm:p-10">
      <Btn style="ghost" href="#landing" icon="left" className="mb-6 justify-self-start">VIVID home</Btn>

      <Head tag="VIVID / Account" title={title} desc={description}/>

      <form className="grid gap-3" onSubmit={submit}>
        {page==='signup'&&<Field name="Full name">
          <input name="name" autoComplete="name" required maxLength={70} className={control}/>
        </Field>}

        {page==='signup'&&<Field name="Email address">
          <input type="email" name="email" required autoComplete="email" className={control}/>
        </Field>}

        {page==='login'&&loginStep==='email'&&<Field name="Email address">
          <input type="email" name="email" required autoComplete="email" className={control}/>
        </Field>}

        {page==='login'&&loginStep==='otp'&&<>
          <Field name="Email address">
            <input value={loginEmail} readOnly className={control}/>
          </Field>
          <Field name="6-digit sign-in code">
            <input name="token" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" className={control}/>
          </Field>
        </>}

        {page==='verify'&&<>
          <Field name="Email address">
            <input
              type="email"
              name="email"
              required
              value={verifyEmail}
              onChange={e=>setVerifyEmail(e.target.value)}
              autoComplete="email"
              className={control}
            />
          </Field>
          <Field name="6-digit verification code">
            <input name="token" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" className={control}/>
          </Field>
        </>}

        {page==='forgot'&&forgotStep==='email'&&<Field name="Email address">
          <input type="email" name="email" required autoComplete="email" className={control}/>
        </Field>}

        {page==='forgot'&&forgotStep==='otp'&&<>
          <Field name="Email address">
            <input value={forgotEmail} readOnly className={control}/>
          </Field>
          <Field name="6-digit reset code">
            <input name="token" required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} placeholder="000000" className={control}/>
          </Field>
          <Field name="New password">
            <input type="password" name="password" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
          <Field name="Confirm new password">
            <input type="password" name="confirm" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
        </>}

        {page==='signup'&&<>
          <Field name="Password">
            <input type="password" name="password" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
          <Field name="Confirm password">
            <input type="password" name="confirm" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
        </>}

        {page==='reset'&&<>
          <Field name="6-digit reset code">
            <input name="token" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} autoComplete="one-time-code" className={control}/>
          </Field>
          <Field name="New password">
            <input type="password" name="password" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
          <Field name="Confirm new password">
            <input type="password" name="confirm" minLength={10} required autoComplete="new-password" className={control}/>
          </Field>
        </>}

        {error&&<p role="alert" className="text-sm font-bold">{error}</p>}

        <Btn submit style="primary" disabled={loading}>
          {loading?'Please wait…':
            page==='signup'?'Create account':
            page==='login'
              ?loginStep==='email'?'Send sign-in code':'Verify & sign in':
            page==='verify'?'Verify email':
            page==='forgot'
              ?forgotStep==='email'?'Send reset code':'Reset password':
            'Reset password'}
        </Btn>
      </form>

      {page==='login'&&loginStep==='otp'&&<div className="mt-3 flex flex-wrap gap-2">
        <Btn onClick={resend} disabled={loading}>Resend sign-in code</Btn>
        <Btn onClick={()=>{setLoginStep('email');setError('')}}>Change email</Btn>
      </div>}

      {page==='verify'&&<div className="mt-3">
        <Btn onClick={resend} disabled={loading}>Resend verification code</Btn>
      </div>}

      {page==='forgot'&&forgotStep==='otp'&&<div className="mt-3">
        <Btn onClick={()=>{setForgotStep('email');setError('')}}>Change email</Btn>
      </div>}

      <div className="mt-4 flex flex-wrap gap-2">
        {page==='login'?<>
          <Btn href="#signup">Create account</Btn>
          <Btn href="#forgot">Forgot password?</Btn>
        </>:<>
          <Btn href="#login">Back to login</Btn>
          {page==='forgot'&&<Btn href="#signup">Create account</Btn>}
        </>}
      </div>
    </main>
  </div>
}

function PlatformFields({value,onChange}:{value:Preferences;onChange:(change:Partial<Preferences>)=>void}){
  return <div className="grid gap-3 sm:grid-cols-2">
    {platforms.map(p=><div key={p} className="grid gap-1">
      <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={value.platforms.includes(p)} onChange={()=>onChange({platforms:toggle(value.platforms,p)})}/>
        {p}
      </label>
      <input
        aria-label={`${p} handle`}
        className={control}
        placeholder={`${p} handle`}
        value={value.handles[p] ?? ''}
        onChange={e=>onChange({
          handles:{
            ...value.handles,
            [p]:e.target.value,
          },
        })}
      />
    </div>)}
  </div>
}

export function Onboarding(){
  const {w,prefs,toast}=useVivid()
  const [step,setStep]=useState(0)
  const [draft,setDraft]=useState(w.prefs)
  const change=(v:Partial<Preferences>)=>setDraft(p=>({...p,...v}))
  const labels=['Platforms','Region','Notifications & theme']

  return <>
    <Head tag={`Getting started / ${step+1} of 3`} title={labels[step]} desc="Set up the platforms and preferences you want VIVID to use."/>
    <div className={cx(panel,'grid gap-4 p-5')}>
      {step===0?<PlatformFields value={draft} onChange={change}/>:step===1?
        <Field name="Timezone"><Select name="Timezone" value={draft.timezone} onChange={timezone=>change({timezone})} options={zones}/></Field>:
        <>
          <NotificationFields value={draft} onChange={change}/>
          <Field name="Default theme">
            <Select name="Default theme" value={draft.theme} onChange={theme=>change({theme})} options={[{value:'',label:'VIVID original'},...w.themes.filter(t=>t.published).map(t=>({value:t.id,label:t.name}))]}/>
          </Field>
        </>
      }
      <div className="flex gap-2">
        {step>0&&<Btn onClick={()=>setStep(step-1)}>Back</Btn>}
        <Btn style="primary" after="arrow" onClick={()=>{if(step<2)setStep(step+1);else{prefs(draft);toast('Workspace preferences saved.');go('home')}}}>
          {step<2?'Continue':'Finish setup'}
        </Btn>
      </div>
    </div>
  </>
}

function NotificationFields({value,onChange}:{value:Preferences;onChange:(p:Partial<Preferences>)=>void}){
  return <>
    <div>
      <h3 className="mb-1 font-bold">Notification categories</h3>
      <div className="flex flex-wrap gap-2">
        {noticeTypes.map(k=><Btn key={k} pressed={value.noticeTypes.includes(k)} style={value.noticeTypes.includes(k)?'ink':'secondary'} onClick={()=>onChange({noticeTypes:toggle(value.noticeTypes,k)})}>{k}</Btn>)}
      </div>
    </div>
    <div>
      <h3 className="mb-1 font-bold">Delivery</h3>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input type="checkbox" checked={value.channels.includes('In-app')} onChange={()=>onChange({channels:toggle(value.channels,'In-app')})}/>
        In-app notifications
      </label>
      <p className="text-sm text-muted">Desktop push can be enabled below. VIVID sends reminders through the browser notification service.</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field name="Quiet hours start"><input type="time" className={control} value={value.quietFrom} onChange={e=>onChange({quietFrom:e.target.value})}/></Field>
      <Field name="Quiet hours end"><input type="time" className={control} value={value.quietTo} onChange={e=>onChange({quietTo:e.target.value})}/></Field>
    </div>
    <Field name="Default contest reminder">
      <Select name="Default contest reminder" value={value.reminder} onChange={reminder=>onChange({reminder})} options={['24 hours before','1 hour before','15 minutes before']}/>
    </Field>
    <Field name="Daily problem reminder time (leave blank to disable)">
      <input type="time" className={control} value={value.potdTime??''} onChange={e=>onChange({potdTime:e.target.value})}/>
    </Field>
  </>
}

export function Profile(){
  const {w,now,open}=useVivid()
  const u=w.people.find(p=>p.id===w.session)!
  const {entries,streak,weekly}=getMetrics(w,now)
  const [history,setHistory]=useState('Solved problems')
  const completed=[...entries].sort(([,a],[,b])=>b.changed-a.changed)

  return <>
    <Head tag="Account / Workspace" title="Profile" desc="Your coding identity, practice history and favourite themes." action={<Btn href="#settings/Account" icon="edit">Edit profile</Btn>}/>
    <section className={cx(panel,'mb-4 flex flex-wrap items-center gap-5 p-5')}>
      <Avatar size="size-20 text-xl" name={u.name} image={u.avatar}/>
      <div>
        <h2 className="font-display text-2xl font-extrabold">{u.name}</h2>
        <p className="text-sm text-muted">{u.email} · Joined {prettyDate(u.joined,w.prefs,'day')}</p>
        <p className="mt-2">{u.bio||'You haven’t written a bio yet.'}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {Object.entries(w.prefs.handles).filter(([,v])=>v).map(([p,v])=><Pill key={p}>{p}: {v}</Pill>)}
        </div>
      </div>
    </section>
    <div className="mb-4 grid gap-3 sm:grid-cols-3">
      {[[entries.length,'Solved problems'],[streak,'Day streak'],[weekly,'Solved this week']].map(([n,l])=><article key={l} className={cx(panel,'p-4')}>
        <strong className="font-display text-3xl">{n}</strong>
        <p className="text-sm text-muted">{l}</p>
      </article>)}
    </div>
    <Activity detailed/>
    <div className="mt-4"><Tabs items={['Solved problems','Streak history','Favourite themes']} value={history} onChange={setHistory}/></div>
    <div className={cx(panel,'mt-3 max-h-95 divide-y divide-line overflow-auto px-4')}>
      {history==='Solved problems'?completed.map(([key,entry])=>{
        const p=w.problems.find(p=>p.id===key)
        return p&&<button key={key} onClick={()=>open('problem',key)} className="flex min-h-11 w-full flex-wrap justify-between gap-2 py-2 text-left text-sm font-bold">
          <span>{p.title}</span><span className="font-normal text-muted">{prettyDate(entry.changed,w.prefs,'day')}</span>
        </button>
      }):history==='Streak history'?[...new Set(completed.map(([,e])=>prettyDate(e.changed,w.prefs,'day')))].map(d=><p key={d} className="py-3 text-sm">{d} · Practice completed</p>):w.themes.filter(t=>w.favorites.includes(t.id)).map(t=><button key={t.id} className="block min-h-11 w-full text-left text-sm font-bold" onClick={()=>open('theme',t.id)}>{t.name}</button>)}
      {!(history==='Favourite themes'?w.favorites.length:completed.length)&&<Empty title="No history yet"/>}
    </div>
  </>
}

function decodeVapidKey(value:string){
  const padded=value+'='.repeat((4-value.length%4)%4)
  const raw=atob(padded.replace(/-/g,'+').replace(/_/g,'/'))
  return Uint8Array.from(raw,c=>c.charCodeAt(0))
}

function PushSetup(){
  const [status,setStatus]=useState('Checking notification support…')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{
    let alive=true
    if(!('serviceWorker' in navigator)||!('PushManager' in window)){setStatus('Desktop push is not supported by this browser.');return}
    Promise.all([navigator.serviceWorker.getRegistration('/'),api.get<{configured:boolean;enabled:boolean;devices:number}>('/notifications/push/status')]).then(async([reg,server])=>{
      if(!alive)return
      if(!server.configured){setStatus('Desktop push is not configured on the VIVID server. Add the VAPID keys in Render.');return}
      const sub=reg?await reg.pushManager.getSubscription():null
      setStatus(server.enabled&&sub?'Desktop notifications are enabled on this device.':server.enabled?`Desktop notifications enabled on ${server.devices} device(s); this browser has no active subscription.`:'Desktop notifications are not enabled on this device.')
    }).catch(()=>setStatus('Could not check notification settings.'))
    return()=>{alive=false}
  },[])
  const enable=async()=>{
    setBusy(true)
    try{
      if(!('serviceWorker' in navigator)||!('PushManager' in window))throw Error('This browser does not support desktop push notifications.')
      const permission=await Notification.requestPermission()
      if(permission!=='granted')throw Error('Allow notifications in your browser settings to continue.')
      const key=await api.get<{enabled:boolean;publicKey:string|null}>('/notifications/push/public-key')
      if(!key.enabled||!key.publicKey)throw Error('Desktop push is not configured on the VIVID server yet. Add the VAPID public/private keys to the backend.')
      await navigator.serviceWorker.register('/sw.js')
      const registration=await navigator.serviceWorker.ready
      const subscription=await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:decodeVapidKey(key.publicKey)})
      const json=subscription.toJSON()
      if(!json.endpoint||!json.keys?.p256dh||!json.keys?.auth)throw Error('The browser returned an incomplete push subscription.')
      await api.post('/notifications/push/subscriptions',{endpoint:json.endpoint,keys:json.keys})
      await api.patch('/users/me/preferences',{pushNotifications:true})
      setStatus('Desktop notifications are enabled on this device.')
    }catch(e){setStatus(e instanceof Error?e.message:'Could not enable desktop notifications.')}finally{setBusy(false)}
  }
  const test=async()=>{
    setBusy(true)
    try{const result=await api.post<{queued:boolean;devices:number}>('/notifications/push/test',{});setStatus(result.queued?`Test notification queued for ${result.devices} device(s). Check your desktop notification centre.`:'Test notification was not queued.')}catch(e){setStatus(e instanceof Error?e.message:'Could not queue a test notification.')}finally{setBusy(false)}
  }
  const disable=async()=>{
    setBusy(true)
    try{
      const registration=await navigator.serviceWorker.getRegistration('/')
      const subscription=await registration?.pushManager.getSubscription()
      if(subscription){await api.delete('/notifications/push/subscriptions',{endpoint:subscription.endpoint});await subscription.unsubscribe()}
      const remaining=await api.get<{devices:number}>('/notifications/push/status')
      if(!remaining.devices)await api.patch('/users/me/preferences',{pushNotifications:false})
      setStatus(remaining.devices?'Desktop notifications are disabled on this device; other registered devices remain active.':'Desktop notifications are disabled on all devices.')
    }catch(e){setStatus(e instanceof Error?e.message:'Could not disable desktop notifications.')}finally{setBusy(false)}
  }
  return <div className="grid gap-2 rounded-xl border border-line bg-paper p-4">
    <div><h3 className="font-bold">Desktop notifications</h3><p className="mt-1 text-sm text-muted">Receive VIVID reminders as system notifications, even when the website tab is closed. Your browser must remain running, and the server must have VAPID keys configured.</p></div>
    <p className="text-sm" role="status">{status}</p>
    <div className="flex flex-wrap gap-2"><Btn style="primary" disabled={busy} onClick={enable}>{busy?'Working…':'Enable / refresh on this device'}</Btn><Btn disabled={busy} onClick={test}>Send test notification</Btn><Btn disabled={busy} onClick={disable}>Disable on this device</Btn></div>
  </div>
}

export function Settings({initial}:{initial?:string}){
  const {w,set,prefs,toast}=useVivid()
  const tab=settings.includes(initial??'')?initial!:'Account'
  const user=w.people.find(u=>u.id===w.session)!
  const [draft,setDraft]=useState(w.prefs)
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)
  const [syncNote,setSyncNote]=useState('')
  const [accountStatus,setAccountStatus]=useState<any[]>([])
  useEffect(()=>{let live=true;api.get<any[]>('/platform-accounts/status').then(rows=>{if(!live)return;setAccountStatus(rows??[]);const handles={...w.prefs.handles};for(const row of rows??[]){const label=({codeforces:'Codeforces',leetcode:'LeetCode',codechef:'CodeChef',atcoder:'AtCoder',geeksforgeeks:'GeeksforGeeks',hackerrank:'HackerRank',topcoder:'Topcoder',code360:'Code360'} as Record<string,string>)[row.platform];if(label)handles[label as keyof typeof handles]=row.handle;}setDraft(d=>({...d,handles}));prefs({handles});}).catch(()=>{});return()=>{live=false}},[])


  useEffect(()=>{let live=true;api.get<any>('/users/me').then(row=>{if(!live||!row?.preferences)return;const p=row.preferences;const offsets=p.contestOffsets??[60];const reminder=offsets.includes(1440)?'24 hours before':offsets.includes(15)?'15 minutes before':'1 hour before';const noticeTypes=[...w.prefs.noticeTypes.filter(x=>!['Contest','Starting soon','Daily problem','Product update','Account & extension'].includes(x)),...(p.contestAlerts?['Contest']:[]),...((p.contestOffsets??[]).length?['Starting soon']:[]),...(p.potdReminderTime?['Daily problem']:[]),...(p.announcements?['Product update']:[]),...(p.connectedNotifications?['Account & extension']:[])];const patch={timezone:p.timezone,quietFrom:p.quietStart??'',quietTo:p.quietEnd??'',reminder,potdTime:p.potdReminderTime??'09:00',noticeTypes};setDraft(d=>({...d,...patch}));prefs(patch);}).catch(()=>{});return()=>{live=false}},[])

  const change=(p:Partial<Preferences>)=>setDraft(s=>({...s,...p}))

  const updateProfile=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const f=new FormData(e.currentTarget)
    const name=String(f.get('name')).trim()
    const email=String(f.get('email')).trim()
    const avatar=String(f.get('avatar')).trim()
    const bio=String(f.get('bio')).trim()
    if(!name||w.people.some(p=>p.id!==user.id&&p.email.toLowerCase()===email.toLowerCase())||avatar&&!/^https?:\/\//i.test(avatar)){
      setError('Enter a name, unique email, and an HTTP(S) avatar URL if provided.')
      return
    }
    const slugs:Record<string,string>={Codeforces:'codeforces',LeetCode:'leetcode',CodeChef:'codechef',AtCoder:'atcoder',GeeksforGeeks:'geeksforgeeks',HackerRank:'hackerrank',Topcoder:'topcoder',Code360:'code360'}
    setSaving(true);setError('');setSyncNote('')
    try{
      await api.patch('/users/me/profile',{displayName:name,bio})
      const current=await api.get<any[]>('/platform-accounts')
      const existing=new Map((current??[]).map(row=>[row.platform,row]))
      for(const platform of platforms){
        const slug=slugs[platform],handle=(draft.handles[platform]??'').trim()
        if(handle)await api.put(`/platform-accounts/${slug}`,{handle})
        else if(existing.has(slug))await api.delete(`/platform-accounts/${slug}`)
      }
      const capabilities=await api.get<any[]>('/platforms').catch(()=>[])
      const supported=new Set((capabilities??[]).filter(p=>p.capabilities?.profileSync?.status==='automatic'||p.capabilities?.solvedSync?.status==='automatic').map(p=>p.slug))
      const results=await Promise.allSettled(platforms.filter(p=>(draft.handles[p]??'').trim()&&supported.has(slugs[p])).map(p=>api.post(`/platform-accounts/${slugs[p]}/sync`)))
      const completed=results.filter((r):r is PromiseFulfilledResult<any>=>r.status==='fulfilled').map(r=>r.value)
      const profileSynced=completed.filter(r=>r?.profileSynced).length
      const profileFailed=completed.filter(r=>!!r?.profileError).length
      const activityFailed=completed.filter(r=>!!r?.submissionError).length+results.filter(r=>r.status==='rejected').length
      const activityNotExposed=completed.filter(r=>r?.activityStatus==='not_exposed').length
      const refreshed=await api.get<any[]>('/platform-accounts/status').catch(()=>[])
      setAccountStatus(refreshed??[])
      set(s=>({...s,people:s.people.map(p=>p.id===user.id?{...p,name,email,bio,avatar}:p)}))
      prefs(draft)
      setSyncNote(`${profileSynced} profile snapshot${profileSynced===1?'':'s'} updated${profileFailed?`; ${profileFailed} profile fetch${profileFailed===1?'':'es'} failed`:''}${activityFailed?`; ${activityFailed} activity sync${activityFailed===1?'':'s'} failed`:''}${activityNotExposed?`; individual submission history is not publicly exposed by ${activityNotExposed} connected platform${activityNotExposed===1?'':'s'}`:''}. See each platform's status below for details.`)
      toast('Profile and platform handles saved.')
    }catch(err){setError(err instanceof Error?err.message:'Could not save your profile and handles.')}finally{setSaving(false)}
  }

  return <>
    <Head tag="Workspace controls" title="Settings" desc="Manage the way VIVID looks, works, and notifies you."/>
    <Tabs items={settings} value={tab} onChange={s=>go(`settings/${s}`)}/>
    <section className={cx(panel,'mt-4 grid gap-4 p-5')}>
      <Section title={tab}/>
      {tab==='Account'?<>
        <form className="grid gap-3" onSubmit={updateProfile}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field name="Display name"><input name="name" required maxLength={70} className={control} defaultValue={user.name}/></Field>
            <Field name="Email"><input name="email" required type="email" className={control} value={user.email} readOnly/></Field>
          </div>
          <Field name="Avatar URL"><input name="avatar" type="url" className={control} defaultValue={user.avatar}/></Field>
          <Field name="Bio"><textarea name="bio" className={control} defaultValue={user.bio} maxLength={280}/></Field>
          <h3 className="font-bold">Connected platform handles</h3>
          <PlatformFields value={draft} onChange={change}/>
          {accountStatus.length>0&&<div className="grid gap-3 rounded-xl border border-line p-3"><h4 className="text-sm font-bold">Connected coding profiles</h4>{accountStatus.map(row=>{const profile=row.profileData??{};const difficulty=profile.solvedByDifficulty&&typeof profile.solvedByDifficulty==='object'?Object.entries(profile.solvedByDifficulty).filter(([,v])=>Number(v)>0).map(([k,v])=>`${k}: ${v}`).join(' · '):'';const stats=[profile.totalSolved!==null&&profile.totalSolved!==undefined?`${profile.totalSolved} solved`:null,profile.rating!==null&&profile.rating!==undefined?`Rating ${Math.round(profile.rating)}`:null,profile.maxRating!==null&&profile.maxRating!==undefined?`Peak ${Math.round(profile.maxRating)}`:null,profile.rank?String(profile.rank):null,profile.contestsParticipated!==null&&profile.contestsParticipated!==undefined?`${profile.contestsParticipated} contests`:null,difficulty||null,Array.isArray(profile.badges)&&profile.badges.length?`${profile.badges.length} badges`:null].filter(Boolean);return <div key={row.platform} className="grid gap-1 border-t border-line pt-2 text-sm first:border-0 first:pt-0"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold">{row.platform}</span><span className="text-xs text-muted">{row.profileSyncAt?`Profile synced ${new Date(row.profileSyncAt).toLocaleString()}`:'Profile not synced yet'}</span></div>{stats.length?<p className="text-muted">{stats.join(' · ')}</p>:<p className="text-muted">Profile connected; this platform does not expose all statistics publicly.</p>}{profile.profileUrl&&<a className="w-fit text-xs font-semibold text-brand underline underline-offset-2" href={profile.profileUrl} target="_blank" rel="noreferrer">Open public profile</a>}<p className="text-xs text-muted">{profile.source?`Source: ${profile.source} · `:''}Profile: {row.capabilities?.profileSync?.status==='automatic'?'automatic':'unavailable'} · Problem history: {row.capabilities?.solvedSync?.status==='automatic'?(row.capabilities?.solvedSync?.coverage==='recent'?'recent public history':'automatic'): 'limited / unavailable'} · Contest participation: {row.capabilities?.contestParticipation?.status==='automatic'?'detectable from public submissions':'not publicly verifiable'}{row.lastSyncAt?` · Activity synced ${new Date(row.lastSyncAt).toLocaleString()}`:''}{row.profileSyncError?` · Profile error: ${row.profileSyncError}`:row.lastSyncError?` · Activity error: ${row.lastSyncError}`:''}</p></div>})}</div>}
          {error&&<p role="alert" className="text-sm font-bold">{error}</p>}
          {syncNote&&<p className="text-sm text-muted" role="status">{syncNote}</p>}
          <Btn style="primary" className="justify-self-start" disabled={saving} submit>{saving?'Saving & syncing…':'Save profile & sync handles'}</Btn>
        </form>
        <div className="border-t border-line pt-4">
          <h3 className="font-bold">Account security</h3>
          <p className="my-2 text-sm text-muted">Password changes and verified account security need the live service.</p>
          <Btn href="#reset">Password settings</Btn>
        </div>
      </>:tab==='Notifications'?<><NotificationFields value={draft} onChange={change}/><PushSetup/></>:tab==='Regional'?<div className="grid gap-3 sm:grid-cols-3">
        <Field name="Timezone"><Select name="Timezone" value={draft.timezone} onChange={timezone=>change({timezone})} options={zones}/></Field>
        <Field name="Date format"><Select name="Date format" value={draft.dateFormat} onChange={dateFormat=>change({dateFormat})} options={['Readable','ISO']}/></Field>
        <Field name="Time format"><Select name="Time format" value={draft.timeFormat} onChange={timeFormat=>change({timeFormat})} options={['12-hour','24-hour']}/></Field>
      </div>:tab==='Extension'?<>
        <p className="text-sm text-muted">No confirmed connected devices. View installation and platform preferences on the extension page.</p>
        <Btn href="#extension" className="justify-self-start" after="arrow">Extension settings</Btn>
      </>:<p className="text-sm text-muted">Choose a settings section.</p>
      }
      {tab==='Notifications'||tab==='Regional'?<Btn style="primary" className="justify-self-start" onClick={async()=>{prefs(draft);try{const offsets=draft.reminder==='24 hours before'?[1440]:draft.reminder==='15 minutes before'?[15]:[60];await api.patch('/users/me/preferences',{timezone:draft.timezone,quietStart:draft.quietFrom||null,quietEnd:draft.quietTo||null,contestAlerts:draft.noticeTypes.includes('Contest'),contestOffsets:draft.noticeTypes.includes('Starting soon')?offsets:[],potdReminderTime:draft.noticeTypes.includes('Daily problem')?(draft.potdTime||'09:00'):null,announcements:draft.noticeTypes.includes('Product update'),connectedNotifications:draft.noticeTypes.includes('Account & extension')})}catch(e){toast(e instanceof Error?e.message:'Could not save preferences.');return}toast('Preferences saved.')}}>Save preferences</Btn>:null}
    </section>
  </>
}

export function Extension(){
  const {w,prefs,toast}=useVivid()
  const [guide,setGuide]=useState('Install')
  const options=[{value:'',label:'Workspace default'},...w.themes.filter(t=>t.published).map(t=>({value:t.id,label:t.name}))]

  return <>
    <Head tag="VIVID for Chrome" title="Chrome extension" desc="Carry your theme and notification preferences into supported coding websites."/>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-4 rounded-[18px] bg-[#3446ce] p-6 text-white">
      <div>
        <p className="text-sm font-bold">INSTALLATION STATUS</p>
        <h2 className="font-display text-2xl font-extrabold">Not connected</h2>
        <p className="mt-2 text-sm">No official listing or confirmed installation is configured for this preview.</p>
      </div>
      <Btn icon="chrome" onClick={()=>{setGuide('Install');document.getElementById('extension-guide')?.scrollIntoView({block:'nearest'})}}>Installation guide</Btn>
    </div>
    <Tabs items={['Install','Devices','Platform themes','Troubleshooting']} value={guide} onChange={setGuide}/>
    <section id="extension-guide" className={cx(panel,'mt-4 grid gap-4 p-5')}>
      {guide==='Install'?<>
        <Section title="Installation and permissions"/>
        <ol className="grid list-inside list-decimal gap-3 text-sm">
          <li>Install the verified VIVID listing once it is published. If a signed-off developer build is supplied, load that exact build through Chrome’s extension manager.</li>
          <li>Sign into VIVID from the extension and confirm device registration.</li>
          <li>Choose a theme for the supported coding sites. A successful sync requires a backend connection.</li>
        </ol>
        <p className="text-sm text-muted">Review the host permissions before installing. VIVID can style supported sites and show its own notifications; it does not intercept arbitrary desktop alerts.</p>
        <p className="text-sm">Potential platform targets: {platforms.join(', ')}.</p>
      </>:guide==='Devices'?<Empty title="No connected devices" body="Device name, browser, version, last sync and revoke controls require a confirmed connection." icon="chrome"/>:guide==='Platform themes'?w.session?<>
        <Field name="Global extension theme"><Select name="Global extension theme" value={w.prefs.extensionTheme} onChange={extensionTheme=>prefs({extensionTheme})} options={options}/></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          {platforms.map(p=><div key={p} className="rounded-xl border border-line p-3">
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" checked={!w.prefs.extensionDisabled.includes(p)} onChange={()=>prefs({extensionDisabled:toggle(w.prefs.extensionDisabled,p)})}/>
              {p}
            </label>
            <Select name={`${p} theme`} value={w.prefs.extensionByPlatform[p]??''} onChange={v=>prefs({extensionByPlatform:{...w.prefs.extensionByPlatform,[p]:v}})} options={options}/>
          </div>)}
        </div>
        <p className="text-sm text-muted">Preferences are saved locally. Sync is unavailable without an installed, registered extension.</p>
        <Btn className="justify-self-start" onClick={()=>{prefs({extensionTheme:'',extensionByPlatform:{},extensionDisabled:[]});toast('Local extension preferences reset.')}}>Reset extension preferences</Btn>
      </>:<Btn href="#login" className="justify-self-start">Open a preview profile</Btn>:<>
        <Section title="Troubleshooting"/>
        <p className="text-sm">If a registered build isn’t applying a theme, check that site access is allowed, the platform is enabled, and you are signed into the same account. Refresh the coding-site tab after changing a theme.</p>
        <p className="text-sm text-muted">Version, release updates, live compatibility and last sync are not available in this preview.</p>
      </>}
    </section>
  </>
}
