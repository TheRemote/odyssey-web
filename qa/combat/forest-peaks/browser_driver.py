# Candidate-only manual QA helpers. Executed by browser_exec with its real browser helpers.
import json,os,pathlib,time,math
from collections import deque
FOREST_ROOT=pathlib.Path('/home/james/odyssey-web')
FOREST_PRIVATE=FOREST_ROOT/'.private/maintenance/forest-peaks'
FOREST_QA=FOREST_ROOT/'qa/combat/forest-peaks'

def forest_install():
    js('''(()=>{window.forestEvents=[];const original=window.fetch;window.fetch=function(url,...args){return original.call(this,url,...args).then(r=>{if(String(url).startsWith('/api/')&&args[0]?.method==='POST')r.clone().json().then(d=>forestEvents.push({path:String(url),event:d.event??null,experience:d.experience??null,damage:d.damage??null,ok:d.ok??null,message:d.message??'',state:d.state,character:d.character,inventory:d.inventory,loot:d.groundItems?.filter(i=>i.key.startsWith('loot:')),monsters:d.combat?.monsters}));return r;});};return true;})()''')

def forest_resume(token_file='qa-token.json'):
    token=json.loads((FOREST_PRIVATE/token_file).read_text())['token']
    new_tab('http://127.0.0.1:8092/api/health');wait_for_load()
    # Old same-origin QA tabs write their token on every snapshot. Retire only
    # candidate app tabs so another character cannot overwrite this one's token.
    for target in cdp('Target.getTargets')['targetInfos']:
        if target.get('type')=='page' and target.get('url','').startswith('http://127.0.0.1:8092/') and '/api/health' not in target['url']:
            cdp('Target.closeTarget',targetId=target['targetId'])
    js('localStorage.setItem("odyssey.exploration.sessionId",'+json.dumps(token)+');true')
    cdp('Page.addScriptToEvaluateOnNewDocument',source="window.qaErrors=[];addEventListener('error',e=>qaErrors.push(e.message));addEventListener('unhandledrejection',e=>qaErrors.push(String(e.reason)));")
    goto_url('http://127.0.0.1:8092/');wait_for_load();cdp('Page.bringToFront');cdp('Emulation.setFocusEmulationEnabled',enabled=True);time.sleep(.35)
    assert js('__debug.state().state') is not None
    forest_install()

def forest_view():return js('__debug.state()')
def forest_snapshot():return js('(async()=>{const r=await fetch("/api/state?sessionId="+encodeURIComponent(localStorage.getItem("odyssey.exploration.sessionId")));if(!r.ok)throw Error("candidate state unavailable");return r.json();})()')
def forest_wait(travel=True):
    deadline=time.monotonic()+5
    while True:
        s=forest_view()
        if not s['loading'] and (not travel or not s['animation']['active']):return s
        assert time.monotonic()<deadline,'UI action/travel did not settle'
        time.sleep(.03)
def forest_click(selector):
    ok=js('(()=>{const b=document.querySelector('+json.dumps(selector)+');if(!b||b.disabled)return false;b.click();return true;})()')
    assert ok,selector
    time.sleep(.025)
    return forest_wait()
def forest_jump(mid):
    js('document.querySelector("#map-select").value='+json.dumps(str(mid))+';true')
    result=forest_click('#jump');assert result['state']['mapId']==mid
    return result

def forest_move(direction,running=False):
    key={'up':'ArrowUp','down':'ArrowDown','left':'ArrowLeft','right':'ArrowRight'}[direction]
    js('''(()=>{const c=document.querySelector('#world');c.focus();const k='''+json.dumps(key)+''',shift='''+json.dumps(running)+''';c.dispatchEvent(new KeyboardEvent('keydown',{key:k,code:k,shiftKey:shift,bubbles:true}));c.dispatchEvent(new KeyboardEvent('keyup',{key:k,code:k,shiftKey:false,bubbles:true}));return true;})()''')
    time.sleep(.035)
    return forest_wait()

