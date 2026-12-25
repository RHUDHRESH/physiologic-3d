const stripJobs=new WeakMap()
function mountStrip(root,spec,ui) {
  const old=stripJobs.get(root)
  if(old) clearTimeout(old.timer)
  const job={}
  stripJobs.set(root,job)
  const stale=()=>stripJobs.get(root)!==job||!root.isConnected
  const paired=spec.mode==='counterfactual'
  const sample={...copy(spec),count:Math.min(spec.count,paired?3:6)}
  root.classList.add('genstrip','box')
  root.setAttribute('aria-busy','true')
  root.innerHTML='<div class="gs-head"><h2>Sample preview</h2><small role="status">Generating sample…</small></div>'
  job.timer=setTimeout(async()=>{
    if(stale()) return
    try {
      const {run,quality}=await modules['desk-core'].manufacture(sample,()=>{},stale)
      if(stale()) return
      const {rows}=run
      if(!rows.length) {
        root.innerHTML='<h2>Sample preview</h2><p>No examples met these settings. Try a different layout or strategy.</p>'
        return
      }
      const task=r=>r.tasks.find(t=>t.family===sample.family)||r.tasks[0]
      const label=i=>paired?Math.floor(i/2)+1+(i%2?'B':'A'):String(i+1).padStart(2,'0')
      const freq=new Map()
      for(const row of rows) {
        const answer=task(row).answer
        freq.set(answer,(freq.get(answer)||0)+1)
      }
      const ranks=[...freq].sort((a,b)=>b[1]-a[1])
      const family=modules.engine.families[task(rows[0]).family]
      const tone=row=>ranks.findIndex(([key])=>key===task(row).answer)
      root.innerHTML='<div class="gs-head"><h2>Sample preview</h2><small>'+rows.length+' layouts · '+quality.verified+' verified questions</small></div>'+
        '<div class="gs-frames">'+rows.map((row,i)=>'<button type="button" data-gs="'+i+'" aria-haspopup="dialog" aria-label="Inspect '+(paired?'pair ':'sample ')+label(i)+'" aria-pressed="false">'+
          '<span aria-hidden="true">'+ui.scene(row.world)+'</span><span class="gs-meta"><b>'+label(i)+'</b><span class="gs-tone-'+tone(row)+'">'+esc(task(row).answer)+'</span></span></button>').join('')+'</div>'+
        '<div class="gs-footer"><span>'+esc(family)+' · '+freq.size+(freq.size===1?' answer':' answers')+'</span>'+
        '<span class="gs-meter" aria-hidden="true">'+ranks.map(([,n],i)=>'<i class="gs-tone-'+i+'" style="flex:'+n+'"></i>').join('')+'</span>'+
        '<span>'+ranks[0][1]+'/'+rows.length+' most common</span></div>'
      const buttons=Array.from(root.querySelectorAll('[data-gs]'))
      buttons.forEach((b,i)=>b.onclick=()=>openSample(i))
      function openSample(selected) {
        let index=paired?selected-selected%2:selected,flat=paired
        modal('Sample preview','<div class="genstrip" id="gs-viewer"></div>',true)
        const viewer=$('gs-viewer')
        function render() {
          const items=rows.slice(index,index+(paired?2:1))
          buttons.forEach((b,i)=>b.setAttribute('aria-pressed',i>=index&&i<index+items.length))
          const r=items[0]
          function visual(w) {
            if(!flat) return ui.scene(w)
            const svg=ui.plan(w)
            if(!paired) return svg
            const floor=svg.match(/<g transform="translate\([^"]+\)"><rect width="(\d+)"/)
            if(!floor) return svg
            const s=Number(floor[1])/w.width,[x,y]=r.cell
            return svg.replace('</g>','<rect x="'+x*s+'" y="'+y*s+'" width="'+s+'" height="'+s+'" fill="none" stroke="#cf3a19" stroke-width="4"/></g>')
          }
          viewer.innerHTML='<div class="gs-head"><h3>'+esc(family)+' · '+(paired?'Pair '+(index/2+1):'Sample '+label(index))+'</h3><div class="seg">'+
            '<button type="button" data-view="3d" aria-pressed="'+!flat+'">3D view</button><button type="button" data-view="plan" aria-pressed="'+flat+'">Plan</button></div></div>'+
            '<div class="gs-compare">'+items.map((item,j)=>'<figure>'+visual(item.world)+'<figcaption><b>'+label(index+j)+' · '+esc(task(item).answer)+'</b><span>'+item.world.walls.length+' obstacles</span></figcaption></figure>').join('')+'</div>'+
            (paired?'<p class="gs-change">One wall '+(items[1].world.walls.length>r.world.walls.length?'added':'removed')+' at column '+r.cell[0]+', row '+r.cell[1]+'. Coordinates start at zero.</p>':'')+
            '<p>'+esc(task(r).question)+'</p><div class="gs-head"><button type="button" data-step="-1" '+(index===0?'disabled':'')+'>'+icon('back')+'Previous</button>'+
            '<span>'+(paired?index/2+1:index+1)+' of '+run.accepted+'</span><button type="button" data-step="1" '+(index+items.length===rows.length?'disabled':'')+'>Next'+icon('next')+'</button></div>'
        }
        viewer.onclick=event=>{
          const b=event.target.closest('button')
          if(!b||b.disabled) return
          const {step,view}=b.dataset
          if(step) index+=Number(step)*(paired?2:1)
          if(view) flat=view==='plan'
          render()
          const focus=viewer.querySelector(step?'[data-step="'+step+'"]':'[data-view="'+view+'"]')
          ;(focus.disabled?viewer.querySelector('[data-step]:enabled'):focus)?.focus()
        }
        render()
      }
    } catch(error) {
      if(!stale()) root.innerHTML='<h2>Sample preview</h2><p>'+esc(error.message)+'</p>'
    } finally {
      if(!stale()) root.setAttribute('aria-busy','false')
    }
  },160)
}
