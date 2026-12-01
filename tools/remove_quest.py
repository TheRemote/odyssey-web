"""Take a quest off the quest list (its record in a server's content overlay) and its
CompleteQuest calls out of the scripts (the quests tool's additions); maps and the rest of each
script stay as they are (a Quest tile shows no waypoint without its quest). A script left with
nothing but its empty Main was the quests tool's own and is removed. Optionally the
quest is folded into another, whose description gets a sentence (--into ID --note TEXT), and
saved progress drops it (--sessions IN OUT: completed lists and waypoints).
Usage (server stopped): python3 tools/remove_quest.py CONTENT_IN CONTENT_OUT QUEST_ID
                        [--into ID --note TEXT] [--sessions SESSIONS_IN SESSIONS_OUT]"""
import json,re,sys
args=sys.argv[1:]
def opt(name,n=1):
    if name not in args:return None
    i=args.index(name);v=args[i+1:i+1+n];del args[i:i+1+n];return v if n>1 else v[0]
into,note,sessions=opt('--into'),opt('--note'),opt('--sessions',2)
src,out,qid=args[0],args[1],int(args[2])
c=json.load(open(src))
assert str(qid) in c['quests'],f'quest {qid} is not in the content'
name=c['quests'][str(qid)]['name'];del c['quests'][str(qid)]
print(f'quest {qid} ({name}) taken off the quest list; maps unchanged')
call=re.compile(r'^[ \t]*CompleteQuest[ \t]*\([ \t]*\w+[ \t]*,[ \t]*'+str(qid)+r'[ \t]*\)[ \t]*\r?\n',re.I|re.M)
for key,e in list(c['scripts'].items()):
    s=e.get('source') if isinstance(e,dict) else None
    if not s or not call.search(s):continue
    rest=call.sub('',s)
    body=[l for l in re.split(r'\r?\n',rest) if l.strip() and not re.match(r'^\s*(Sub|Function)\s+Main\b|^\s*End\s+(Sub|Function)\b',l,re.I)]
    if body:c['scripts'][key]={**e,'source':rest};print(f'  {key}: CompleteQuest({qid}) taken out')
    else:del c['scripts'][key];print(f'  {key}: CompleteQuest({qid}) was all it did; removed')
if into:
    q=c['quests'][str(into)];d=q['description'].rstrip()
    q['description']=(d[:-len('A PK area.')].rstrip()+' '+note+' A PK area.') if note and d.endswith('A PK area.') else (d+(' '+note if note else ''))
    print(f'quest {into} ({q["name"]}): {q["description"]}')
json.dump(c,open(out,'w'))
if sessions:
    s=json.load(open(sessions[0]));changed=0
    for _,x in (s['sessions'] if isinstance(s['sessions'],list) else s['sessions'].items()):
        p=x.get('quests')
        if not p:continue
        if qid in p.get('completed',[]):p['completed']=[n for n in p['completed'] if n!=qid];changed+=1
        if p.get('waypoint')==qid:p['waypoint']=0;changed+=1
    json.dump(s,open(sessions[1],'w'));print(f'progress: {changed} change(s)')
