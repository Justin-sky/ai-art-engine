import type { GameScene, GameSceneObject } from '../../shared/gameRuntime'

/** Deliberately ordinary project data: a saved edit is bundled into the next build. */
export function sampleScene(is3d: boolean): GameScene {
  if (!is3d) {
    return {
      objects: [
        { id: 'player', label: 'Player', x: 88, y: 180, size: 12, range: 16, color: '#66cfff' },
        { id: 'target', label: 'Beacon', x: 250, y: 180, size: 14, range: 0, color: '#ffbf53' }
      ]
    }
  }
  const player: GameSceneObject = {
    id: 'player',
    label: 'Player',
    x: 0,
    y: 0.6,
    z: 0,
    size: 0.3,
    range: 0.64,
    color: '#64bfff'
  }
  const pickups = Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5
    return {
      id: 'crystal-' + (i + 1),
      label: 'Crystal ' + (i + 1),
      x: i ? Number((7 * Math.cos(angle)).toFixed(2)) : 4,
      y: 0.6,
      z: Number((7 * Math.sin(angle)).toFixed(2)),
      size: 0.42,
      range: 0,
      color: '#ffbd49'
    }
  })
  return { objects: [player, ...pickups] }
}

// This module is included in each new game, not loaded into the host. The exported
// HTML also works independently: no selection, playback or edit requests are required.
export const STUDIO_RUNTIME = `import scene from '../scene.json'

export const objects = scene.objects
export const controls = {
  editing: false, active: true, debug: false, selected: '', replay: false
}
export function installStudio(canvas, game) {
  let notify
  let drag
  let pending
  let session, pointer, restart
  const pressed=new Set()
  const clear=()=>{pressed.clear();pointer=undefined;restart=false}
  window.addEventListener('blur',clear)
  window.addEventListener('keydown',event=>{
    if(!session?.record||!controls.active||event.repeat||event.ctrlKey||event.altKey||event.metaKey)return
    if(event.code==='KeyR') restart=true
    else if(pressed.size<8&&/^(Key[WASD]|Arrow(Left|Right|Down|Up)|Enter|Space)$/.test(event.code))
      pressed.add(event.code)
  })
  window.addEventListener('keyup',event=>pressed.delete(event.code))
  function samplePointer(e) {
    if(!controls.active||controls.editing||e.isPrimary===false||(controls.replay&&!session?.record))return
    const box=canvas.getBoundingClientRect()
    const scale=Math.min(box.width/canvas.width,box.height/canvas.height)
    if(!scale)return
    const contain=canvas.style.objectFit==='contain'
    const axis=(offset,extent)=>Math.min(1,Math.max(0,Number((0.5+offset/extent).toFixed(4))))
    pointer={
      x:axis(e.clientX-box.left-box.width/2,contain?canvas.width*scale:box.width),
      y:axis(e.clientY-box.top-box.height/2,contain?canvas.height*scale:box.height),
      down:e.type!=='pointercancel'&&!!(e.buttons&1),
      kind:e.pointerType==='touch'?'touch':e.pointerType==='pen'?'pen':'mouse'
    }
    if(e.type==='pointerdown')canvas.setPointerCapture(e.pointerId)
  }
  for(const type of ['pointermove','pointerdown','pointerup','pointercancel'])
    canvas.addEventListener(type,samplePointer)
  function readFrame() {
    const keys=[...pressed].sort()
    const code=restart?'Restart':keys.shift()||'Wait'
    restart=false
    return {code,...(keys.length?{held:keys}:{}),...(pointer?{pointer}:{})}
  }
  function advance(step,frames=step.frames,first=true) {
    if(first&&step.code==='Restart') game.reset(replaySeed)
    const codes=[step.code,...(step.held||[])]
    const keys=new Set(codes.map(c=>c.startsWith('Key')?c.slice(3).toLowerCase():c==='Space'?' ':c))
    for(let i=0;i<frames;i++)game.advance(keys,step.pointer)
  }
  function finish(complete=false) {
    if(!session)return
    const {record,frames,steps,seed,done,saved}=session
    session=undefined
    clear()
    try{
      done({frames,steps,seed,truncated:record&&frames>=1800},complete)
    } finally {
      api.restore(saved)
    }
  }
  function nextFrame(){
    const s=session
    if(s.record){
      const step=readFrame()
      const encoded=JSON.stringify(step)
      const prev=s.steps[s.steps.length-1]
      if(prev&&s.last===encoded&&prev.frames<600&&step.code!=='Restart')prev.frames++
      else s.steps.push({...step,frames:1})
      s.last=encoded
      advance(step,1)
    }else{
      const step=s.steps[s.index]
      advance(step,1,s.offset===0)
      if(++s.offset>=step.frames){s.offset=0;s.index++}
    }
    s.frames++
    game.draw()
    if(s.frames%6===0)s.progress(s.frames)
    if(s.frames>=1800||(!s.record&&s.index>=s.steps.length))finish(true)
  }
  let replaySeed
  const api=window.__AIART_STUDIO__ = {
    version: 1,
    inputVersion: 2,
    perform({seed,steps},progress,done){
      if(session||controls.replay||!controls.active||controls.editing)return false
      clear()
      game.focus(false)
      session={record:!steps,steps:steps||[],frames:0,seed,progress,done,saved:game.save(),index:0,offset:0}
      try {api.reset(seed)} catch(e){finish();throw e}
      return true
    },
    finish:()=>finish(),
    restartInput:()=>{if(session?.record){clear();restart=true}},
    inputs:()=>session?.record&&session.frames?{steps:session.steps,frames:session.frames,seed:session.seed,truncated:false}:undefined,
    inspect: (point,selected)=>game.inspect?.(point,selected),
    connect: (events) => { notify = events },
    scene: () => scene,
    configure({editing, selected, debug, active}) {
      controls.active = active
      controls.editing = editing
      controls.selected = selected
      controls.debug = debug
      if (!active || !editing) drag = pending = undefined
      if (!active || editing) clear()
      game.focus(active)
    },
    apply(object) {
      const item = objects.find(entry => entry.id === object.id)
      if (!item) return
      const old = {...item}
      delete item.texture
      Object.assign(item, object)
      game.apply(item, old)
      game.draw()
    },
    save: () => game.save(),
    reset(seed) {
      replaySeed = seed
      controls.replay = true
      game.reset(seed)
      game.draw()
    },
    step(code,frames,options) {
      advance({...options,code,frames})
      game.draw()
    },
    run(steps) {
      for(const step of steps)advance(step)
      game.draw()
    },
    restore(snapshot) {
      controls.replay = false
      game.restore(snapshot)
      game.draw()
    },
    draw: () => game.draw()
  }

  canvas.style.touchAction = 'none'
  const move = (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return
    const point = game.point(event, drag.item)
    if (!point) return
    const position = {}
    for (const axis of Object.keys(point)) {
      position[axis] = Number((point[axis] + drag.offset[axis]).toFixed(2))
    }
    if (drag.item.z === undefined) {
      position.x = Math.max(0, Math.min(canvas.width, position.x))
      position.y = Math.max(0, Math.min(canvas.height, position.y))
    }
    pending = { id: drag.item.id, ...position }
  }
  canvas.addEventListener('pointerdown', (event) => {
    if (!notify || !controls.editing || !controls.active || event.button !== 0) return
    const item = game.pick(event)
    if (!item) return
    notify.select(item.id)
    const point = game.point(event, item)
    if (!point) return
    const offset = {}
    for (const axis of Object.keys(point)) offset[axis] = item[axis] - point[axis]
    drag = {pointerId:event.pointerId, item, offset}
    canvas.setPointerCapture(event.pointerId)
  })
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerup', (event) => {
    if (drag && drag.pointerId === event.pointerId) drag = undefined
  })
  canvas.addEventListener('pointercancel', () => { drag = pending = undefined })
  const loop = () => {
    requestAnimationFrame(loop)
    if (controls.active) {
      if(session){
        try{nextFrame()}catch(error){finish();throw error}
        return
      }
      if(controls.replay)return
      if (pending) {
        const {id,x,y,z} = pending
        pending = undefined
        notify.drag(id,x,y,z)
      }
      if (!controls.editing) game.advance(game.keys,pointer)
      game.draw()
    }
  }
  requestAnimationFrame(loop)
}
`
