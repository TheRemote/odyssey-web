// DirectXClient/modProcess.bas:1979-1984 drops payloads with <=1 text byte.
// modOdyssey.bas:1858-1871 / 3001-3015: QBColor, tile anchoring, rise38 draws.
// Existing web renderer's26ms cadence supplies timing; not original font parity.
const colors=['#000000','#000080','#008000','#008080','#800000','#800080','#808000','#c0c0c0','#808080','#0000ff','#00ff00','#00ffff','#ff0000','#ff00ff','#ffff00','#ffffff'];
export class FloatTexts {
  constructor(){this.mapId=null;this.items=[];}
  accept(effects,mapId,now) {
    if(this.mapId!==mapId){this.items=[];this.mapId=mapId;}
    this.items=this.items.filter(e=>now-e.at<38*26);
    for(const e of effects??[]) {
      if(this.items.length>=20)break;
      // Damage numbers (packets 44/111) may be one digit; script float text needs two characters.
      const number=e?.kind==='number'&&typeof e.text==='string'&&/^\d{1,3}$/.test(e.text);
      if(e?.mapId!==mapId||![e.x,e.y].every(v=>Number.isInteger(v)&&v>=0&&v<=65535)||!Number.isInteger(e.color)||!colors[e.color]||typeof e.text!=='string'||(!number&&e.text.length<=1)||e.text.length>4096||/[^\x00-\x7f]/.test(e.text))continue;
      this.items.push({...e,at:now});
    }
  }
  sample(now,{numbers=true}={}) {
    return this.items.filter(e=>now>=e.at&&now-e.at<38*26&&(numbers||e.kind!=='number')).map(e=>({text:e.text,color:colors[e.color],x:e.x*32+16,y:e.y*32-32-Math.floor((now-e.at)/26)}));
  }
  // numbers: false hides damage and experience numbers (Options), keeping script texts and "Miss!".
  draw(ctx,now,{numbers=true}={}) {
    ctx.save();ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.textBaseline='top';
    for(const e of this.sample(now,{numbers})) {
      ctx.fillStyle='#000000';ctx.fillText(e.text,e.x+1,e.y+1,96);
      ctx.fillStyle=e.color;ctx.fillText(e.text,e.x,e.y,96);
    }
    ctx.restore();
  }
}
