export const accountText = {
  title: ['账号养成与支援火力', 'Account progression and support fire'],
  empty: ['未录入账号', 'No profile'],
  example: ['合成示例', 'Synthetic example'],
  manual: ['手动录入', 'Manual profile'],
  scope: [
    '仅作用于 INTL 战役及其构筑对比。没有服务器存档，默认无额外加成。示例与手动值均未经服务器核验。',
    'Applies to INTL campaign trials and build comparisons. No server save is available. The default grants nothing. Examples and manual inputs are unverified.'
  ],
  load: ['载入示例供预览', 'Preview example'],
  apply: ['应用到战役', 'Apply to campaign'],
  clear: ['清空账号', 'Clear profile'],
  reset: ['撤销编辑', 'Revert edits'],
  edit: ['编辑账号 JSON', 'Edit profile JSON'],
  guide: [
    '无人机与哨卫填写 id、level、star。无人机被动填技能行号，哨卫被动填 id 和 level。智能持有即有等级属性，deployed 为 true 才上阵，最多 3 个。rank 为军衔等级，talents 为天赋列表。',
    'Drones and guard use id, level and star. Drone passives use skill row IDs. Guard passives use id and level. Owned intelligence grants stats. Set deployed to true to equip up to three. Use rank for rank level and talents for talent levels.'
  ],
  bonds: [
    'droneBonds 为已解锁的组合等级。guardBonds 需 guardHistory、上阵哨卫或当前构筑收藏集齐。intelligenceBonds 需成员等级达标。只计明确填写的羁绊，未满足门槛的条目保留待核。',
    'droneBonds records unlocked combinations. guardBonds requires complete historical, equipped or build ownership. intelligenceBonds requires all members at the listed level. Only explicit bonds apply. Unmet requirements are listed below.'
  ],
  preview: ['未应用的预览', 'Draft preview'],
  applied: ['战役当前使用', 'Applied to campaign'],
  stats: ['初始数值增量', 'Initial stat deltas'],
  fire: ['支援发射器', 'Support emitters'],
  active: ['满足门槛的羁绊', 'Eligible bonds'],
  effects: ['战斗触发效果', 'Triggered effects'],
  disabled: ['客户端在 PVE 中禁用的技能回血', 'Skill healing disabled by the PvE client'],
  ignored: [
    '本地战斗程序集没有派发以下命令，其他子效果仍独立计算',
    'These commands have no handler in the local client. Other child effects apply independently.'
  ],
  branch: ['按目标兵种匹配的攻防加成', 'Bonuses matched to enemy branches'],
  enemy: ['单个敌方部位', 'One enemy entity'],
  transfer: [
    '三发射口暴击与暴伤转给燃烧无人机',
    'Crit and crit damage from three emitters transferred to burn drones'
  ],
  burn: ['燃烧无人机主动技间伤增益', 'Indirect burn bonus for active drone skills'],
  third: ['同系三机每第三次主动射击', 'Every third active shot by a matching trio'],
  pending: ['未计入的属性、条件和技能', 'Excluded stats, conditions and skills'],
  contextual: ['已记录但没有对应主线结算的属性', 'Stats without a matching campaign event'],
  requiresDrone: [
    '仅对敌方相应系别无人机弹生效',
    'Requires incoming fire from the matching enemy drone type'
  ],
  requiresGuard: ['仅对敌方哨卫弹生效', 'Requires an enemy guard projectile'],
  requiresHeal: [
    '本地 PVE 关闭技能治疗，未用于道具回血',
    'Skill healing is disabled in PvE. This does not affect pickups.'
  ],
  requiresPvp: ['仅用于玩家对战', 'Only applies in PvP'],
  gatedTimed: ['按上方战斗条件触发', 'Triggered as shown above'],
  note: [
    '局内位置和命中仍为模拟。军衔、天赋、技能、解锁和战力须按实际账号校验。未识别行为不折算为常驻加成。',
    'Position and collision are simulated. Verify rank, talents, skills, unlocks and combat power against a real profile. Unknown effects receive no permanent bonus.'
  ],
  catalog: ['本地表范围与羁绊成员', 'Local tables and bond members'],
  drone: ['独立无人机', 'Independent drones'],
  guard: ['哨卫', 'Guard'],
  intel: ['智能', 'Intelligence'],
  level: ['等级', 'Level'],
  start: ['开战', 'Start'],
  interval: ['周期', 'Periodic'],
  sync: ['将账号持有项添加至当前构筑收藏', 'Add owned members to current build'],
  syncNote: [
    '此操作仅添加持有项。清空账号会移除战役增益，保留构筑收藏。',
    'This only adds members. Clearing the profile leaves collections in the build.'
  ],
  error: ['录入无效，已保留原账号', 'Invalid input. Current profile retained'],
  count: ['表', 'tables']
} as const
