function showSweep() {
  const samples = sweepData;
  const last = samples.length - 1;
  const signed = value => (value > 0 ? '+' : '') + value.toFixed(3);
  const angle = value => (value > 0 ? '+' : '') + value + '°';
  const x = deg => 41 + (deg + 43) * 3.32;
  const y = gap => 87 - gap * .39;
  const coords = s => x(s.azimuth_deg) + ',' + y(s.physics_mm);
  const maxError = Math.max(...samples.map(s => Math.abs(s.physics_mm - s.sensor_mm)));
  const plot = `<svg viewBox="0 0 354 172" role="img" aria-label="Signed gap in millimetres versus wrist azimuth. Marker A leads through zero degrees and B leads from 15 degrees.">
    ${[150, 0, -150].map(gap => `<path d="M38 ${y(gap)}H333" stroke="${gap ? '#dce4e5' : '#829195'}"/>
      <text x="31" y="${y(gap)+4}" text-anchor="end">${gap}</text>`).join('')}
    <polyline points="${samples.map(coords).join(' ')}" fill="none" stroke="var(--green)" stroke-width="2"/>
    ${samples.map(s => `<circle cx="${x(s.azimuth_deg)}" cy="${y(s.physics_mm)}" r="4" fill="var(--green)"/>
      <text x="${x(s.azimuth_deg)}" y="166" text-anchor="middle">${angle(s.azimuth_deg)}</text>`).join('')}
    <circle id="sweepPoint" r="6" fill="white" stroke="var(--ink)" stroke-width="3"/>
  </svg>`;
  modal('Wrist camera sweep', `<div class="sweep">
    <div class="sweepView">
      <img id="sweepImage" width="336" height="336" alt="">
      <label for="sweepAngle">Wrist azimuth <strong id="sweepDegrees"></strong></label>
      <div class="sweepControls">
        ${btn('sweepPrev','Previous')}
        <input id="sweepAngle" type="range" min="0" max="${last}" step="1" value="${last}">
        ${btn('sweepNext','Next')}
      </div>
    </div>
    <div class="sweepReadout">
      <p>Which marker is farther right?</p>
      <h3 id="sweepAnswer" aria-live="polite"></h3>
      <p>Only the wrist camera turns. The markers and the external camera stay fixed.</p>
      <h4>Horizontal gap · A minus B (mm)</h4>
      ${plot}
      <div class="sweepNumbers">
        <div>Physics<strong id="sweepPhysics"></strong></div>
        <div>Depth fit<strong id="sweepDepth"></strong></div>
        <div>Difference<strong id="sweepDelta"></strong></div>
      </div>
      <p>MuJoCo 3.17.0 recorded seven views. Fitting sphere centers from depth and object masks reproduced the gap within ${maxError.toFixed(3)} mm in every view.</p>
    </div>
  </div>`, true);
  const slider = $('sweepAngle');
  function select(index) {
    const s = samples[index];
    slider.value = index;
    slider.setAttribute('aria-valuetext', angle(s.azimuth_deg));
    $('sweepPrev').disabled = index === 0;
    $('sweepNext').disabled = index === last;
    $('sweepDegrees').textContent = angle(s.azimuth_deg);
    $('sweepImage').src = s.image;
    $('sweepImage').alt = 'Wrist view at ' + angle(s.azimuth_deg) + '. A is orange and B is teal.';
    $('sweepAnswer').textContent = s.answer === 'A' ? 'A · Orange marker' : 'B · Teal marker';
    $('sweepPoint').setAttribute('transform', 'translate(' + coords(s) + ')');
    $('sweepPhysics').textContent = signed(s.physics_mm);
    $('sweepDepth').textContent = signed(s.sensor_mm);
    $('sweepDelta').textContent = Math.abs(s.physics_mm - s.sensor_mm).toFixed(3);
  }
  slider.oninput = () => select(Number(slider.value));
  $('sweepPrev').onclick = () => select(Number(slider.value) - 1);
  $('sweepNext').onclick = () => select(Number(slider.value) + 1);
  select(last);
}
