// Original map music (DirectXClient/modMusic.bas PlayMidi): mus<N>.mid rendered to
// MP3 with Windows' gm.dls (the original's own synth bank) by tools/render_music.py.
// PlayMidi stops the current song before starting another and ignores a request
// for the song already playing; music 0 stops it. One audio element is reused for
// the whole session, so a previous track can never keep playing in the background.
export class MapMusic {
  constructor(){
    this.number=0;
    this.audio=typeof Audio==='function'?new Audio():null;
    if(this.audio){this.audio.loop=true;this.audio.volume=0.6;this.audio.preload='auto';}
  }
  // 0–1, from the Options music slider.
  setVolume(volume){if(this.audio)this.audio.volume=Math.max(0,Math.min(1,volume));}
  play(number){
    const a=this.audio;if(!a)return;
    if(!number){this.stop();return;}
    if(number!==this.number){
      a.pause();
      a.src=`/music/mus${number}.mp3?bank=gmdls-ms`;
      this.number=number;
    }
    // Browsers start audio only after a user gesture; callers retry on input.
    if(a.paused)a.play().catch(()=>{});
  }
  stop(){
    const a=this.audio;this.number=0;if(!a)return;
    a.pause();a.removeAttribute('src');a.load();
  }
}
