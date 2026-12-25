function mountCameraChat(host, {onAccept, onPosition, initial, close}) {
  const tags = {
    light: 'vary brightness from 70% to 115%',
    occlusion: 'hide marker B under an opaque cover',
    camera: 'use room, wrist and overhead views',
    height: 'set pillar A to 180 mm and B to 110 mm',
    difficulty: 'use tier 4',
    terrain: 'use stepped terrain'
  }
  const commands = {
    height:'Compare ball heights',
    wrist:'Compare left and right in the wrist view',
    occlusion:'Cover marker B and test visibility',
    width:'Compare pillar widths',
    terrain:'Choose flat, steps or ridge'
  }
  const questions = {
    height:'Which ball has the higher center above the table?',
    wrist:'Which ball is farther right in the wrist view?',
    hidden:'Can you tell which ball is higher when one is hidden?',
    width:'Which ball sits on the wider pillar?'
  }
  const models = {'claude-haiku-5-5':'Haiku 5.5','claude-sonnet-4-6':'Sonnet 4.6','gemini-3-flash-preview':'Gemini 3 Flash'}
  const measures = {
    accuracy:'Correct answers across scenes',
    revise:'Correctly revised answers after the physical change',
    preserve:'Correct answers maintained under different lighting',
    abstain:'Correct abstentions when a ball is hidden',
    complete:'Triplets with all three answers correct'
  }
  const root = document.createElement('section')
  root.className = 'cb-ui cb-chat'
  host.replaceChildren(root)
  function add(parent, name, text = '', cls = '') {
    const el = document.createElement(name)
    el.className = cls
    el.textContent = text
    parent.append(el)
    return el
  }
  function button(parent, text, action, cls) {
    const el = add(parent,'button',text,cls)
    el.type = 'button'
    el.onclick = action
    return el
  }
  let previous, settings, busy = false, selected = 0, matches = [], pending = '', controller
  const heading = add(root,'div','New batch','cb-chip')
  const title = add(root,'h2','What would you like to test?')
  const intro = add(root,'p','One question per test. Design a scene with 2–3 objects, up to 12 terrain blocks and 1–3 cameras.','cc-meta')
  const presets=add(root,'div','','cb-inline cc-presets')
  for(const [label,text] of [
    ['Cube staircase','Which cube is highest? Place 2 cubes on box supports. Make A blue and B red. Build a staircase of 4 blocks behind them. Use 2 cameras, 2 triplets.'],
    ['Three cylinders','Identify the highest of three cylindrical markers on box supports. Make A red, B teal and C yellow. Use a ridge, 3 cameras and 4 triplets.'],
    ['Dim light','Compare heights of 3 balls with 2 cameras and 60% lighting. Vary the pillar heights in 3 triplets.'],
    ['Occlusion','Test whether the model abstains when ball A is hidden. Use two cameras and 6 scenes.']
  ])button(presets,label,()=>{editor.reset();input.value=text;input.focus();update()})
  const request = add(root,'p','','cc-request')
  request.style.overflowWrap = 'anywhere'
  request.hidden = true
  const preview = add(root,'div','','cc-scene')
  const form = add(root,'form','','cb-prompt')
  const input = add(form,'textarea')
  input.maxLength = 600
  input.placeholder = 'Describe the scene, e.g. three balls on pillars of different heights, two cameras…'
  input.setAttribute('aria-label','Describe your camera benchmark')
  const tools = add(form,'div','','cc-tools')
  const controls = add(tools,'div','','cb-inline')
  const choices = add(tools,'div','','cb-inline')
  const commandsButton = button(controls,'/ Commands',() => {
    input.setRangeText((input.value.trim() ? ' ' : '')+'/',input.selectionStart,input.selectionEnd,'end')
    input.focus()
    update()
  })
  const editor=setupBrief(form,input,initial)
  let activeBrief=null,validDraft=false
  editor.box.oninput=ev=>{editor.touched(ev.target);update()}
  const working = add(root,'div','','cc-working')
  working.hidden = true
  const progress = add(working,'span')
  progress.setAttribute('role','status')
  button(working,'Cancel',() => controller?.abort())
  const footer = add(root,'div','','cb-row cc-footer')
  const manual = button(footer,'Manual setup',() => close(),'cc-manual')
  const position = onPosition && button(footer,'Position objects',() => onPosition(settings,previous.count,previous.model))
  const actions = add(footer,'div','','cb-inline')
  const submit = button(actions,'Preview scene',null,'cb-go')
  submit.type = 'submit'
  submit.setAttribute('form',form.id = 'cbChatForm')
  const confirm = button(actions,'Confirm scene',() => onAccept(settings,previous.count,previous.model),'cb-go')
  confirm.hidden = true
  const status = add(root,'div')
  status.setAttribute('role','status')
  const clarify = add(root,'div','','cb-panel')
  clarify.hidden = true
  const context = add(clarify,'p')
  context.style.overflowWrap = 'anywhere'
  const question = add(clarify,'p')
  question.setAttribute('role','status')
  button(clarify,'Edit original request',() => {
    input.value = pending
    clearPending()
    update()
    input.focus()
  })
  function clearPending() {
    pending = ''
    clarify.hidden = true
    input.maxLength = 600
    input.placeholder = previous ? 'What would you like to change?' : 'Describe your test…'
  }
  const examples = add(root,'div','','cc-examples')
  mountCameraGuide(examples,text=>{
    editor.reset();input.value=text;input.focus();update()
  })
  function token() {
    return input.value.slice(0,input.selectionStart).match(/(?:^|\s)([@/][a-z]*)$/i)?.[1]
  }
  function insert(tag) {
    const typed = token()
    const start = input.selectionStart - (typed?.length || 0)
    const space = start && !/\s/.test(input.value[start-1]) ? ' ' : ''
    if (tag === 'terrain') {
      choices.replaceChildren()
      for (const surface of ['flat','steps','ridge','blocks']) {
        button(choices,surface,() => {
          input.setRangeText(space+(surface==='blocks'?'Build a staircase of 4 blocks behind the objects. ':'Use '+surface+' terrain. '),start,input.selectionEnd,'end')
          input.focus()
          update()
        })
      }
      matches = []
      return
    }
    const text = space + (typed?.startsWith('/') ? commands[tag] : '@' + tag + ' ' + tags[tag]) + '. '
    if (input.value.length + text.length - input.selectionEnd + start > 600) return
    input.setRangeText(text,start,input.selectionEnd,'end')
    input.focus()
    update()
  }
  function suggest() {
    const prefix = token()?.toLowerCase()
    const slash = prefix?.startsWith('/')
    matches = Object.keys(slash ? commands : tags).filter(k => k.startsWith(prefix?.slice(1) || ''))
    choices.replaceChildren()
    matches.forEach((tag,i) => {
      const el = button(choices,slash ? '/'+tag+' · '+commands[tag] : '@'+tag,() => insert(tag))
      el.dataset[slash ? 'command' : 'tag'] = tag
      el.title = slash ? commands[tag] : tags[tag]
      el.disabled = busy
      if (prefix != null && selected === i) el.style.outline = '2px solid #00806b'
    })
  }
  function update() {
    selected = 0
    suggest()
    const changed = !!input.value.trim()
    editor.box.hidden=!!previous&&!changed&&!pending
    editor.box.inert=busy
    const info=editor.parse(activeBrief)
    validDraft=!info.problem
    submit.disabled = busy || !validDraft || !!previous&&!changed
    if(previous&&activeBrief)editor.box.querySelectorAll('[name=test-model]').forEach(el=>{if(!changed)el.checked=activeBrief.models.includes(el.value)})
    submit.textContent = busy ? 'Preparing preview…' : previous ? 'Update preview' : 'Preview scene'
    confirm.hidden = !previous || changed || busy || !!pending
    if (position) {
      position.hidden = confirm.hidden
      manual.hidden = !position.hidden
    }
    submit.hidden = !confirm.hidden
    root.classList.toggle('cc-busy',busy)
    form.setAttribute('aria-busy',String(busy))
    working.hidden = !busy
    progress.textContent = busy ? previous ? 'Updating your scene…' : 'Planning your scene…' : ''
    footer.hidden = busy
    examples.hidden = busy || !!previous || !!pending
    presets.hidden = examples.hidden
    commandsButton.disabled = busy
    clarify.inert = busy
    preview.inert = busy
    examples.inert=busy
  }
  input.oninput = input.onclick = update
  input.onkeydown = e => {
    if (e.isComposing || busy) return
    if (token() != null && matches.length && ['ArrowDown','ArrowUp','Enter','Tab'].includes(e.key) && !e.shiftKey) {
      e.preventDefault()
      if (e.key === 'Tab' || e.key === 'Enter') return insert(matches[selected])
      selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
      suggest()
    } else if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (!submit.disabled) form.requestSubmit()
    }
  }

  function show(plan,brief,receipt={}) {
    const {task,tier,views,count,model,settings: overrides} = plan
    const defaults = engine.sceneDefaults(task,tier,overrides.objectCount)
    const third=overrides.objectCount===3
    const ranges = {...defaults.ranges}
    for (const key of Object.keys(overrides)) delete ranges[key]
    const next = {...defaults,...overrides,views,ranges:{...ranges,...overrides.ranges}}
    if(third&&!overrides.colorC)next.colorC=['magenta','yellow','teal'].find(c=>![next.colorA,next.colorB].includes(c))
    next.goal=brief.goal
    next.testModels=brief.models.slice()
    if (plan.metric !== undefined) next.metric = plan.metric
    if (plan.threshold !== undefined) next.threshold = plan.threshold
    let items = engine.scenePreview(next)
    const cameras = views === 1 ? [task === 'wrist' ? 'wrist' : 'room'] : ['room','wrist','extra'].slice(0,views)
    const content = document.createDocumentFragment()
    const success = add(content,'p','','cc-success')
    add(success,'strong',brief.goal+' · ')
    add(success,'span',measures[plan.metric ?? 'accuracy']+
      (plan.threshold == null ? ' · Report the score' : ' · At least '+plan.threshold+'%'))
    add(content,'p',brief.models.map(id=>camera.models[id]).join(' · '),'cc-meta')
    if(receipt.note)add(content,'strong',receipt.note,'cc-note')
    if(receipt.suggestion)add(content,'p',receipt.suggestion,'cc-suggest')
    if(receipt.trace){
      const {planner,input,output}=receipt.trace
      add(content,'small','Anthropic · '+planner+' · '+input+' input / '+output+' output tokens','cc-trace')
    }
    const changes = {
      height:'Change the pillar heights.',
      wrist:'Rotate the wrist camera while both balls stay in place.',
      hidden:'Cover '+next.cover+' with an opaque enclosure.',
      width:'Change the pillar widths.'
    }
    const rule = add(content,'p','','cc-rule')
    if(third){
      add(rule,'strong','A is '+next.colorA+', B is '+next.colorB+' and C is '+next.colorC+'. ')
      add(rule,'span','Choose the highest center. The top two within 25 mm count as a tie.')
    }else{
    add(rule,'strong','A is '+next.colorA+' and B is '+next.colorB+'. ')
    add(rule,'span','Choose A or B. A difference of 25 mm or less is a tie.'+
      (task === 'hidden' ? ' If a ball is hidden, choose “Cannot determine”.' : ''))
    }
    const change = add(content,'p',changes[task]+' Then relight the original scene.','cc-change')
    const ids=third?['A','B','C']:['A','B']
    add(content,'div',ids.map(k=>k+' '+next['height'+k]+' mm').join('  ·  ')+'  ·  Light '+next.light+'%  ·  Relight '+next.relight+'%','cc-geometry')
    const variants = add(content,'div','','cb-inline cc-switch')
    const grid = add(content,'div','','cb-preview')
    const labels = task==='hidden'?['Show both','Cover A','Cover B','Relit']:['Original','Comparison','Relit']
    const hint = add(content,'small','','cc-hint')
    function edit(key,value){
      next[key]=value
      overrides[key]=value
      delete next.ranges[key]
      if(overrides.ranges)delete overrides.ranges[key]
    }
    function draw(index) {
      grid.replaceChildren()
      const item = items[index]
      const flipped=task==='wrist' && index===1
      hint.textContent=flipped?'Select Original to adjust the wrist angle.':'Drag a view or use the arrow keys to aim the camera.'
      for (const view of cameras) {
        const figure = add(grid,'figure')
        const canvas = add(figure,'canvas')
        canvas.width = 512
        canvas.height = 384
        const {azimuth,elevation} = item[view]
        const name = view === 'room' ? 'Room' : view === 'wrist' ? 'Wrist' : elevation === 90 ? 'Overhead' : 'Camera 3'
        canvas.setAttribute('aria-label',name+' camera angle')
        canvas.dataset.lens=view
        if (views === 1) figure.style.cssText = 'width:min(100%,360px);margin:auto'
        engine.drawScene(canvas,item,view)
        const caption=add(figure,'figcaption',name+' · '+azimuth+'° azimuth · '+elevation+'° elevation','cb-sub')
        if(flipped)continue
        canvas.tabIndex=0
        canvas.style.cssText='touch-action:none;cursor:grab'
        const a=view==='wrist'?'azimuth':view+'Azimuth',e=view==='wrist'?'elevation':view+'Elevation'
        const aim=(x,y)=>{
          if(busy)return
          edit(a,Math.round(((x+180)%360+360)%360-180))
          edit(e,Math.max(15,Math.min(view==='extra'?90:65,Math.round(y))))
          items=engine.scenePreview(next)
          engine.drawScene(canvas,items[index],view)
          caption.textContent=(view==='extra'?(next[e]===90?'Overhead':'Camera 3'):name)+' · '+next[a]+'° azimuth · '+next[e]+'° elevation'
        }
        let start
        canvas.onpointerdown=ev=>{
          if(ev.button||busy)return
          start={x:ev.clientX,y:ev.clientY,a:next[a],e:next[e]}
          canvas.setPointerCapture(ev.pointerId)
        }
        canvas.onpointermove=ev=>{
          if(start&&canvas.hasPointerCapture(ev.pointerId))aim(start.a-(ev.clientX-start.x)*.42,start.e+(ev.clientY-start.y)*.32)
        }
        canvas.onlostpointercapture=()=>{start=null}
        canvas.onkeydown=ev=>{
          if(!ev.key.startsWith('Arrow'))return
          ev.preventDefault()
          aim(next[a]+(ev.key==='ArrowLeft'?-1:ev.key==='ArrowRight'?1:0),next[e]+(ev.key==='ArrowDown'?-1:ev.key==='ArrowUp'?1:0))
        }
      }
      const active=task==='hidden'?(index===0?0:index===2?3:next.cover==='A'?1:2):index
      Array.from(variants.children).forEach((el,i) => {
        el.className = i === active ? 'cb-go' : ''
        el.setAttribute('aria-pressed',String(i === active))
      })
    }
    labels.forEach((label,i) => button(variants,label,() => {
      if(busy)return
      if(task!=='hidden')return draw(i)
      if(i===1||i===2){
        edit('cover',i===1?'A':'B')
        change.textContent='Cover '+next.cover+' with an opaque enclosure. Then relight the original scene.'
        items=engine.scenePreview(next)
      }
      draw(i===0?0:i===3?2:1)
    }))
    draw(task === 'hidden' ? 1 : 0)
    preview.replaceChildren(content)
    activeBrief={...brief,objectCount:third?3:2,views}
    previous = plan
    settings = next
    root.classList.add('cc-edit')
    heading.textContent = 'Scene preview · Objective'
    title.textContent = task==='height'?questionFor(next):questions[task]
    intro.textContent = ids.length+' '+markerName(next)+'s · '+ids.length+' '+(next.shape === 'box' ? 'box' : 'cylindrical')+' pillars · '+
      ({flat:'Flat terrain',steps:'Steps',ridge:'Ridge',blocks:next.blocks?.length+' terrain blocks'})[next.terrain]+' · '+views+' camera'+(views===1?'':'s')+
      ' · '+count+' triplet'+(count === 1 ? '' : 's')+' · '+count*3+' scenes · '+count*3*brief.models.length+' evaluation calls'
    input.value = ''
    input.placeholder = 'Edit this scene, e.g. “Lower B to 60 mm and dim the light to 70%.”'
    input.style.height = '56px'
  }

  form.onsubmit = async event => {
    event.preventDefault()
    const {brief,problem}=editor.parse(activeBrief)
    if(problem||!validDraft)return
    const message = input.value.trim()||brief.goal
    if (!message || busy) return
    const text = pending ? pending+'\n'+message : message
    if (text.length > 600) {
      status.textContent = 'Please shorten the request to 600 characters including your previous message.'
      return
    }
    busy = input.readOnly = true
    controller = new AbortController()
    const modal = root.closest('dialog')
    const cancel = () => controller.abort()
    modal?.addEventListener('close',cancel,{once:true})
    status.textContent = ''
    update()
    try {
      const response = await fetch('/api/camera-plan',{
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({text,previous,brief}), signal:AbortSignal.any([controller.signal,AbortSignal.timeout(30000)])
      })
      const result = await response.json()
      if (!root.isConnected || controller.signal.aborted) return
      if (!response.ok || !result.plan) {
        status.textContent = result.error || 'Try another description or use manual setup.'
        if (!previous && result.unsupported === 'objective' && text.length < 560) {
          pending = text
          context.textContent = 'You asked · '+pending
          question.textContent = result.error
          clarify.hidden = false
          form.before(clarify)
          status.textContent = ''
          input.value = ''
          input.maxLength = 599 - pending.length
          input.placeholder = 'For example, compare ball heights under dimmer light…'
          input.readOnly = false
          input.focus()
        }
        return
      }
      clearPending()
      if(result.plan.task!==brief.task||result.plan.count!==brief.count)throw Error('Plan mismatch')
      show(result.plan,brief,result)
      request.textContent = 'You asked · '+text
      request.hidden = text===brief.goal
      if (modal) modal.scrollTop = 0
    } catch {
      status.textContent = controller.signal.aborted ? '' : 'Preview unavailable. Try again or use manual setup.'
    } finally {
      modal?.removeEventListener('close',cancel)
      controller = null
      status.className = status.textContent ? 'cb-error' : ''
      busy = input.readOnly = false
      update()
    }
  }
  if (initial) {
    const {task,tier,views,metric,threshold,...rest} = initial.settings
    const defaults = engine.sceneDefaults(task,tier,rest.objectCount)
    const overrides = {}
    for (const [key,value] of Object.entries(rest)) {
      if ((!Object.hasOwn(defaults,key)&&!['markerShape','blocks'].includes(key)) || key === 'ranges') continue
      if(task!=='height'&&key==='markerShape')continue
      if (task !== 'hidden' && ['cover','clearance'].includes(key)) continue
      if (task === 'width' && key === 'width') continue
      if (value !== defaults[key] || Object.hasOwn(defaults.ranges,key)) overrides[key] = value
    }
    overrides.ranges = rest.ranges ?? defaults.ranges
    const supported = benchModelIds.includes(initial.model)
    show({task,tier,metric:metric ?? undefined,threshold:threshold ?? undefined,views:views ?? defaults.views,count:initial.count,
      model:supported ? initial.model : 'claude-haiku-5-5',settings:overrides},{task,goal:initial.settings.goal,count:initial.count,models:initial.settings.testModels})
    if (!supported) status.textContent = 'Your selected model is unavailable in this planner. This draft uses Haiku 5.5.'
  }
  update()
  input.focus({preventScroll:true})
}
