function createHermesFlow(canvas, wall) {
  const ctx = canvas.getContext("2d");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const preferenceKey = "ayumad-renderer";
  const styles = getComputedStyle(canvas);
  const mint = styles.getPropertyValue("--cyan").trim();
  const accent = styles.getPropertyValue("--violet").trim();
  const light = styles.getPropertyValue("--text").trim();
  const amber = styles.getPropertyValue("--warn").trim();
  const mono = styles.getPropertyValue("--mono").trim();
  const turn = Math.PI * 2;
  const ink = styles.getPropertyValue("--ink").trim();
  const seen = new Set();
  const modes = new Set(["ascii", "dither", "glitch", "particles", "crt"]);
  const outcomes = { succeeded: "completed", delivered: "delivered", failed: "failed" };
  const headlines = {
    stale: "Feed delayed",
    unavailable: "Telemetry unavailable",
    attention: "Needs attention",
    working: "Working",
    idle: "Idle",
    empty: "Awaiting telemetry",
  };
  const jobName = (value) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 90) : "";
  const threshold = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  let seed = 61779;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const dust = Array.from({ length: 390 }, () => ({ x: random(), y: random(), bright: random() }));
  let width = 0;
  let height = 0;
  let renderer = "particles";
  let frame = 0;
  let previousFrame = 0;
  let clock = 0;
  let sourceTime = -Infinity;
  let publicView;
  let reading = {};
  let lastResult = null;
  let stale = false;
  let faded = true;


  function usePreference() {
    let saved;
    try {
      saved = localStorage.getItem(preferenceKey);
    } catch {
      // Storage can be disabled on a kiosk.
    }
    renderer = modes.has(saved) ? saved : "particles";
    canvas.dataset.renderer = renderer;
    paint();
  }

  function readSnapshot(data, active, failing, receivedAt) {
    if (sourceTime !== -Infinity && (!Number.isFinite(receivedAt) || receivedAt < sourceTime)) return;
    const flow = data.public ? null : data.hermes?.flow;
    const runs = Array.isArray(flow?.runs) ? flow.runs : [];
    const running = runs.filter((run) => run?.phase === "running" && typeof run.run_id === "string");
    const flagged = !data.public && Array.isArray(data.hermes?.cron_failing) ? data.hermes.cron_failing[0]?.name : null;
    reading = { active, failing, flagged: jobName(flagged), runningJob: jobName(running[0]?.job) };

    if (!Number.isFinite(receivedAt) || receivedAt <= sourceTime) return;
    let completions = 0;
    for (const receipt of Array.isArray(flow?.receipts) ? flow.receipts : []) {
      if (typeof receipt?.run_id !== "string" || !Object.hasOwn(outcomes, receipt.outcome)) continue;
      const when = Date.parse(receipt.at);
      const key = receipt.run_id + ":" + receipt.outcome;
      if (!Number.isFinite(when) || when > receivedAt || seen.has(key)) continue;
      seen.add(key);
      if (seen.size > 192) seen.delete(seen.values().next().value);
      const name = jobName(receipt.job);
      if (name && (!lastResult || when > lastResult.when || (when === lastResult.when && receipt.outcome === "delivered"))) {
        lastResult = { when, text: name + " " + outcomes[receipt.outcome] };
      }
      if (receipt.outcome !== "failed" && sourceTime !== -Infinity && when > sourceTime && !stale && !motion.matches && !document.hidden) {
        completions++;
      }
    }

    if (completions) disturb(1, .14 + .04 * Math.min(3, completions));
    sourceTime = receivedAt;
  }

  function update(data, { active, failing, stale: delayed, unavailable, mac, server, warning, workstation = [] }) {
    if (Boolean(data.public) !== publicView) {
      publicView = Boolean(data.public);
      sourceTime = -Infinity;
      reading = {};
      lastResult = null;
      samples.clear();
      pace = swell = 0;
      surface.fill(0);
      velocity.fill(0);
      drive.fill(0);
      elapsed = remainder = 0;
      speed = 0;
      rotation = 0;
      seen.clear();
    }
    stale = delayed;
    recordTerrain(Date.parse(data.generated_at), mac, server, warning, workstation, unavailable ? undefined : active);
    if (!unavailable && (!stale || sourceTime === -Infinity)) {
      readSnapshot(data, active, failing, Date.parse(data.generated_at));
    }
    const state = stale ? "stale" : unavailable ? "unavailable" : reading.failing > 0 ? "attention"
      : reading.active > 0 ? "working" : reading.active === 0 ? "idle" : "empty";
    faded = state === "stale" || state === "unavailable" || state === "empty";
    canvas.dataset.state = state;
    const counts = [];
    if (reading.active !== undefined) counts.push(reading.active + " active");
    if (reading.failing !== undefined) counts.push(reading.failing + " flagged");
    const detail = state === "attention" && reading.flagged ? reading.flagged + " · elevated failure rate"
      : state === "working" && reading.active === 1 ? reading.runningJob : "";
    const levels = [mac, server, terrain[0]?.machine].filter(Number.isFinite);
    energy = levels.length ? Math.max(...levels) : 0;
    syncMotion();
    const sampledAt = counts.length && Number.isFinite(sourceTime) ? sourceTime : null;
    return { state, headline: headlines[state], counts: counts.join(" · "), detail, lastResult, sampledAt };
  }

  // Each strip represents 20 seconds. Missing readings leave a dim contour
  // with only the simulated water motion.
  const stripMs = 20000;
  const stripCount = 45;
  const samples = new Map();
  let terrain = [];
  let bucketStart = 0;
  let playing = false;
  let rotation = 0;
  let speed = 0;
  let energy = 0;
  let swell = 0;
  let pace = 0;
  // Fixed-step 2D damped wave equation. Displacement and velocity live on
  // the contour grid, independent of the screen resolution and frame rate.
  const columns = 145;
  const surface = new Float32Array(columns * stripCount);
  const velocity = new Float32Array(surface.length);
  const drive = [0, 0, 0];
  let elapsed = 0;
  let remainder = 0;

  // Three localized sources launch circular fronts at different depths.
  const sources = [[24, 28], [72, 16], [120, 23]].map(([cx, cy]) => {
    const patch = [];
    for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) {
      patch.push([(cy + y) * columns + cx + x, Math.exp(-(x * x + y * y) / 16)]);
    }
    return patch;
  });

  function disturb(source, strength) {
    for (const [index, weight] of sources[source]) velocity[index] += weight * strength;
  }

  function advanceWater(dt) {
    remainder += dt * 60;
    while (remainder >= 1) {
      remainder--;
      elapsed += 1 / 60;
      for (let i = 0; i < drive.length; i++) {
        // A light background swell keeps idle water moving. Telemetry adds energy.
        const force = .0013 + .014 * drive[i] + .012 * swell;
        disturb(i, force * Math.sin(elapsed * (3.6 + i * .9) + i * 2));
      }
      // Zero normal slope reflects waves at the walls. Courant number
      // sqrt(.22) stays below the two-dimensional stability limit 1/sqrt(2).
      for (let y = 0; y < stripCount; y++) {
        const up = y ? -columns : 0;
        const down = y < stripCount - 1 ? columns : 0;
        for (let x = 0, i = y * columns; x < columns; x++, i++) {
          const laplacian = surface[x ? i - 1 : i] + surface[x < columns - 1 ? i + 1 : i]
            + surface[i + up] + surface[i + down] - 4 * surface[i];
          velocity[i] = .988 * velocity[i] + .22 * laplacian - .0006 * surface[i];
        }
      }
      for (let i = 0; i < surface.length; i++) surface[i] += velocity[i];
    }
  }
  const clamp = value => Math.max(0, Math.min(1, value));

  function setPlayback(value) {
    playing = value;
    if (motion.matches) paint();
  }

  function recordTerrain(time, mac, server, warning, workstation, active) {
    const now = Date.now();
    // Website snapshots arrive less often than the history window. Match
    // the graphs' recorded end times. Only the local wall advances in real time.
    const end = wall || !Number.isFinite(time) ? now : Math.min(time, now);
    const bucket = Math.floor(end / stripMs);
    const machineBucket = wall || !workstation.length ? bucket
      : Math.floor(workstation.at(-1).time / stripMs);
    bucketStart = bucket * stripMs;
    const index = Math.floor(Math.min(now, time) / stripMs);
    if (Number.isFinite(index) && index > bucket - stripCount && !stale) {
      const previous = samples.get(index);
      if (!previous || time >= previous.time) samples.set(index, { time, mac, server, warning, active });
    }
    for (const id of samples.keys()) if (id <= bucket - stripCount) samples.delete(id);
    terrain = Array.from({ length: stripCount }, (_, i) => ({ ...samples.get(bucket - i) }));
    for (const sample of workstation) {
      const row = terrain[machineBucket - Math.floor(sample.time / stripMs)];
      if (!row) continue;
      if (sample.level !== null) row.machine = Math.max(row.machine ?? 0, sample.level);
      row.presence = Math.max(row.presence ?? 0, sample.presence ?? 0);
    }
    // Ignore background utilization below 8%. A saturated device should
    // dominate even if nobody is typing and the other hosts are idle.
    const pressure = value => clamp(((value ?? 0) - .08) / .92);
    swell = 0;
    drive.fill(0);
    terrain.forEach((row, i) => {
      const jobs = clamp((row.active ?? 0) / 4);
      const macLoad = pressure(row.mac);
      const serverLoad = pressure(row.server);
      const workstationLoad = pressure(row.machine);
      const peak = Math.max(macLoad, serverLoad, workstationLoad);
      const other = macLoad + serverLoad + workstationLoad - peak;
      const input = .06 * (row.presence ?? 0);
      row.intensity = clamp(.84 * peak + .12 * other + .48 * jobs + input);
      row.sources = [macLoad, clamp(serverLoad + .6 * jobs), clamp(workstationLoad + input)];
      if (i >= 4) return;
      const weight = 1 - i / 4;
      swell = Math.max(swell, row.intensity * weight);
      for (let j = 0; j < drive.length; j++) drive[j] = Math.max(drive[j], weight * row.sources[j]);
    });
    if (!elapsed && !stale && Number.isFinite(time)) {
      pace = swell;
      advanceWater(3);
    }
    canvas.dataset.swell = String(Math.round(swell * 100));
    canvas.dataset.strips = String(terrain.filter(row => row.mac != null || row.server != null || row.machine != null).length);
  }

  function landscape() {
    const steps = columns - 1;
    const offset = !wall || motion.matches || stale ? 0 : clamp((Date.now() - bucketStart) / stripMs);
    const peaks = [.17, .50, .83];
    // Draw back to front to hide the valleys behind each crest.
    for (let j = stripCount - 1; j >= 0; j--) {
      const row = terrain[j] ?? {};
      const depth = (j + offset) / stripCount;
      const y = .943 - .245 * depth;
      const known = row.mac != null || row.server != null || row.machine != null || row.active != null || row.presence > 0;
      const activity = Math.max(row.intensity ?? 0, swell * Math.exp(-depth * 6));
      const heights = row.sources ?? [0, 0, 0];
      ctx.beginPath();
      ctx.moveTo(-1, height + 12);
      for (let k = 0; k <= steps; k++) {
        const x = k / steps;
        const displacement = surface[j * columns + k];
        let h = .092 * Math.tanh(displacement) + .035 * activity;
        for (let i = 0; i < 3; i++) {
          const d = (x - peaks[i]) * 8;
          h += .085 * heights[i] * Math.exp(-d * d);
        }
        h *= 1 - .52 * depth;
        ctx.lineTo(x * width, (y - h) * height);
      }
      ctx.lineTo(width + 1, height + 12);
      ctx.globalAlpha = 1;
      ctx.fillStyle = ink;
      ctx.fill();
      ctx.lineWidth = row.warning ? 2.5 : j % 7 ? 1 : 1.5;
      ctx.strokeStyle = row.warning ? amber : j % 7 === 0 ? light : depth < .36 ? accent : mint;
      ctx.globalAlpha = stale ? .21 : row.warning ? 1 : known ? .62 + .36 * activity : .42;
      ctx.stroke();
    }
  }

  // Sample a closed tubular knot on a character grid. A depth buffer selects
  // the visible tube at each crossing. Surface normals select the glyph.
  const ramp = " .,:;+*#@";
  const depthBuffer = new Float32Array(42 * 64);
  const brightness = new Float32Array(depthBuffer.length);
  function sculpture(cx, cy, radius) {
    const pitch = radius / 29;
    const rows = 42, cols = 64;
    const aspect = 1.52;
    const load = faded ? 0 : Math.min(1, (reading.active ?? 0) / 5);
    const phase = clock / 24;
    // Half-integer frequencies join the two passes into a single closed knot.
    const forms = [
      { frequency: 2.5, bend: -.18, amplitude: 8.4, width: 2.65 },
      { frequency: 3.5, bend: .12, amplitude: 6.2, width: 2.3 },
      { frequency: 1.5, bend: .28, amplitude: 9.2, width: 3.7 },
    ];
    const index = Math.floor(phase) % forms.length;
    const mix = .5 - .5 * Math.cos(Math.PI * clamp((phase % 1 - .72) / .28));
    const a = forms[index], b = forms[(index + 1) % forms.length];
    const lerp = (from, to) => from + (to - from) * mix;
    const tube = lerp(a.width, b.width) + energy * .4 + .14 * Math.sin(clock * 1.3);
    const amplitude = lerp(a.amplitude, b.amplitude) + .64 * Math.sin(clock * .48);
    const bend = lerp(a.bend, b.bend);
    const twist = .46 * Math.sin(clock * .44);
    depthBuffer.fill(-Infinity);
    for (let strand = 0; strand < 2; strand++) {
      for (let i = 0; i < 560; i++) {
        const t = turn * i / 560;
        const p = t * a.frequency + strand * Math.PI + twist;
        const q = t * b.frequency + strand * Math.PI + twist;
        const wave = (1 - mix) * Math.cos(p) + mix * Math.cos(q);
        const z = (1 - mix) * Math.sin(p) + mix * Math.sin(q);
        const r = 24 - amplitude + amplitude * wave;
        const angle = t + rotation + (bend + .08 * load) * z;
        const u = 32 + r * Math.cos(angle);
        const v = 21 + r * Math.sin(angle) / aspect;
        const depth = z * 7 + Math.cos(angle) * 1.4;
        for (let y = Math.ceil(v - tube / aspect); y <= v + tube / aspect; y++) {
          const ny = (y - v) * aspect / tube;
          for (let x = Math.ceil(u - tube); x <= u + tube; x++) {
            const nx = (x - u) / tube;
            const nz2 = 1 - nx * nx - ny * ny;
            if (nz2 < 0) continue;
            const nz = Math.sqrt(nz2);
            const at = y * cols + x;
            const front = depth + tube * nz;
            if (front <= depthBuffer[at]) continue;
            depthBuffer[at] = front;
            brightness[at] = clamp(.28 + .49 * Math.max(0, -.45 * nx - .7 * ny + .56 * nz)
              + .017 * front + .17 * (1 - nz) + .09 * energy);
          }
        }
      }
    }
    ctx.font = "bold " + (pitch * 1.63) + "px " + mono;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const at = y * cols + x;
      if (depthBuffer[at] === -Infinity) continue;
      const value = brightness[at];
      const px = cx + (x - 32) * pitch;
      const py = cy + (y - 21) * pitch * aspect;
      ctx.globalAlpha = faded ? .24 : .95;
      ctx.fillStyle = !faded && reading.failing && x > 33 && y < 21 ? amber
        : value > .8 ? light : value > .42 ? mint : accent;
      if (renderer === "dither" || pitch < 2.2) {
        const unit = pitch / 3;
        for (let j = 0; j < 4; j++) for (let k = 0; k < 3; k++) {
          if (value * 16 > threshold[j * 4 + k]) ctx.fillRect(px + k * unit, py + j * unit, unit, unit);
        }
      } else {
        const slip = renderer === "glitch" && (y + Math.floor(clock * 5)) % 17 === 0 ? pitch * 1.5 : 0;
        ctx.fillText(ramp[Math.min(ramp.length - 1, 1 + Math.floor(value * (ramp.length - 1)))], px + slip, py);
      }
    }
  }

  function paint() {
    if (!ctx || !width || !height || document.hidden) return;
    ctx.save();
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, width, height);
    const radius = Math.min(width * .25, height * .295);
    const cx = width / 2, cy = height * .326;
    // Dotted axes echo the homepage XY scope without placing labels over the knot.
    ctx.fillStyle = mint;
    ctx.globalAlpha = .24;
    for (let x = cx % 7; x < width; x += 7) ctx.fillRect(Math.floor(x), Math.floor(cy), 1, 2);
    for (let y = cy % 7; y < 2 * cy; y += 7) ctx.fillRect(Math.floor(cx), Math.floor(y), 2, 1);
    for (const star of dust) {
      ctx.globalAlpha = .13 + .48 * star.bright;
      ctx.fillStyle = star.bright > .9 ? light : mint;
      const size = star.bright > .95 ? 2 : 1;
      ctx.fillRect(star.x * width, star.y * height, size, size);
    }
    if (!faded) {
      for (let i = 0; i < dust.length; i++) {
        const star = dust[i];
        const a = star.x * turn + rotation * (1 + star.y);
        const r = (1.02 + .5 * star.y) * radius;
        ctx.globalAlpha = star.bright * (.35 + .45 * energy);
        ctx.fillStyle = i % 3 ? mint : accent;
        const s = 1 + star.bright * (playing ? 1.6 : .8);
        ctx.fillRect(cx + r * Math.cos(a) * 1.34, cy + r * Math.sin(a) * .53, s, s);
      }
    }
    sculpture(cx, cy, radius);
    landscape();
    ctx.restore();
  }

  function resize() {
    if (!ctx) return;
    const bounds = canvas.getBoundingClientRect();
    width = bounds.width;
    height = bounds.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.65);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    paint();
  }

  function paused() {
    return document.hidden || motion.matches || stale || (faded && !swell && !terrain.some(row => row.machine != null || row.server != null || row.mac != null));
  }

  function step(now) {
    frame = 0;
    if (paused()) return;
    const night = document.body.dataset.light === "night";
    const interval = night ? 82 : 40;
    if (!previousFrame || now - previousFrame >= interval) {
      const dt = previousFrame ? Math.min(.14, (now - previousFrame) / 1000) * (night ? .5 : 1) : 0;
      clock += dt;
      // Change simulated time independently of the knot and render cadence.
      // Ease into a load spike, then let the existing waves settle as it ends.
      pace += (swell - pace) * (1 - Math.exp(-dt * 1.4));
      advanceWater(dt * (.4 + 1.05 * pace));
      const target = faded ? 0 : .075 + .14 * energy + .055 * Math.min(6, reading.active ?? 0);
      speed += (target - speed) * (1 - Math.exp(-dt * 1.5));
      rotation += dt * speed;
      previousFrame = now;
      paint();
    }
    frame = requestAnimationFrame(step);
  }

  function syncMotion() {
    if (!ctx) return;
    if (paused()) {
      cancelAnimationFrame(frame);
      frame = 0;
      previousFrame = 0;
      paint();
    } else if (!frame) {
      frame = requestAnimationFrame(step);
    }
  }

  window.addEventListener("storage", (event) => {
    if (event.key === preferenceKey || event.key === null) usePreference();
  });
  document.addEventListener("visibilitychange", syncMotion);
  motion.addEventListener("change", syncMotion);
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  usePreference();
  resize();
  syncMotion();
  return { update, setPlayback };
}
