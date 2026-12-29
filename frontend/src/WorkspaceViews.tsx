
import {useEffect,useState,type FormEvent} from 'react'
import {api} from './api'
import {dayKey,fromLocal,id,localValue,noticeTypes,platforms,stage,toggle,type EventItem} from './vivid-service'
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
    description:problem.description??'Open the platform to view the full problem statement.',
    url:problem.url??'',
    progress:progress?{status:progress.status==='SOLVED'?'Solved':progress.status==='ATTEMPTED'?'Attempted':'Unsolved',note:progress.notes??'',changed:ms(progress.updatedAt)}:undefined,
    bookmarked:!!progress?.bookmarked
