/**
 * 渲染层抽象。Phase 1 使用 DOM/CSS placeholder 实现；
 * 后续替换 PNG/WebP/Sprite Sheet 时只需实现同一接口。
 */
export type CharacterPose =
  | 'idle'
  | 'talk'
  | 'thinking'
  | 'confident'
  | 'shocked'
  | 'angry'
  | 'desk_slam';

export type CourtCamera = 'defense' | 'prosecution' | 'judge' | 'witness' | 'overview' | 'evidence';

export interface CourtRenderer {
  setCharacterPose(characterId: string, pose: CharacterPose): void;
  setCamera(camera: CourtCamera): void;
  triggerShake(): void;
  triggerFlash(): void;
  showEvidence(evidenceId: string): void;
  clearEvidence(): void;
}
