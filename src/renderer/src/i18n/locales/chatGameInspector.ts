export const inspectorMessages = {
  'zh-CN': {
    unavailable: '此游戏未接入场景编辑，可通过对话修改源码。',
    object: '场景对象',
    edit: '编辑场景',
    play: '返回试玩',
    debug: '碰撞与路径',
    size: '半径',
    range: '作用范围',
    color: '颜色',
    texture: '替换贴图',
    clear: '移除贴图',
    save: '保存场景',
    draft: '未保存',
    ask: '交给 AI',
    hint: '选中或拖动画面中的对象。保存后重新构建以更新可玩版本。',
    failed: '请选择小于 4 MiB 的 PNG、JPEG 或 WebP 图片。',
    tooLarge: '场景内的贴图合计过大，请移除部分贴图。',
    prompt: '请只调整当前场景的对象 {id}，保留其他对象。以下为预览参数 {data}。具体要求是 '
  },
  'en-US': {
    unavailable: 'This game has no scene editor integration. Use chat to edit its source.',
    object: 'Scene object',
    edit: 'Edit scene',
    play: 'Resume play',
    debug: 'Collision & paths',
    size: 'Radius',
    range: 'Range',
    color: 'Color',
    texture: 'Replace texture',
    clear: 'Remove texture',
    save: 'Save scene',
    draft: 'Unsaved',
    ask: 'Ask AI',
    hint: 'Select or drag objects in the scene. Rebuild after saving to update the playable version.',
    failed: 'Choose a PNG, JPEG or WebP file up to 4 MiB.',
    tooLarge: 'Scene textures exceed the limit. Remove a texture before adding another.',
    prompt:
      'Adjust only object {id} in this scene, keeping the other objects intact. Preview properties {data}. Please '
  }
}
