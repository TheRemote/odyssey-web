// Original character appearance: Server/modProcess.bas:787-792;
// DirectXClient/frmNewCharacter.frm:418,498-503; modOdyssey.bas:1467-1478.
// gender/sprite are absent until the player chooses an appearance in the character creator.
const has = (s, key) => Object.hasOwn(s, key);
const classId = s => s?.character?.classId;
const validClass = s => Number.isInteger(classId(s)) && classId(s) >= 1 && classId(s) <= 4;
const validGender = g => g === 0 || g === 1;
const sprite = (s, gender) => classId(s) * 2 + gender - 1;
export class Appearance {
  validate(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
    if (!has(s, 'gender') && !has(s, 'sprite')) return true;
    // Only source base class/gender appearance is live. Guild/admin transforms
    // need their own lifecycle and storage contracts, not arbitrary sprite IDs.
    return validClass(s) && validGender(s.gender) && s.sprite === sprite(s, s.gender);
  }
  describe(s) {
    if (!this.validate(s) && !this.repair(s)) throw new Error('Invalid appearance state.');
    return has(s, 'gender') ? {gender: s.gender, sprite: s.sprite} : null;
  }
  // A stored sprite that is not the class look (an old save, or a class change
  // that forgot it) is put back to the class look; costumes live in spriteOverride.
  repair(s) {
    if (!s || typeof s !== 'object' || !validClass(s) || !validGender(s.gender)) return false;
    if (s.sprite !== sprite(s, s.gender)) s.sprite = sprite(s, s.gender);
    return true;
  }
  choose(s, gender) {
    const reject = () => ({
      ok: false,
      message: 'Choose an original appearance once, on a living selected character.',
    });
    if (
      !validGender(gender) ||
      !validClass(s) ||
      !s.state ||
      !Number.isInteger(s.state.hp) ||
      s.state.hp < 1 ||
      has(s, 'gender') ||
      has(s, 'sprite')
    )
      return reject();
    s.gender = gender;
    s.sprite = sprite(s, gender);
    return {ok: true, message: 'Original class appearance selected.'};
  }
}
