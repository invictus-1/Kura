import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('../ui/app.js', import.meta.url),'utf8')
const code=source.slice(source.indexOf('const writing ='),source.indexOf('const listen ='))+
  source.slice(source.indexOf('let saveTimer'),source.indexOf('function applySnapshot'))
function page(invoke,confirm){
  const events=[], win={destroy:async()=>events.push('closed')}
  const S={set:{theme:'night'}}, T={core:{invoke},dialog:{confirm}}
  const run=new Function('S','T','win','$',code+'\nreturn {invoke,saveSettings,beforeClose}')
  const api=run(S,T,win,()=>({inert:false}))
  return {...api,S,events,close:()=>api.beforeClose({preventDefault(){events.push('prevent')}})}
}
test('close writes the last choice and waits for a favorite already in flight', async()=>{
  const log=[]
  let release
  const page1=page(async (name,args)=>{
    log.push(args?.settings?.theme||name)
    if(name==='patch_game')await new Promise(done=>{release=done})
  })
  page1.invoke('patch_game',{})
  page1.saveSettings()
  page1.S.set.theme='arcade'
  page1.saveSettings()
  const done=page1.close()
  await page1.close()
  await new Promise(r=>setTimeout(r,5))
  assert.deepEqual(page1.events,['prevent','prevent'])
  release()
  await done
  assert.deepEqual(log,['patch_game','arcade','finish_saves'])
  assert.equal(page1.events.at(-1),'closed')
})
test('a failed last save leaves the window open when loss is declined', async()=>{
  let denied=true
  const p=page(async name=>{if(denied && name==='finish_saves')throw Error('disk full')},async()=>false)
  p.saveSettings()
  await p.close()
  assert.deepEqual(p.events,['prevent'])
  denied=false
  await p.close()
  assert.equal(p.events.at(-1),'closed')
})
