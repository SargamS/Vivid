import {useEffect, useState, type ChangeEvent} from 'react'
import {api} from './api'
import {baseThemes,categories,platforms,themeDefaults,toggle,type Theme} from './vivid-service'
import {Btn,Empty,Field,Head,Pill,Select,Tabs,ThemeArt,control,cx,download,go,panel,useVivid} from './vivid-ui'

const swatches:Record<string,string>={Tangerine:'#ec7c48',Pink:'#e74894',Cobalt:'#4056d1',Green:'#5ba378',Violet:'#ae8bff',Neutral:'#bcc2c7'}
const colorDist=(a:string,b:string)=>[1,3,5].reduce((s,i)=>s+(parseInt(a.slice(i,i+2),16)-parseInt(b.slice(i,i+2),16))**2,0)

type ThemeTokens={
  mode:'light'|'dark'
  colors:Record<string,string>
  gradients:{primary:{angle:number;stops:string[]};backdrop:{angle:number;stops:string[]}}
  background:{type:'solid'|'gradient';color:string;gradient?:{angle:number;stops:string[]};overlay:string;blur:number}
  typography:{fontFamily:string;monoFamily:string;baseSize:number;lineHeight:number;headingWeight:number}
  editor:Record<string,string>
  syntax:Record<string,string>
  buttons:{background:string;foreground:string;hoverBackground:string;radius:number}
  panels:{background:string;foreground:string;border:string}
  cards:{background:string;foreground:string;border:string}
  borders:{color:string;width:number;radius:number;style:'solid'|'dashed'|'double'}
  shadows:Record<string,{x:number;y:number;blur:number;spread:number;color:string}>
  effects:{glow:number;glassBlur:number;intensity:number;animation:string}
}

const fallbackTokens=(t:Theme):ThemeTokens=>{
  const gradient={angle:135,stops:[t.bg,t.secondary]}
  const shadow={x:0,y:6,blur:t.shadow?18:0,spread:0,color:'#00000033'}
  return {
    mode:t.light?'light':'dark',
    colors:{
      background:t.bg,surface:t.bg,text:t.text,textMuted:t.border,
      primary:t.primary,secondary:t.secondary,accent:t.secondary,
      link:t.primary,success:'#5ba378',warning:'#e9b44c',danger:'#dc5262'
    },
    gradients:{primary:gradient,backdrop:gradient},
    background:{
      type:t.gradient?'gradient':'solid',
      color:t.bg,
      ...(t.gradient?{gradient}:{}),
      overlay:'#00000000',blur:0
    },
    typography:{
      fontFamily:t.font==='Georgia'?'Lora':t.font==='monospace'?'Inter':'Inter',
      monoFamily:'Fira Code',
      baseSize:Math.max(12,Math.min(22,t.size)),
      lineHeight:1.5,
      headingWeight:Math.max(400,Math.min(900,t.weight))
    },
    editor:{
      background:t.editor,foreground:t.text,cursor:t.primary,
      selection:t.selection,lineHighlight:t.hover,gutter:t.bg
    },
    syntax:{
      keyword:t.syntax,string:t.secondary,number:t.primary,
      comment:t.border,function:t.primary,type:t.secondary,
      variable:t.text,operator:t.text
    },
    buttons:{
      background:t.primary,foreground:readable(t.primary),
      hoverBackground:t.hover,radius:Math.max(0,Math.min(32,t.radius))
    },
    panels:{background:t.bg,foreground:t.text,border:t.border},
    cards:{background:t.bg,foreground:t.text,border:t.border},
    borders:{
      color:t.border,width:1,
      radius:Math.max(0,Math.min(32,t.radius)),style:'solid'
    },
    shadows:{small:shadow,medium:shadow,large:shadow},
    effects:{glow:0,glassBlur:0,intensity:0,animation:'none'}
  }
}

function fromTokens(raw:any):ThemeTokens|undefined{
  if(!raw||!raw.colors||!raw.editor||!raw.typography)return undefined
  return raw as ThemeTokens
}

