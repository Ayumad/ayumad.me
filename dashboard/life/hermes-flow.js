function createHermesFlow(canvas, wall) {
  const ctx = canvas.getContext("2d");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const preferenceKey = "ayumad-renderer";
  const turn = Math.PI * 2;
  // Theme colors are re-read when the page switches between dark and light.
  let mint, accent, light, amber, ink, fine, mono;
  function readPalette() {
    const styles = getComputedStyle(canvas);
    const token = name => styles.getPropertyValue(name).trim();
    mint = token("--cyan");
    accent = token("--violet");
    light = token("--text");
    amber = token("--warn");
    ink = token("--surface");
    fine = token("--fine");
    mono = token("--mono");
  }
  readPalette();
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
    const run = runs[0];
    const job = jobName(run?.job);
    const surface = run?.kind === "chat" ? jobName(run.surface) : "";
    const runningJob = job ? [job, surface].filter(Boolean).join(" · ") + (runs.length > 1 ? ` +${runs.length - 1} more` : "") : "";
    const flagged = !data.public && Array.isArray(data.hermes?.cron_failing) ? data.hermes.cron_failing[0]?.name : null;
    reading = { active, failing, flagged: jobName(flagged), runningJob };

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
      : state === "working" ? reading.runningJob : "";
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

  // Phosphor trace: the last 15 minutes run left to right, newest at the
  // right edge. Height and thickness follow recorded load, the echo band
  // follows running jobs, and the wave simulation ripples the surface.
  const bayer = [
    0, 48, 12, 60, 3, 51, 15, 63,
    32, 16, 44, 28, 35, 19, 47, 31,
    8, 56, 4, 52, 11, 59, 7, 55,
    40, 24, 36, 20, 43, 27, 39, 23,
    2, 50, 14, 62, 1, 49, 13, 61,
    34, 18, 46, 30, 33, 17, 45, 29,
    10, 58, 6, 54, 9, 57, 5, 53,
    42, 26, 38, 22, 41, 25, 37, 21,
  ];
  const ramp = " .:-=+*#%@";
  const tiers = [[.44, .85, .57], [.2, .49, .4], [0, .21, .4]];
  const known = row => row.mac != null || row.server != null || row.machine != null || row.active != null || row.presence > 0;
  let shade = null;
  let profile = [];

  // Readout text sits over the field. Thin the dots behind it so the text
  // stays legible without a background block.
  function measureShade() {
    const copy = canvas.parentElement?.querySelector(".hermes-context");
    const field = canvas.getBoundingClientRect();
    const box = copy?.getBoundingClientRect();
    shade = box && box.width > 2 && getComputedStyle(copy).visibility !== "hidden"
      ? { x: box.right - field.left + 12, y: box.bottom - field.top + 10 } : null;
  }

  function columnProfile(count, cell) {
    const offset = !wall || motion.matches || stale ? 0 : clamp((Date.now() - bucketStart) / stripMs);
    // Smooth across neighbouring 20-second strips so the trace reads as one
    // continuous line instead of steps.
    const kernel = [1, 3, 4, 3, 1];
    const smooth = terrain.map((_, j) => {
      let sum = 0, weight = 0;
      kernel.forEach((k, i) => {
        const row = terrain[j + i - 2];
        if (!row) return;
        sum += k * (row.intensity ?? 0);
        weight += k;
      });
      return weight ? sum / weight : 0;
    });
    const columns = [];
    for (let c = 0; c < count; c++) {
      const x = (c + .5) * cell / width;
      const t = Math.min(stripCount - 1, Math.max(0, (1 - x) * (stripCount - 1) + offset));
      const j = Math.floor(t), f = t - j, g = f * f * (3 - 2 * f);
      const next = Math.min(stripCount - 1, j + 1);
      const a = terrain[j] ?? {}, b = terrain[next] ?? {};
      columns.push({
        x,
        level: (1 - g) * (smooth[j] ?? 0) + g * (smooth[next] ?? 0),
        seen: known(a) || known(b),
        warn: Boolean(a.warning || b.warning),
        jobs: clamp(((1 - g) * (a.active ?? 0) + g * (b.active ?? 0)) / 4),
      });
    }
    return columns;
  }

  function field() {
    const cell = width < 450 ? 3.6 : renderer === "ascii" ? 7 : 4.5;
    const cols = Math.ceil(width / cell);
    const rows = Math.ceil(height / cell);
    profile = columnProfile(cols, cell);
    const drift = rotation * 3.2;
    const failing = !faded && reading.failing > 0;
    const glyphs = renderer === "ascii";
    if (glyphs) {
      ctx.font = "600 " + Math.round(cell * 1.45) + "px " + mono;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
    }
    for (let c = 0; c < cols; c++) {
      const { x, level, seen, warn, jobs } = profile[c];
      const sx = Math.min(columns - 1, Math.floor(x * columns));
      const base = .9 - .52 * level + .035 * Math.sin(x * 6.6 - clock * .31);
      const spread = 7.8 - 3 * level;
      const envelope = (seen ? .78 + .3 * level : .46) * (.62 + .38 * x);
      const echoGain = .1 + .2 * jobs + (playing ? .07 : 0);
      for (let r = 0; r < rows; r++) {
        const y = (r + .5) * cell / height;
        const sy = Math.min(stripCount - 1, Math.floor(y * stripCount));
        const ripple = Math.tanh(surface[sy * columns + sx] * 1.3);
        const spine = base + .045 * ripple;
        const distance = (y - spine) * spread;
        const band = Math.exp(-distance * distance * .36);
        const ridges = .42 + .58 * (.5 + .5 * Math.sin(x * 26 + y * 27 - drift)) ** 2;
        const echo = Math.exp(-((distance - 1.6) ** 2) * 1.25) * echoGain * (.6 + .4 * Math.sin(x * 11 + clock * .22) ** 2);
        const floor = y > spine ? .2 * level * (1 - (y - spine) / Math.max(.05, 1 - spine)) : 0;
        let signal = band * envelope * (ridges + .3 * Math.abs(ripple)) + .3 * band ** 4 + echo + floor
          - (bayer[(r % 8) * 8 + (c % 8)] + .5) / 64;
        if (shade && c * cell < shade.x && r * cell < shade.y) signal -= .32;
        if (r * cell > height - 20) signal -= .3;
        if (signal <= 0) continue;
        const [, alpha, size] = tiers.find(([floorValue]) => signal > floorValue);
        ctx.globalAlpha = faded ? alpha * .38 : alpha;
        ctx.fillStyle = warn || (failing && x > .8 && band > .3) ? amber
          : signal > .44 && x > .94 ? light : signal <= .2 && x < .35 ? accent : mint;
        const slip = renderer === "glitch" && (r + Math.floor(clock * 5)) % 23 === 0 ? cell * 2 : 0;
        if (glyphs) {
          ctx.fillText(ramp[Math.min(ramp.length - 1, 1 + Math.floor(signal * 1.6 * (ramp.length - 1)))], c * cell + cell / 2 + slip, r * cell + cell / 2);
        } else {
          const side = cell * size;
          ctx.fillRect(c * cell + slip, r * cell, side, side);
        }
      }
    }
  }

  function chrome() {
    // 40px hairline grid, matching the journal card.
    ctx.globalAlpha = 1;
    ctx.fillStyle = fine;
    for (let x = 0; x < width; x += 40) ctx.fillRect(Math.floor(x), 0, 1, height);
    for (let y = 0; y < height; y += 40) ctx.fillRect(0, Math.floor(y), width, 1);
  }

  function axis() {
    // Five-minute ticks along the floor and a dotted cursor at the newest sample.
    ctx.fillStyle = mint;
    ctx.globalAlpha = .55;
    for (const at of [1 / 3, 2 / 3]) ctx.fillRect(Math.floor(at * width), height - 7, 1, 7);
    ctx.globalAlpha = faded ? .2 : .45;
    for (let y = height - 3; y > 0; y -= 6) ctx.fillRect(width - 2, y, 1, 2);
    const head = profile.at(-1);
    if (head && !faded) {
      const y = (.9 - .52 * head.level) * height;
      ctx.globalAlpha = .9;
      ctx.fillStyle = reading.failing > 0 ? amber : light;
      ctx.fillRect(width - 6, y - 2, 4, 4);
    }
  }

  function paint() {
    if (!ctx || !width || !height || document.hidden) return;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink;
    ctx.fillRect(0, 0, width, height);
    chrome();
    field();
    axis();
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
    measureShade();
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
  const readout = canvas.parentElement?.querySelector(".hermes-context");
  if (readout) new ResizeObserver(() => { measureShade(); paint(); }).observe(readout);
  new MutationObserver(() => { readPalette(); paint(); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  usePreference();
  resize();
  syncMotion();
  return { update, setPlayback };
}
