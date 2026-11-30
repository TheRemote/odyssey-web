"""Add the original game's dungeon quests to a server's content overlay: quest records, a
Quest tile (waypoint) just outside each entrance on map 1, CompleteQuest in each reward
script, and zone-entry scripts for rooms whose reward is objects on the floor.
Usage (server stopped): python3 tools/original_quests.py CONTENT_IN.json CONTENT_OUT.json [scripts.json]
It refuses to run twice: the quest numbers would already be taken."""
import json,os,re,sys
src,out=sys.argv[1],sys.argv[2]
c=json.load(open(src))
base={r['name'].upper():r['source'] for r in json.load(open(sys.argv[3] if len(sys.argv)>3 else os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data','game','scripts.json')))['rows']}
def source(name):
    e=c['scripts'].get(name)
    if e and not e.get('deleted'):return e['source']
    return base[name]

Q=[ # id, name, min level, pk, description, Q tile on map 1 (x, y, slot), reward scripts, reward zones
 (2,"Norax Quest",10,True,"Pass through the Gates of Kair-Norax just east of Crendale and claim the Power of Kair-Norax. Beware: the final chamber is a PK area. Rewards experience below level 30.",(140,93,'att2'),['MAP934_5_2','MAP934_6_2'],[]),
 (3,"Garden Quest",12,False,"Find your way through the overgrown garden south of Crendale to the Small Clearing at its heart. Rewards experience below level 30.",(111,122,'att'),['MAP814_6_8'],[]),
 (4,"Crendale Keep",15,False,"Fight through the cellars and halls beneath Crendale Keep to the Victory chamber and the Secret Treasure Room beyond it.",(125,104,'att'),[],[217]),
 (5,"Haunted House Quest",22,False,"Explore the Haunted House west of Crendale, past its coffins and crypts, to the treasure at the end. Rewards experience below level 40.",(90,89,'att2'),['MAP427_10_3'],[]),
 (6,"Tower Quest",28,True,"Climb V'Drazzig's tower in the south-east and raid his treasure hoard. The hoard is a PK area. Rewards experience below level 50.",(196,162,'att2'),['MAP673_6_2','MAP748_6_2','MAP1725_6_2','MAP602_6_2','MAP1723_6_2'],[]),
 (7,"Pyramid Quest",30,False,"Brave the traps of the Pyramid in the north-west and solve its puzzle. Rewards experience below level 60.",(53,41,'att'),['MAP295_6_8'],[]),
 (8,"Abyss Quest",38,True,"Descend Into the Abyss in the far north-west and survive its fiends and deaths. A PK area. Rewards experience below level 70.",(54,5,'att'),['MAP924_13_9','MAP924_13_2','MAP924_22_2','MAP924_22_9'],[]),
 (9,"Catacombs",42,True,"Below the Haunted House lie its flooded catacombs and the Haunted Landlord's tomb. Defeat the Landlord to reach his treasure. A PK area.",(91,89,'att2'),['MAP1973_8_8'],[]),
 (10,"Crypt Quest",48,True,"Pass the guardians of the northern crypt to reach Trizarhn's Sanctuary. A PK area.",(125,19,'att2'),['MAP882_5_9'],[]),
 (11,"Tombs Quest",52,True,"Enter the Tomb of Tormengus north-west of Crendale and complete the Orb Run through its trials. A PK area.",(74,19,'att2'),['MAP984_10_5','MAP984_10_6','MAP980_10_5','MAP980_10_6'],[]),
 (12,"Ice Castle",52,True,"Find the hidden ice tunnels inside the Ice Castle west of Crendale and the treasure of the Ice Cavern. A PK area.",(67,103,'att'),[],[1803]),
 (13,"Glacial Dungeon",70,True,"Delve through the Glacial Dungeon in the south-west to its Ancient Hoard. The gate opens only for level 70 and above, and takes a Glacial Key (the Enchantress trades one for 120 Arcane Coins). A PK area.",(76,150,'att2'),[],[1352]),
 (14,"Hero's Quest",62,True,"The Impossible Task: survive the far west's gauntlet and earn your class's treasure room. A PK area.",(27,95,'att'),[],[1827,2132,2133,2134,2135]),
 (15,"Crags Quest",65,True,"Climb the Crags west of Crendale to the Sky Gate, defeat Bremen and open the Secret Vault. A PK area.",(70,113,'att'),['MAP553_6_2'],[]),
]
m1=c['maps']['1'];chunks={(ch['x'],ch['y']):ch for ch in m1['chunks']}
def tile(x,y):return chunks[(x//12,y//12)]['tiles'][(y%12)*12+x%12]
for qid,name,level,pk,desc,(x,y,slot),scripts,zones in Q:
    assert str(qid) not in c['quests'],qid
    c['quests'][str(qid)]={'id':qid,'name':name,'description':desc,'minLevel':level,'pk':pk}
    t=tile(x,y)
    if slot=='att':assert t[6]==0 and t[11]==0 and t[7:11]==[0,0,0,0],(name,t);t[6]=23
    else:assert t[6]==10 and t[11]==0,(name,t);t[11]=23  # No monster uses no AttData
    t[7],t[8]=qid%256,qid//256
    assert f'MAP1_{x}_{y}' not in base and f'MAP1_{x}_{y}' not in c['scripts'],(name,'tile has a script')
    for s in scripts:
        text=source(s);assert 'CompleteQuest' not in text,s
        m=re.search(r'^[ \t]*(?:Sub|Function)[ \t]+Main[ \t]*\([ \t]*(\w+)[^\r\n]*\r?\n',text,re.I|re.M);assert m,s
        text=text[:m.end()]+f'CompleteQuest({m.group(1)}, {qid})\r\n'+text[m.end():]
        c['scripts'][s]={'name':s,'source':text.replace('\r\n','\n').replace('\n','\r\n')}
    for z in zones:
        n=f'JOINZONE{z}';assert n not in base and n not in c['scripts'],n
        c['scripts'][n]={'name':n,'source':f"Sub Main(Player As Long)\r\nCompleteQuest(Player, {qid})\r\nEnd Sub\r\n"}
    print(f'{qid:2} {name:20} level {level:2} pk {pk!s:5} Q at ({x},{y}) {slot:4} | scripts {len(scripts)} zones {zones}')
json.dump(c,open(out,'w'))