function toTheme(raw:any):Theme{
  const tokens=fromTokens(raw.tokens)
  if(!tokens)throw new Error('The theme returned by the server has an invalid token format.')

  const c=tokens.colors
  const id=String(raw.id)
  return {
    id,
    name:raw.name||'Untitled theme',
    category:raw.category||'Minimal & Professional',
    primary:c.primary,
    secondary:c.secondary,
    bg:c.background,
    text:c.text,
    font:tokens.typography.fontFamily,
    size:tokens.typography.baseSize,
    weight:tokens.typography.headingWeight,
    radius:tokens.borders.radius,
    editor:tokens.editor.background,
    syntax:tokens.syntax.keyword,
    selection:tokens.editor.selection,
    hover:tokens.buttons.hoverBackground,
    border:tokens.borders.color,
    shadow:tokens.shadows.medium.blur>0,
    gradient:tokens.background.type==='gradient',
    effect:'None',
    image:raw.backgroundImageUrl||'',
    description:raw.description||'',
    light:tokens.mode==='light',
    featured:Boolean(raw.isPreset),
    popularity:Number(raw.popularity||0),
    custom:!raw.isPreset,
    published:raw.visibility==='public'&&raw.reviewStatus==='approved',
    review:raw.reviewStatus||'Draft'
  }
}

function readable(color:string){
  const rgb=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]>.179?'#171417':'#fff'
}

function responseList<T>(value:any):T[]{
  if(Array.isArray(value))return value
  if(Array.isArray(value?.items))return value.items
  return []
}

async function loadThemeDetails(rows:any[]):Promise<Theme[]>{
  const results=await Promise.allSettled(
    rows.map(row=>api.get<any>(`/themes/${row.id}`))
  )
  return results.flatMap(result=>{
    if(result.status!=='fulfilled')return []
    try{return [toTheme(result.value)]}catch{return []}
  })
}

export function applyTheme(t:Theme,prefs:ReturnType<typeof useVivid>['prefs']){
  prefs({theme:t.id,mode:t.light?'light':'dark'})
}

