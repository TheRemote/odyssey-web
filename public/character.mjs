// Class choice consumes server snapshots; derived stats are server-owned.
export function playerSprite(character, appearance) {
  if (appearance === null || appearance === undefined) return 1; // Appearance not chosen yet.
  if (
    !Number.isInteger(character?.classId) ||
    character.classId < 1 ||
    character.classId > 4 ||
    ![0, 1].includes(appearance.gender) ||
    appearance.sprite !== character.classId * 2 + appearance.gender - 1
  )
    throw new Error('Invalid server appearance snapshot.');
  return appearance.sprite;
}
