export const platforms = ['Codeforces', 'LeetCode', 'CodeChef', 'AtCoder', 'GeeksforGeeks', 'HackerRank', 'Topcoder', 'Code360'] as const
export type Platform = typeof platforms[number]
export const platformURLs: Record<Platform, string> = {
  Codeforces:'https://codeforces.com/contests', LeetCode:'https://leetcode.com/contest/', CodeChef:'https://www.codechef.com/contests',
  AtCoder:'https://atcoder.jp/contests/', GeeksforGeeks:'https://www.geeksforgeeks.org/events/', HackerRank:'https://www.hackerrank.com/contests',
  Topcoder:'https://www.topcoder.com/challenges', Code360:'https://www.naukri.com/code360/contests'
}
export const categories = ['Cosmos & Neon','Retro & Playful','City & Architecture','Nature & Earth','Minimal & Professional','Abstract & Experimental','Dark & Monochrome','Pastel & Dreamy','Gaming & Cyber','Warm & Cozy']
export type Contest = {id:string; title:string; platform:Platform; start:number; duration:number; registration:string; participated?:boolean}
export type Problem = {id:string; title:string; platform:Platform; difficulty:string; tags:string[]; date:number; description:string; url:string}
export type Theme = {id:string; name:string; category:string; primary:string; secondary:string; bg:string; text:string; font:string; size:number; weight:number; radius:number; editor:string; syntax:string; selection:string; hover:string; border:string; shadow:boolean; gradient:boolean; effect:string; image:string; description:string; light:boolean; featured:boolean; popularity:number; custom?:boolean; published?:boolean; review?:string}
export type EventItem = {id:string; title:string; start:number; kind:'Event'|'Reminder'; category:string; repeat:string; color:string; enabled:boolean; source?:string}
export type Notice = {id:string; title:string; body:string; type:string; date:number; read:boolean; target?:string}
export type Person = {id:string; name:string; email:string; bio:string; avatar:string; role:'Member'|'Admin'; joined:number; suspended:boolean}
export type Preferences = {mode:string; theme:string; timezone:string; dateFormat:string; timeFormat:string; channels:string[]; noticeTypes:string[]; quietFrom:string; quietTo:string; reminder:string; potdTime?:string; handles:Partial<Record<Platform,string>>; platforms:Platform[]; privateProfile:boolean; compact:boolean; extensionTheme:string; extensionByPlatform:Partial<Record<Platform,string>>; extensionDisabled:Platform[]}
export type Workspace = {
  session:string|null; people:Person[]; contests:Contest[]; problems:Problem[]; themes:Theme[];
  events:EventItem[]; notices:Notice[]; bookmarks:string[]; contestBookmarks:string[]; favorites:string[];
  progress:Record<string,{status:string; note:string; changed:number}>; prefs:Preferences; recent:string[]; logs:string[];
}
const hour = 3600000
const day = hour * 24
export const noticeTypes = ['Contest','Starting soon','Daily problem','Reminder','Product update','Account & extension']
const themeGroups = [
  ['Cosmic Bloom','Event Horizon','Solar Flare','Lunar Dust','Ion Storm','Nova Signal'],
  ['Peach Arcade','Cassette Club','Pixel Soda','Memphis Pop','Cherry Cola','Vinyl Dusk'],
  ['Metro Blue','Concrete Study','Shoreditch','Night Terminal','Glass District','Osaka Grid'],
  ['Forest Relay','Moss & Stone','Alpine Fog','Blue Lagoon','Desert Trail','Wild Fern'],
  ['Studio White','Clean Slate','Graph Paper','Type Foundry','Paper Stack','Quiet Office'],
  ['Liquid Geometry','Optical Echo','Signal Noise','Color Field','Chromatic Fold','Prism Index'],
  ['Carbon Ink','Noir Mode','Shadow Type','Graphite','Midnight Ash','Deep Onyx'],
  ['Cloud Candy','Apricot Milk','Lilac Letter','Blue Hush','Peony Paper','Soft Horizon'],
  ['Cyber Circuit','Arcade Night','Critical Hit','Night Raid','Pixel Arena','Synth Runner'],
  ['Sundown Café','Cinnamon Code','Honey Glow','Fireside','Terracotta','Amber Room'],
]
const palettes = [
  ['#ae8bff','#f284cd','#171025','#f5eaff'],['#ff5f59','#2f3cde','#ffede8','#331313'],
  ['#7caafe','#fb9b53','#182733','#f1f8ff'],['#5ba378','#d69152','#edf1e6','#162b20'],
  ['#4056d1','#ef8969','#f3f1ed','#22212f'],['#e74894','#3c4ce4','#f7e8ed','#381b32'],
  ['#bcc2c7','#8797a4','#18191d','#f7f7f8'],['#9363bd','#ef899a','#faeefa','#3b254d'],
  ['#58deba','#e774b9','#102627','#e5fff7'],['#ec7c48','#b53c4c','#fff0d8','#402417'],
]
export const themeDefaults = {font:'Manrope',size:15,weight:600,radius:12,editor:'#1e1b28',syntax:'#f6a2c4',selection:'#504296',hover:'#ed9259',border:'#ab998e',shadow:true,gradient:false,effect:'None',image:''}
export const baseThemes:Theme[] = themeGroups.flatMap((group,g) => group.map((name,i) => {
  const [primary,secondary,bg,text] = palettes[g]
  return { ...themeDefaults,id:`t${g}-${i}`,name,category:categories[g],primary:i%3===1?secondary:i%3===2?palettes[(g+2)%10][0]:primary,secondary,bg,text,font:['Manrope','DM Sans','monospace'][i%3],gradient:i%3===1,light:![0,2,6,8].includes(g),description:`A ${categories[g].toLowerCase()} workspace with a ${['focused','expressive','refined','quiet','graphic','playful'][i]} palette for your next coding session.`,featured:i===0,popularity:1030-g*27-i*101,published:true}
}))
export const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
export const dayKey = (time:number, timezone=browserZone) => new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(time)
export function fromLocal(value:string, timezone:string) {
  const raw = Date.parse(`${value}Z`)
  if(!Number.isFinite(raw)) return NaN
  let result = raw
  for(let i=0;i<2;i++) result += raw-Date.parse(`${localValue(result,timezone,true)}Z`)
  return result
}
export function localValue(time:number,timezone:string,seconds=false) {
  const date = dayKey(time,timezone)
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:timezone,hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{}),hourCycle:'h23'}).format(time)
  return `${date}T${clock}`
}
export const id = () => globalThis.crypto.randomUUID()
export const defaultPrefs:Preferences = {mode:'light',theme:'',timezone:browserZone,dateFormat:'Readable',timeFormat:'12-hour',channels:['In-app'],noticeTypes:[...noticeTypes],quietFrom:'22:00',quietTo:'07:00',reminder:'1 hour before',potdTime:'09:00',handles:{Codeforces:'alex_morgan',LeetCode:'alexcodes'},platforms:[...platforms],privateProfile:false,compact:false,extensionTheme:'',extensionByPlatform:{},extensionDisabled:[]}
const samples = [
  ['Minimum Window Substring','Hard',['Strings','Sliding Window'],'Find the smallest substring of s containing every character of t, including duplicates.','https://leetcode.com/problems/minimum-window-substring/'],
  ['Watermelon','Easy',['Math'],'Determine whether an even-weight split is possible, with both parts positive.','https://codeforces.com/problemset/problem/4/A'],
  ['Chef and Digits','Easy',['Math','Implementation'],'Work with digits and count the operations needed to reach a target.','https://www.codechef.com/practice'],
  ['Vacation','Medium',['Dynamic Programming'],'Choose a daily activity without repeating it on consecutive days, maximising the total score.','https://atcoder.jp/contests/dp/tasks/dp_c'],
  ['Longest Increasing Subsequence','Medium',['Dynamic Programming','Arrays'],'Find the length of the longest strictly increasing subsequence.','https://www.geeksforgeeks.org/problems/longest-increasing-subsequence-1587115620/1'],
  ['Array Manipulation','Hard',['Arrays','Prefix Sum'],'Apply range additions efficiently and return the largest value.','https://www.hackerrank.com/challenges/crush/problem'],
] as const
function seed():Workspace {
  const now=Date.now()
  const morning=new Date(); morning.setHours(12,0,0,0)
  const contests:Contest[] = [
    ['Codeforces Round #1024 (Div. 2)','Codeforces',day+hour*8,120,'Open'],
    ['Weekly Contest 451','LeetCode',day*2+hour*5,90,'Open'],
    ['Starters 187','CodeChef',day*3+hour*6,120,'Open'],
    ['AtCoder Beginner Contest 407','AtCoder',day*5+hour*4,100,'Opens soon'],
    ['GFG Weekly Coding Contest','GeeksforGeeks',day*6,120,'Open'],
    ['Algorithms Practice Cup','HackerRank',-hour*.35,90,'Live'],
    ['Codeforces Educational Round','Codeforces',-day*4,120,'Closed'],
    ['Biweekly Contest 156','LeetCode',-day*7,90,'Closed'],
  ].map(([title,platform,offset,duration,registration],i)=>({id:`c${i}`,title:String(title),platform:platform as Platform,start:now+Number(offset),duration:Number(duration),registration:String(registration)}))
  const ordered:Platform[] = ['LeetCode','Codeforces','CodeChef','AtCoder','GeeksforGeeks','HackerRank']
  const archiveNames = [
    ['Two Sum','Valid Anagram','Merge Intervals','Binary Search','Coin Change','Product of Array Except Self','Number of Islands','Jump Game','Climbing Stairs','Decode Ways','Course Schedule','House Robber','Rotate Image','Maximum Subarray'],
    ['Way Too Long Words','Team','Bit++','Petya and Strings','Helpful Maths','Beautiful Matrix','Lucky Division','Boy or Girl','Next Round','Football','Taxi','Dragons','Dubstep','Puzzles'],
    ['The Lead Game','Small Factorials','Lucky Four','ATM','Enormous Input Test','Turbo Sort','Life, the Universe, and Everything','Coins and Triangle','Packaging Cupcakes','Chef and Operators','Counting Pretty Numbers','Lapindromes','Bear and Candies','GCD and LCM'],
    ['Frog 1','Frog 2','Knapsack 1','Knapsack 2','Longest Common Subsequence','Grid 1','Coins','Sushi','Stones','Deque','Candies','Slimes','Matching','Digit Sum'],
    ['Kadane’s Algorithm','Missing Number','Rotate Array','Equilibrium Point','Stock Buy and Sell','Leaders in an Array','Merge Without Extra Space','Parenthesis Checker','Detect Loop','Reverse a Linked List','Max Sum Subarray','Longest Common Prefix','Count Inversions','Next Greater Element'],
    ['Sparse Arrays','Left Rotation','Dynamic Array','2D Array','Balanced Brackets','Queue Using Two Stacks','Ice Cream Parlor','Frequency Queries','Sherlock and Anagrams','Making Anagrams','Minimum Swaps 2','New Year Chaos','Repeated String','Counting Valleys'],
  ]
  const problems:Problem[] = Array.from({length:37},(_,offset)=>samples.map(([title,difficulty,tags,description,url],j) => {
    const date = new Date(morning); date.setDate(date.getDate()-offset)
    const name = offset === 0 ? title : archiveNames[j][(offset-1)%14]
    return {id:`p${offset}-${j}`,title:name,difficulty:offset===0?difficulty:['Easy','Medium','Hard'][(offset+j)%3],tags:[...tags],description:offset===0?description:`Archived ${ordered[j]} practice entry. Open the platform to find the full problem statement for ${name}.`,url:offset===0?url:platformURLs[ordered[j]],date:+date,platform:ordered[j]}
  })).flat()
  const progress:Workspace['progress'] = {}
  problems.filter((_,i)=>i>=6 && (i<48 ? i%6<2+(Math.floor(i/6)%3) : (i*17)%23<15)).slice(0,128).forEach(p=>{progress[p.id]={status:'Solved',note:'',changed:p.date}})
  return {
    session:'demo',people:[{id:'demo',name:'Alex Morgan',email:'alex@vivid.example',bio:'Algorithms, espresso, and one more round.',avatar:'',role:'Member',joined:now-120*day,suspended:false},{id:'admin',name:'Jordan Lee',email:'admin@vivid.example',bio:'VIVID workspace administrator.',avatar:'',role:'Admin',joined:now-160*day,suspended:false},{id:'mila',name:'Mila Chen',email:'mila@vivid.example',bio:'',avatar:'',role:'Member',joined:now-2*day,suspended:false}],
    contests,problems,themes:baseThemes,progress,prefs:defaultPrefs,bookmarks:[],contestBookmarks:[],favorites:['t0-0'],recent:[],logs:['Preview workspace initialized'],
    events:[{id:'e0',title:'Evening practice',start:now+hour*8,kind:'Reminder',category:'Custom',repeat:'Daily',color:'#ff773d',enabled:true}],
    notices:[
      {id:'n0',title:'Your daily problem is ready',body:'A fresh LeetCode challenge is waiting for you.',type:'Daily problem',date:now-hour,read:false,target:'problems'},
      {id:'n1',title:'Codeforces registration is open',body:'Make time for the next Division 2 round.',type:'Contest',date:now-hour*3,read:false,target:'contests'},
      {id:'n2',title:'Meet the new Theme Studio',body:'Build a workspace that feels like you.',type:'Product update',date:now-day,read:true,target:'studio'},
      {id:'n3',title:'Practice reminder created',body:'Evening practice is on your calendar.',type:'Reminder',date:now-day*2,read:true,target:'reminders'},
    ],
  }
}
// Preview persistence is intentionally confined to this adapter. Replace it with
// the documented VIVID transport once the API contract is supplied.
export interface WorkspaceRepository {
  load():Workspace
  save(workspace:Workspace):void
}
const key = 'vivid.preview.v1'
export const previewRepository:WorkspaceRepository = {
  load(){try {const value=localStorage.getItem(key); return value?JSON.parse(value):seed()} catch {return seed()}},
  save(workspace){localStorage.setItem(key,JSON.stringify(workspace))},
}
export const toggle = <T,>(items:T[], item:T) => items.includes(item)?items.filter(i=>i!==item):[...items,item]
export function upcoming(workspace:Workspace, now:number){return workspace.contests.filter(c=>c.start>now).sort((a,b)=>a.start-b.start)}
export function stage(c:Contest,now:number){return c.start>now?'Upcoming':c.start+c.duration*60000>now?'Ongoing':'Past'}
export function countdown(start:number, now:number){const s=Math.max(0,Math.floor((start-now)/1000));return [Math.floor(s/86400),Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60]}