export function Themes(){
  const {w,set,open,prefs,toast}=useVivid()
  const [filter,setFilter]=useState('Discover')
  const [category,setCategory]=useState('All categories')
  const [tone,setTone]=useState('Light & dark')
  const [color,setColor]=useState('All colors')
  const [sort,setSort]=useState('Featured')
  const [search,setSearch]=useState('')
  const [limit,setLimit]=useState(12)
  const [loading,setLoading]=useState(true)

  useEffect(()=>{
    let alive=true
    const load=async()=>{
      setLoading(true)
      try{
        const [publicResult,mineResult,favoriteResult]=await Promise.all([
          api.get<any>('/themes',{limit:100,page:1,sort:'popular'}),
          api.get<any>('/themes',{limit:100,page:1,sort:'new',mine:true}).catch(()=>[]),
          api.get<any>('/themes/favorites').catch(()=>[])
        ])

        const rows=[
          ...responseList<any>(publicResult),
          ...responseList<any>(mineResult)
        ]
        const unique=[...new Map(rows.map(row=>[row.id,row])).values()]
        const [details]=await Promise.all([loadThemeDetails(unique)])
        const favoriteIds=responseList<any>(favoriteResult).map(x=>String(x.id))

        if(!alive)return
        set(s=>({
          ...s,
          themes:details,
          favorites:favoriteIds
        }))
      }catch(error){
        if(alive)toast(error instanceof Error?error.message:'Could not load themes.')
      }finally{
        if(alive)setLoading(false)
      }
    }
    load()
    return()=>{alive=false}
  },[set,toast])

  const themes=w.themes.filter(t=>
    (filter==='My themes'?t.custom:
      filter==='Favourites'?w.favorites.includes(t.id):true)&&
    (filter==='Featured'?t.featured:true)&&
    (filter==='Trending'?t.popularity>0:true)&&
    (filter==='Recently added'?true:true)&&
    (category==='All categories'||t.category===category)&&
    (tone==='Light & dark'||t.light===(tone==='Light'))&&
    (color==='All colors'||colorDist(t.primary,swatches[color])<16000)&&
    `${t.name} ${t.category}`.toLowerCase().includes(search.toLowerCase().trim())
  ).sort((a,b)=>
    filter==='Recently added'||sort==='Newest'
      ?0
      :sort==='Popular'||filter==='Trending'
        ?b.popularity-a.popularity
        :Number(b.featured)-Number(a.featured)||b.popularity-a.popularity
  )

  const favorite=async(t:Theme)=>{
    const active=w.favorites.includes(t.id)
    try{
      if(active)await api.delete(`/themes/${t.id}/favorite`)
      else await api.put(`/themes/${t.id}/favorite`)
      set(s=>({...s,favorites:toggle(s.favorites,t.id)}))
    }catch(error){
      toast(error instanceof Error?error.message:'Could not update favourite.')
    }
  }

  const apply=async(t:Theme)=>{
    try{
      await api.post(`/themes/${t.id}/apply`,{})
      applyTheme(t,prefs)
      toast(`${t.name} applied.`)
    }catch(error){
      toast(error instanceof Error?error.message:'Could not apply this theme.')
    }
  }

  return <>
    <Head tag="05 / Make it yours" title="Theme library" desc={`${w.themes.length} themes available for your coding space.`} action={<Btn href="#studio" style="primary" icon="plus">Theme Studio</Btn>}/>

    <section className="mb-5 flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[18px] bg-[#3446ce] p-6 text-white">
      <div>
        <p className="text-sm font-bold tracking-wider uppercase">VIVID for Chrome</p>
        <h2 className="mt-1 font-display text-2xl font-extrabold">Take your theme to the editor.</h2>
      </div>
      <Btn href="#extension" icon="chrome" after="arrow" className="bg-white text-[#27349e]">Explore extension</Btn>
    </section>

    <Tabs items={['Discover','Featured','Trending','Recently added','My themes','Favourites']} value={filter} onChange={s=>{setFilter(s);setLimit(12)}}/>

    <div className="my-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
      <input className={control} value={search} aria-label="Search themes" placeholder="Search themes…" onChange={e=>{setSearch(e.target.value);setLimit(12)}}/>
      <Select name="Category" value={category} onChange={setCategory} options={['All categories',...categories]}/>
      <Select name="Light or dark" value={tone} onChange={setTone} options={['Light & dark','Light','Dark']}/>
      <Select name="Color family" value={color} onChange={setColor} options={['All colors',...Object.keys(swatches)]}/>
      <Select name="Sort themes" value={sort} onChange={setSort} options={['Newest','Popular','Featured']}/>
    </div>

    <p className="mb-3 text-sm text-muted">{loading?'Loading themes…':`${themes.length} matching themes`}</p>

    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {themes.slice(0,limit).map(t=><article key={t.id} className={cx(panel,'min-w-0 overflow-hidden')}>
        <ThemeArt theme={t}/>
        <div className="grid gap-2 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm text-muted">{t.category}</p>
              <h2 className="font-display text-lg font-extrabold">{t.name}</h2>
            </div>
            <Btn icon="heart" title={`Favourite ${t.name}`} pressed={w.favorites.includes(t.id)} className={w.favorites.includes(t.id)?'bg-[#fce5ed] text-[#842746]':undefined} onClick={()=>favorite(t)}/>
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={()=>open('theme',t.id)}>Preview</Btn>
            <Btn style="ink" disabled={w.prefs.theme===t.id} onClick={()=>apply(t)}>{w.prefs.theme===t.id?'Applied':'Apply'}</Btn>
            {t.custom&&<Btn icon="edit" title={`Edit ${t.name}`} href={`#studio/${t.id}`}/>}
          </div>
        </div>
      </article>)}
    </div>

    {!loading&&!themes.length&&<Empty title="No matching themes"/>}
    {limit<themes.length&&<div className="mt-5 text-center"><Btn onClick={()=>setLimit(l=>l+12)}>Show more themes</Btn></div>}
  </>
}

