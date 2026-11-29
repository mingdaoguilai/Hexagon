export const NAMES = { king: '国王', ghost: '幽灵', crescent: '新月', professor: '教授', dragon: '水龙', taihua: '太华', blade: '利刃', bell: '丧钟', mirror: '银镜', terrain: '地形' };
export const SYMBOLS = { king: '王', ghost: '幽', crescent: '月', professor: '教', dragon: '龙', taihua: '华', blade: '刃', bell: '钟', mirror: '镜', terrain: '◆' };
export const ABILITIES = { king: ['move'], ghost: ['skill'], crescent: ['skill'], professor: ['move', 'skill'], dragon: ['move', 'skill'], blade: ['move', 'skill'], bell: ['move'], mirror: ['move', 'skill'] };
export const DEFAULT_CONFIG = {
  radius: 5, center: { q: 2, r: 0 }, initialHand: 10, secondPlayerBonus: 1,
  handLimit: 12, drawPerTurn: 1, drawOnFirstTurn: false,
  professorCanMountKing: true, bladeCanPatch: false,
  // v0.5 第 9.13 节：只在该棋子所属玩家回合开始时推进冷却。
  cooldownTick: 'owner', ghostLockPermanent: true,
  deck: { ghost: 6, crescent: 4, professor: 2, dragon: 3, taihua: 2, blade: 3, bell: 2, mirror: 2 },
};
export const DESCRIPTIONS = {
  king: '单步移动。棋盘内邻格全部被占据时落败。',
  ghost: '每一步都要绕着一枚与起点、落点共边的棋子或地形滚动。迈入前有四个邻格被占的空格不能经过。自身被四邻围住时锁死。',
  crescent: '连续滚动 1–3 步，每一步都必须保持地图连通。',
  professor: '单步移动，或压到相邻地形、非教授棋子上，冻结底层棋子。',
  dragon: '可单步移动。发动技能时留在原地，将一个方向上连续的棋子串整体推一格。',
  taihua: '主动部署为地形；操作断图时可消耗手牌自动补位。',
  blade: '单步移动，或斩杀相邻非国王棋子；技能后下个己方回合归鞘。',
  bell: '每个己方回合给一次额外单步移动，部署当回合生效。第三个己方回合结束后退场，断图则化为地形。',
  mirror: '单步移动，或将相邻棋子搬到正对面。教授可压到对面的棋子上，断图时可用太华补位。',
};