def forest_path(snapshot,target):
    p=snapshot['state'];tiles={(t['x'],t['y']):t for t in snapshot['map']['tiles']};occupied={(m['x'],m['y']) for m in snapshot['combat']['monsters']};opened=set(snapshot.get('ordinaryDoors',[])+snapshot.get('unlockedDoors',[]));mid=p['mapId']
    dirs=[('up',0,-1,1,3),('down',0,1,2,0),('left',-1,0,4,6),('right',1,0,7,5)]
    start=(p['x'],p['y']);q=deque([(start,[])]);seen={start}
    while q:
        (x,y),path=q.popleft()
        if target(x,y):return path
        a=tiles[x,y]
        for name,dx,dy,leave,enter in dirs:
            pos=x+dx,y+dy;b=tiles.get(pos)
            if not b or pos in seen or pos in occupied:continue
            att=0 if f'{mid}:{pos[0]}:{pos[1]}' in opened and b['att'] in [3,4] else b['att']
            if att in [1,2,3,9,11,13,14,15,16] or b['att2'] in [1,4,11,13,14,15,16]:continue
            if att==19 and b['attData'][2]&1 or att==20 and b['attData'][3]&1:continue
            if a['att']==17 and a['attData'][0]&(1<<leave) or att==17 and b['attData'][0]&(1<<enter):continue
            seen.add(pos);q.append((pos,path+[name]))
    return None

def forest_walk_to(x,y):
    for attempt in range(35):
        data=forest_snapshot();p=data['state']
        if (p['x'],p['y'])==(x,y):return forest_view()
        path=forest_path(data,lambda a,b:(a,b)==(x,y));assert path,{'unreachable':(x,y),'from':p}
        forest_move(path[0])
    raise AssertionError('path did not converge')

def forest_pickup_at(x,y,object_id):
    forest_walk_to(x,y);data=forest_snapshot();assert any(i['x']==x and i['y']==y and i['objectId']==object_id for i in data['groundItems'])
    result=forest_click('#pickup');assert any(i['objectId']==object_id for i in result['inventory']['items']);return result

def forest_equip(object_id):
    s=forest_view();item=next(i for i in s['inventory']['items'] if i['objectId']==object_id)
    result=forest_click('[data-slot="'+str(item['slot'])+'"] [data-inventory-action="equip"]');assert any(i['objectId']==object_id and i['equipped'] for i in result['inventory']['items']);return result

def forest_approach(instance):
    for attempt in range(35):
        data=forest_snapshot();m=next((m for m in data['combat']['monsters'] if m['instanceId']==instance),None)
        if m is None:return False
        p=data['state']
        if math.hypot(p['x']-m['x'],p['y']-m['y'])<=2:return True
        path=forest_path(data,lambda x,y:math.hypot(x-m['x'],y-m['y'])<=2)
        assert path,{'unreachableMonster':m,'from':p}
        forest_move(path[0],running=True)
        assert forest_view()['state']['hp']>0,'QA character died while approaching'
    raise AssertionError('chase approach did not converge')

def forest_attack(instance):
    assert forest_approach(instance)
    ok=js('(()=>{const n=__debug.state().combat.monsters.findIndex(m=>m.instanceId==='+json.dumps(instance)+');const b=document.querySelectorAll(".combat-monster")[n]?.querySelector("button");if(!b||b.disabled)return false;b.click();return true;})()')
    assert ok,'attack control absent/disabled';time.sleep(.07);return forest_wait(False)

def forest_log(name,extra=None):
    data={'state':forest_view(),'events':js('forestEvents'),'errors':js('qaErrors') if js('typeof qaErrors')!='undefined' else [],'extra':extra}
    with open(FOREST_QA/name,'w') as f:json.dump(data,f,indent=2)
    assert data['errors']==[],data['errors']
    return data