export function ThemeDetails({itemId}:{itemId:string}){
  const {w,prefs,set,toast}=useVivid()
  const t=w.themes.find(x=>x.id===itemId)
  const [loading,setLoading]=useState(false)

  useEffect(()=>{
    if(t)return
    let alive=true
    setLoading(true)
    api.get<any>(`/themes/${itemId}`)
      .then(raw=>{
        if(alive){
          const theme=toTheme(raw)
          set(s=>({...s,themes:[...s.themes,theme]}))
        }
      })
      .catch(error=>toast(error instanceof Error?error.message:'Theme not found.'))
      .finally(()=>{if(alive)setLoading(false)})
    return()=>{alive=false}
  },[itemId,t,set,toast])

  if(!t)return <Empty title={loading?'Loading theme…':'Theme not found'}/>

  const favorite=async()=>{
    const active=w.favorites.includes(t.id)
    try{
      if(active)await api.delete(`/themes/${t.id}/favorite`)
      else await api.put(`/themes/${t.id}/favorite`)
      set(s=>({...s,favorites:toggle(s.favorites,t.id)}))
    }catch(error){
      toast(error instanceof Error?error.message:'Could not update favourite.')
    }
  }

  return <div className="grid gap-3">
    <ThemeArt theme={t}/>
    <h3 className="font-display text-xl font-extrabold">{t.name}</h3>
    <p>{t.description}</p>
    <div className="flex flex-wrap gap-2">
      <Pill>{t.category}</Pill>
      <Pill>{t.light?'Light':'Dark'}</Pill>
      <Pill>{t.custom?'Community':'VIVID Studio'}</Pill>
    </div>
    <p className="text-sm text-muted">Typography: {t.font}, {t.size}px · Supported preview: VIVID workspace. Editor application needs the Chrome extension.</p>
    <p className="text-sm text-muted">Extension targets: {platforms.join(', ')} (live adapter availability unverified).</p>
    <div className="flex flex-wrap gap-2">
      {[t.primary,t.secondary,t.bg,t.text].map((v,i)=><span key={i} className="flex items-center gap-1 text-sm"><i aria-hidden="true" className="size-5 rounded border border-line" style={{background:v}}/>{v}</span>)}
    </div>
    <div className="flex flex-wrap gap-2">
      <Btn style="primary" onClick={async()=>{
        try{
          await api.post(`/themes/${t.id}/apply`,{})
          applyTheme(t,prefs)
          toast(`${t.name} applied.`)
        }catch(error){toast(error instanceof Error?error.message:'Could not apply theme.')}
      }}>Apply theme</Btn>
      <Btn icon="heart" pressed={w.favorites.includes(t.id)} onClick={favorite}>Favourite</Btn>
      <Btn href={`#studio/${t.id}`}>Open in Studio</Btn>
    </div>
  </div>
}

const newTheme=():Theme=>({...baseThemes[40],...themeDefaults,id:'',name:'Untitled theme',description:'A new workspace palette.',featured:false,popularity:0,custom:true,published:false})

const colorFields=[['primary','Primary'],['secondary','Secondary'],['bg','Background'],['text','Text'],['editor','Editor background'],['syntax','Syntax'],['selection','Selection'],['hover','Hover'],['border','Border']] as const

function makePayload(t:Theme){
  return {
    name:t.name.trim(),
    description:t.description,
    category:t.category,
    tags:[],
    tokens:fallbackTokens(t)
  }
}

