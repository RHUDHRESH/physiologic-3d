function mountCameraGuide(host,applyPrompt){
 const drawer=document.createElement('details')
 drawer.className='cc-guide'
 drawer.innerHTML=`<summary>Supported controls <span>5 example prompts</span></summary>
  <p>Choose one goal and one or more models. Use 1–100 triplets or 3–300 scenes in multiples of three. Each triplet includes the original scene, a physical change and the original under new lighting.</p>
  <div class="cc-guide-choices" role="group" aria-label="Use an example prompt"></div>
  <p>Height tests use two or three matching objects. Choose balls, cubes or cylinders. Other tests use two balls. Each object rests on one pillar. A gap of 25 mm or less counts as a tie between the top two.</p>
  <dl>
   <dt>Objects</dt><dd>Radius or half-size 20–55 mm. Choose distinct colors from orange, teal, yellow, magenta, blue, red, green and white.</dd>
   <dt>Pillars</dt><dd>Box or cylinder, 50–320 mm tall and 65–130 mm wide. Set widths separately in width tests.</dd>
   <dt>Placement</dt><dd>Spacing 260–560 mm, depth offset −120 to 120 mm. Choose flat terrain, steps or a ridge.</dd>
   <dt>AI terrain</dt><dd>Ask for 1–12 blocks in front of or behind the targets. Each block is 40–200 mm wide and deep and 40–180 mm tall. Edit the layout in Position objects.</dd>
   <dt>Cameras</dt><dd>1–3 views. A single view uses the room camera, or the wrist camera for wrist tests. Two views use both. The third adds another angle. Azimuth −180° to 180°, elevation 15–65° or up to 90° for camera 3.</dd>
   <dt>Lighting</dt><dd>Intensity 50–140%. Relight at 25–85% of the original intensity.</dd>
   <dt>Occlusion</dt><dd>Cover A or B with 5–30 mm of clearance.</dd>
   <dt>Difficulty</dt><dd>Choose tier 1–5. Use the scene editor to fix values or vary them across triplets.</dd>
  </dl>`
 const examples=[
  ['height','Relative height','Find the highest of 3 balls using 2 cameras in 4 triplets.'],
  ['cubes','Cubes on steps','Find the highest of 3 cubes on box pillars. Use stepped terrain, 2 cameras and 3 triplets. Make A blue, B yellow and C red.'],
  ['wrist','Wrist perspective','Identify the rightmost of 2 balls in the wrist view at tier 4 in 6 triplets.'],
  ['hidden','Occlusion','Test whether the model abstains when ball B is hidden under a cover. Use 9 scenes.'],
  ['width','Pillar width · experimental','Identify the wider of 2 pillars using 3 cameras in 12 triplets.']
 ]
 const choices=drawer.querySelector('.cc-guide-choices')
 for(const [task,label,text] of examples){
  const button=document.createElement('button')
  button.type='button'
  button.dataset.guideExample=task
  const title=document.createElement('strong')
  title.textContent=label
  button.append(title,text)
  button.onclick=()=>{
   drawer.open=false
   applyPrompt(text)
  }
  choices.append(button)
 }
 host.append(drawer)
 return drawer
}
