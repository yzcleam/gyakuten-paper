import type { Character, DialogueLine } from '@paper-court/case-schema';
import type { GameSnapshot } from '@paper-court/game-engine';

function hasEffect(line: DialogueLine | null, effect: string): boolean {
  if (!line?.effect) return false;
  if (Array.isArray(line.effect)) return line.effect.includes(effect);
  return line.effect === effect;
}

function mapPoseToAssetKey(pose: string | undefined): string {
  switch (pose) {
    case 'thinking':
      return 'thinking';
    case 'shocked':
      return 'shocked';
    case 'desk_slam':
    case 'angry':
    case 'attack':
      return 'attack';
    case 'confident':
    case 'objection':
      return 'objection';
    case 'flustered':
      return 'flustered';
    case 'idle':
    case 'talk':
    default:
      return 'normal';
  }
}

/**
 * 统一朝向：律师/辩护席保持朝右，检察官/原告席的平和姿态统一翻转为朝左，
 * 使双方在各自席位上都朝向法庭中心，避免同一角色不同 pose 朝向跳变。
 */
function shouldFlipCharacter(characterId: string, pose: string): boolean {
  if (characterId !== 'prosecutor') return false;
  const poseKey = mapPoseToAssetKey(pose);
  return poseKey === 'normal' || poseKey === 'thinking' || poseKey === 'flustered';
}

function speakerSceneKey(speakerId: string, characters: Character[]): string {
  const character = characters.find((c) => c.id === speakerId);
  if (!character) return 'overview';
  if (character.side === 'center') return 'judge';
  if (character.side === 'left') return 'defense';
  if (character.role === 'researcher' || character.role === 'witness') return 'witness';
  return 'prosecution';
}

function resolveSpeakerId(snapshot: GameSnapshot): string | null {
  const line = snapshot.currentLine;
  if (line) return line.speaker;
  if (snapshot.currentStatement) return snapshot.currentStatement.speaker;
  return null;
}

function resolvePose(snapshot: GameSnapshot, characterId: string): string {
  const line = snapshot.currentLine;
  if (line?.speaker === characterId) {
    if (line.pose) return line.pose;
    if (hasEffect(line, 'shake')) return 'desk_slam';
    return 'talk';
  }
  if (snapshot.currentStatement?.speaker === characterId) {
    return 'talk';
  }
  return 'idle';
}

function portraitFor(
  snapshot: GameSnapshot,
  character: Character,
  pose: string,
): string {
  const portraits = snapshot.caseData.assets?.portraits ?? {};
  const poseKey = mapPoseToAssetKey(pose);
  return (
    portraits[`${character.id}.${poseKey}`] ??
    portraits[character.id] ??
    character.portrait ??
    ''
  );
}

function backgroundFor(snapshot: GameSnapshot): string {
  const backgrounds = snapshot.caseData.assets?.backgrounds ?? {};
  const speakerId = resolveSpeakerId(snapshot);
  if (speakerId) {
    const key = speakerSceneKey(speakerId, snapshot.caseData.characters);
    return backgrounds[key] ?? backgrounds.overview ?? '';
  }
  if (snapshot.state.phase === 'evidence_menu') {
    return backgrounds.overview ?? '';
  }
  return backgrounds.overview ?? '';
}

export function CourtStage({ snapshot }: { snapshot: GameSnapshot }): React.ReactElement {
  const line = snapshot.currentLine;
  const shake = hasEffect(line, 'shake') || snapshot.state.phase === 'correct_present';
  const flash = hasEffect(line, 'flash');
  const background = backgroundFor(snapshot);
  const speakerId = resolveSpeakerId(snapshot);
  const visibleCharacters = speakerId
    ? snapshot.caseData.characters.filter((c) => c.id === speakerId)
    : [];

  return (
    <div className={`court-stage ${shake ? 'court-stage-shake' : ''}`}>
      <div className="court-background" style={background ? { backgroundImage: `url(${background})` } : undefined} />
      {flash && <div className="flash-layer" />}
      <div className="court-characters">
        {visibleCharacters.map((character) => {
          const pose = resolvePose(snapshot, character.id);
          const portrait = portraitFor(snapshot, character, pose);
          return (
            <div
              key={character.id}
              className={`character character-single character-role-${character.role} character-${pose} character-speaking ${shouldFlipCharacter(character.id, pose) ? 'character-flipped' : ''}`}
            >
              {portrait ? (
                <img className="character-portrait" src={portrait} alt={character.name} draggable={false} />
              ) : (
                <div className="character-placeholder" style={{ background: character.color }}>
                  {character.name.slice(0, 1)}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