function themeFromImport(source:any):Theme{
  if(source?.format==='vivid-theme'&&source.tokens){
    return toTheme({
      id:'',
      name:source.name,
      description:source.description,
      category:source.category,
      isPreset:false,
      visibility:'private',
      tokens:source.tokens
    })
  }

  const base=newTheme()
  if(!source||typeof source.name!=='string'||!source.name.trim()||
    colorFields.some(([k])=>typeof source[k]!=='string'||!/^#[a-f0-9]{6}$/i.test(source[k]))) {
    throw new Error('Import a valid VIVID theme JSON file with six-digit hexadecimal colors.')
  }

  for(const k of Object.keys(base) as (keyof Theme)[]){
    const v=source[k]
    if(typeof v===typeof base[k]&&!['id','image','published','review','custom','featured'].includes(k)){
      (base as unknown as Record<string,unknown>)[k]=v
    }
  }
  base.size=Math.max(14,Math.min(24,base.size))
  base.radius=Math.max(0,Math.min(30,base.radius))
  return base
}

export function Studio({itemId}:{itemId?:string}){
  const {w,set,prefs,toast}=useVivid()
  const original=w.themes.find(x=>x.id===itemId)
  const [t,setT]=useState<Theme>(()=>original??newTheme())
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)

  useEffect(()=>{
    if(!itemId){
      setT(newTheme())
      return
    }
    if(original){
      setT(original)
      return
    }
    let alive=true
    api.get<any>(`/themes/${itemId}`)
      .then(raw=>{if(alive)setT(toTheme(raw))})
      .catch(err=>{if(alive)setError(err instanceof Error?err.message:'Could not load theme.')})
    return()=>{alive=false}
  },[itemId,original])

  const update=<K extends keyof Theme,>(key:K,value:Theme[K])=>setT(s=>({...s,[key]:value}))

  const save=async(publish:boolean,duplicate=false)=>{
    if(!t.name.trim()){
      setError('Name your theme before saving.')
      return
    }
    if(t.name.trim().length>60){
      setError('Theme names must be 60 characters or fewer.')
      return
    }

    setSaving(true)
    setError('')

    try{
      let saved:any
      const payload=makePayload(t)

      if(original?.custom&&!duplicate){
        saved=await api.patch<any>(`/themes/${original.id}`,payload)
      }else{
        saved=await api.post<any>('/themes',{
          ...payload,
          name:duplicate?`${t.name.trim()} copy`.slice(0,60):t.name.trim()
        })
      }

      if(publish){
        saved=await api.put<any>(`/themes/${saved.id}/visibility`,{visibility:'public'})
      }

      const detail=await api.get<any>(`/themes/${saved.id}`)
      const theme=toTheme(detail)

      set(s=>({
        ...s,
        themes:s.themes.some(x=>x.id===theme.id)
          ?s.themes.map(x=>x.id===theme.id?theme:x)
          :[...s.themes,theme]
      }))

      toast(publish?'Theme submitted for public review.':'Theme draft saved.')
      go(`studio/${theme.id}`)
    }catch(err){
      setError(err instanceof Error?err.message:'Could not save your theme.')
    }finally{
      setSaving(false)
    }
  }

  const importTheme=async(e:ChangeEvent<HTMLInputElement>)=>{
    const file=e.target.files?.[0]
    if(!file)return
    try{
      if(file.size>3*1024*1024)throw new Error('Theme files must be under 3 MB.')
      const source=JSON.parse(await file.text())
      setT(themeFromImport(source))
      setError('')
    }catch(err){
      setError(err instanceof Error?err.message:'Invalid theme JSON file.')
    }finally{
      e.target.value=''
    }
  }

  const upload=(e:ChangeEvent<HTMLInputElement>)=>{
    const f=e.target.files?.[0]
    if(!f)return
    if(f.size>750000||!['image/jpeg','image/png','image/webp','image/gif'].includes(f.type)){
      setError('Choose a PNG, JPEG, WebP, or GIF under 750 KB.')
      return
    }
    const r=new FileReader()
    r.onload=()=>{
      update('image',String(r.result))
      setError('Background images are preview-only until asset upload is connected.')
    }
    r.readAsDataURL(f)
  }

  const remove=async()=>{
    if(!original?.custom)return
    if(!confirm('Delete this theme?'))return
    try{
      await api.delete(`/themes/${original.id}`)
      set(s=>({
        ...s,
        themes:s.themes.filter(x=>x.id!==original.id),
        favorites:s.favorites.filter(x=>x!==original.id)
      }))
      if(w.prefs.theme===original.id)prefs({theme:''})
      toast('Theme deleted.')
      go('themes')
    }catch(err){
      setError(err instanceof Error?err.message:'Could not delete this theme.')
    }
  }

  return <>
    <Head tag="Theme lab / Editor" title="Theme Studio" desc="Create a signature look for your workspace. Preview changes as you go." action={<Btn href="#themes" icon="left">Theme library</Btn>}/>

    <div className="grid items-start gap-4 xl:grid-cols-2">
      <div className={cx(panel,'grid gap-4 p-5')}>
        <Field name="Preset">
          <Select name="Theme preset" value="" onChange={i=>{
            const p=baseThemes.find(x=>x.id===i)
            if(p)setT(s=>({...p,id:s.id,custom:s.custom,name:s.name,published:s.published}))
          }} options={[{value:'',label:'Choose a preset'},...baseThemes.filter(p=>p.featured).map(p=>({value:p.id,label:p.name}))]}/>
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="Theme name"><input className={control} value={t.name} onChange={e=>update('name',e.target.value)} maxLength={60}/></Field>
          <Field name="Category"><Select name="Category" value={t.category} onChange={x=>update('category',x)} options={categories}/></Field>
        </div>

        <Field name="Description"><textarea className={control} value={t.description} onChange={e=>update('description',e.target.value)} rows={2}/></Field>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {colorFields.map(([k,name])=><Field key={k} name={name}><input className={control} type="color" value={t[k]} onChange={e=>update(k,e.target.value)}/></Field>)}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field name="Typography"><Select name="Typography" value={t.font} onChange={x=>update('font',x)} options={['Manrope','DM Sans','monospace','Georgia']}/></Field>
          <Field name="Font weight"><Select name="Font weight" value={String(t.weight)} onChange={x=>update('weight',Number(x))} options={['400','500','600','700','800']}/></Field>
          <Field name={`Font size · ${t.size}px`}><input className="min-h-11" type="range" min="14" max="24" value={t.size} onChange={e=>update('size',+e.target.value)}/></Field>
          <Field name={`Corner radius · ${t.radius}px`}><input className="min-h-11" type="range" min="0" max="30" value={t.radius} onChange={e=>update('radius',+e.target.value)}/></Field>
          <Field name="Visual effect"><Select name="Visual effect" value={t.effect} onChange={x=>update('effect',x)} options={['None','Grid','Dots']}/></Field>
          <Field name="Appearance"><Select name="Appearance" value={t.light?'Light':'Dark'} onChange={x=>update('light',x==='Light')} options={['Light','Dark']}/></Field>
        </div>

        <div className="flex flex-wrap gap-2">
          {([['gradient','Gradient'],['shadow','Panel shadow']] as const).map(([k,n])=><Btn key={k} pressed={t[k]} style={t[k]?'ink':'secondary'} onClick={()=>update(k,!t[k])}>{n}</Btn>)}
          {t.image&&<Btn onClick={()=>update('image','')}>Remove image</Btn>}
        </div>

        <Field name="Background image"><input className={control} type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={upload}/></Field>
        <Field name="Import theme JSON"><input className={control} type="file" accept=".json,application/json" onChange={importTheme}/></Field>

        {error&&<p role="alert" className="text-sm font-bold">{error}</p>}

        <div className="flex flex-wrap gap-2">
          <Btn style="primary" disabled={saving} onClick={()=>save(false)}>{saving?'Saving…':original?.custom?'Update theme':'Save draft'}</Btn>
          <Btn style="ink" disabled={saving} onClick={()=>save(true)}>Submit for review</Btn>
          <Btn disabled={saving} onClick={()=>save(false,true)}>Duplicate</Btn>
          <Btn onClick={()=>download('vivid-theme.json',JSON.stringify({
            format:'vivid-theme',
            schemaVersion:1,
            name:t.name,
            description:t.description,
            category:t.category,
            tags:[],
            tokens:fallbackTokens(t)
          },null,2))}>Export JSON</Btn>
          <Btn onClick={()=>{setT(original??newTheme());setError('')}}>Reset</Btn>
          {original?.custom&&<Btn icon="trash" onClick={remove}>Delete</Btn>}
        </div>
      </div>

      <div className={cx(panel,'min-w-0 overflow-hidden xl:sticky xl:top-22')}>
        <ThemeArt theme={t}/>
        <div className="grid gap-4 p-5" style={{
          color:t.text,
          fontFamily:t.font,
          fontSize:t.size,
          fontWeight:t.weight,
          backgroundColor:t.bg,
          backgroundImage:t.effect==='Dots'
            ?`radial-gradient(${t.border} 1px,transparent 1px)`
            :t.effect==='Grid'
              ?`linear-gradient(${t.border}55 1px,transparent 1px),linear-gradient(90deg,${t.border}55 1px,transparent 1px)`
              :t.gradient?`linear-gradient(135deg,${t.bg},${t.secondary})`:undefined,
          backgroundSize:t.effect==='None'?undefined:'16px 16px'
        }}>
          <div className="font-extrabold">LIVE PREVIEW / {t.name}</div>
          <div className="p-4" style={{background:t.bg,border:`1px solid ${t.border}`,borderRadius:t.radius,boxShadow:t.shadow?'0 8px 18px #0003':'none'}}>
            <h2 className="text-xl font-extrabold">Your coding world</h2>
            <p className="my-2">{t.description}</p>
            <button type="button" onClick={()=>toast('Theme preview action.')} className="min-h-11 px-4 hover:bg-[var(--theme-hover)]" style={{'--theme-hover':t.hover,backgroundColor:t.primary,color:readable(t.primary),borderRadius:t.radius} as React.CSSProperties}>Preview button</button>
          </div>
          <pre className="overflow-auto p-4 text-sm" style={{background:t.editor,color:t.syntax,borderRadius:t.radius}}>
            <code>const vivid = {'{'}{'\n'}  theme: <span style={{background:t.selection,color:readable(t.selection)}}>"{t.name}"</span>,{'\n'}  status: "ready"{'\n'}{'}'};</code>
          </pre>
        </div>
      </div>
    </div>
  </>
}
