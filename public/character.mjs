// Class choice consumes server snapshots; derived stats are server-owned.
export function playerSprite(character,appearance) {
  if(appearance===null||appearance===undefined)return 1; // Appearance not chosen yet.
  if(!Number.isInteger(character?.classId)||character.classId<1||character.classId>4||![0,1].includes(appearance.gender)||appearance.sprite!==character.classId*2+appearance.gender-1)throw new Error('Invalid server appearance snapshot.');
  return appearance.sprite;
}
export function renderCharacter(root, config, character, disabled, onSelect, {appearance=null,onAppearance}={}) {
  root.replaceChildren();
  if (character) {
    const heading = document.createElement('p');
    heading.className = 'character-line';
    heading.textContent = `${character.className} · Level ${character.level}`;
    const stats = document.createElement('p');
    stats.className = 'small-note';
    stats.textContent = `Experience ${character.experience} · Attack ${character.stats.physicalAttack} · Defense ${character.stats.totalDefense} · Magic defense ${character.stats.magicDefense}`;
    const note = document.createElement('p');
    note.className = 'small-note';
    note.textContent = 'Weapons, armor and helmets derive source stats; shields block on a 30% roll. Reviewed Fenrir56 adds attack and wears on offense; other rings and unsupported modifiers block combat. Destruction recalculates before damage. Native two-second regeneration restores vitals. Protected death levels1–15 preserves XP/items and resurrects after six seconds; other branches reject.';
    root.append(heading, stats, note);
    const appearanceNote=document.createElement('p');appearanceNote.className='small-note';
    if(appearance){
      appearanceNote.textContent=`${appearance.gender===0?'Male':'Female'} appearance · original class sprite ${playerSprite(character,appearance)}`;
      root.append(appearanceNote);
    }else if(onAppearance){
      appearanceNote.textContent='Choose your original class appearance once. This changes artwork only; existing class, stats and possessions are preserved.';
      root.append(appearanceNote);
      const choices=document.createElement('div');choices.className='class-grid';
      for(const [gender,label] of [[0,'Male appearance'],[1,'Female appearance']]){
        const button=document.createElement('button');button.type='button';button.textContent=label;button.disabled=disabled;
        button.addEventListener('click',()=>onAppearance(gender));choices.append(button);
      }
      root.append(choices);
    }
    return;
  }
  const note = document.createElement('p');
  note.className = 'small-note';
  note.textContent = 'Choose one of the original four classes. The choice is one-time; stats are derived server-side, never from your browser.';
  root.append(note);
  const grid = document.createElement('div');
  grid.className = 'class-grid';
  for (const c of config.classes) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'class-card';
    button.textContent = c.name;
    button.disabled = disabled;
    button.addEventListener('click', () => onSelect(c.id));
    grid.append(button);
  }
  root.append(grid);
}
