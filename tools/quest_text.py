"""Take out of quest descriptions what the Quests panel already shows on its own: whether it is
a PK area (any sentence saying so) and its experience reward ("Rewards experience below
level N."). Other sentences stay word for word.
Usage (server stopped): python3 tools/quest_text.py CONTENT_IN CONTENT_OUT"""
import json,re,sys
src,out=sys.argv[1],sys.argv[2]
c=json.load(open(src))
redundant=[re.compile(p,re.I) for p in [r'[^.]*\bPK area\b[^.]*\.',r'Rewards experience below level \d+\.']]
for key,q in sorted(c['quests'].items(),key=lambda kv:int(kv[0])):
    d=q.get('description') or ''
    new=d
    for r in redundant:new=r.sub('',new)
    new=re.sub(r'\s{2,}',' ',new).strip()
    if new!=d:q['description']=new;print(f'{key} {q["name"]}: {new}')
json.dump(c,open(out,'w'))
