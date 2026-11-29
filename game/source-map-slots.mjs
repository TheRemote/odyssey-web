// Monster/ground-item areas of the world maps (docs/world-merge.md, game/world-map.mjs).
// The original kept 21 monster slots, 80 object slots, ten door slots and a reset
// timer per map (Server/modArrays.bas Map(1 To 3000)); the world keeps them per area.
// Area ids are the original map numbers (unique across the world); a blank map's one
// area has the blank map's number.
import {areas,areaAt,monsterSlot,objectSlot} from './world-map.mjs';
export class SourceMapSlots {
  constructor(maps){this.maps=maps;this.index=new Map();}
  // An area by id (the key of its monster/ground state).
  get(id){
    if(!Number.isInteger(id)||id<1)return undefined;
    let area=this.index.get(id);
    if(area&&this.maps.get(area.mapId)===area.world)return area;
    this.rebuild();area=this.index.get(id);if(area)return area;
    const blank=this.maps.stored&&!this.maps.stored(id)?this.maps.get(id):null;
    if(blank){[area]=areas(blank);this.index.set(id,area);return area;}
    return undefined;
  }
  rebuild(){this.index.clear();for(const map of this.maps.values())for(const area of areas(map))this.index.set(area.id,area);}
  // The area holding a world position / a session.
  at(mapId,x,y){const map=this.maps.get(mapId);return map?areaAt(map,x,y):null;}
  of(session){return this.at(session.state.mapId,session.state.x,session.state.y);}
  // A script's monster/object index on a world map -> {area, slot}.
  monster(mapId,index){const map=this.maps.get(mapId);return map?monsterSlot(map,index):null;}
  object(mapId,index){const map=this.maps.get(mapId);return map?objectSlot(map,index):null;}
  all(mapId){const map=this.maps.get(mapId);return map?areas(map):[];}
}
