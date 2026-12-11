function createHermesFlow(canvas) {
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
  const slots = [0, .5, .25, .75, .125, .625].map(offset => offset * turn);
  const runSlots = new Map();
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
  const glyphs = [".", ":", "+", "*"];
  const threshold = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  let seed = 61779;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const circle = Array.from({ length: 144 }, (_, i) => ({
    x: Math.cos(i * turn / 144), y: Math.sin(i * turn / 144),
  }));
  const bands = Array.from({ length: 36 }, (_, index) => {
    const t = index / 35;
    const r = 1.12 + t * 2.57;
    const color = index % 9 === 0 ? light : index % 6 < 2 || t > .78 ? accent : mint;
    const points = Array.from({ length: 140 }, () => {
      const angle = turn * random();
      const spread = random() ** 4;
      return {
        x: Math.cos(angle), y: Math.sin(angle),
        jitter: (random() - .5) * (.025 + spread * .45),
        haze: (random() - .5) * (.05 + spread * .8),
        brightness: .3 + .7 * random(), size: .7 + random() * 1.14,
      };
    });
    return { points, color, r, dx: Math.cos(r * 5), dy: Math.sin(r * 5),
      weight: 1 - t * .45, speed: .74 / (r ** 1.5) };
  });
  const dust = Array.from({ length: 390 }, () => ({ x: random(), y: random(), bright: random() }));
  const soft = styles.getPropertyValue("--soft").trim();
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
  let releases = [];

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
    const capacity = Math.min(slots.length, Math.floor(active ?? running.length));
    const ids = [...new Set(running.map((run) => "run:" + run.run_id))].slice(0, capacity);
    for (let index = ids.length; index < capacity; index += 1) ids.push("count:" + index);
    for (const id of runSlots.keys()) {
      if (!ids.includes(id)) runSlots.delete(id);
    }
    for (const id of ids) {
      if (!runSlots.has(id)) {
        const occupied = [...runSlots.values()];
        runSlots.set(id, slots.findIndex((_, index) => !occupied.includes(index)));
      }
    }
    const flagged = !data.public && Array.isArray(data.hermes?.cron_failing) ? data.hermes.cron_failing[0]?.name : null;
    reading = { active, failing, flagged: jobName(flagged), runningJob: jobName(running[0]?.job) };

    if (!Number.isFinite(receivedAt) || receivedAt <= sourceTime) return;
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
        releases.push(clock);
      }
    }
    releases = releases.slice(-3);
    sourceTime = receivedAt;
  }

  function update(data, { active, failing, stale: delayed, unavailable }) {
    if (Boolean(data.public) !== publicView) {
      publicView = Boolean(data.public);
      sourceTime = -Infinity;
      reading = {};
      lastResult = null;
      runSlots.clear();
      seen.clear();
      releases = [];
    }
    stale = delayed;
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
    syncMotion();
    const sampledAt = counts.length && Number.isFinite(sourceTime) ? sourceTime : null;
    return { state, headline: headlines[state], counts: counts.join(" · "), detail, lastResult, sampledAt };
  }

  // Bend the far and near edges away from the central readout.
  function project(x, depth) {
    return depth * (.30 + .88 / (1 + x * x * .69));
  }

  function point(x, y, size, alpha) {
    ctx.globalAlpha = alpha;
    if (renderer === "ascii") {
      if (alpha > .28) ctx.fillText(glyphs[Math.min(3, Math.floor(alpha * 4))], x, y);
    } else if (renderer === "dither") {
      const col = Math.round(x / 3);
      const row = Math.round(y / 3);
      if (alpha > (threshold[(row & 3) * 4 + (col & 3)] + .5) / 16) ctx.fillRect(col * 3, row * 3, 2, 2);
    } else {
      if (renderer === "glitch" && (Math.floor(y / 12) + Math.floor(clock * 6)) % 13 === 0) {
        x += Math.sin(clock * 5) * width * .018;
      }
      ctx.fillRect(x, y, size, size);
    }
  }

  function strand(x, depth, r, swell) {
    return project(x, depth) * (1 + (r - 1) * .205)
      + .095 * x * swell + .075 * (depth * depth * 2 - 1);
  }

  function drawSheets(radius, working) {
    // Each strand shares one orbital speed. Rotate its unit vectors once per
    // frame, and use a travelling density wave to reveal the spiral structure.
    const compact = radius < 62 || renderer === "ascii";
    for (const band of bands) {
      const phase = clock * band.speed;
      const cos = Math.cos(phase);
      const sin = Math.sin(phase);
      const swell = Math.sin(clock * .53 + band.r * 4);
      // Trace the streamline with a brighter leading segment. No history
      // buffer is needed, so the tail length is independent of frame rate.
      if (renderer !== "ascii" && renderer !== "dither") {
        ctx.strokeStyle = band.color;
        ctx.lineWidth = .85;
        const lead = phase + band.r * 1.6;
        const leadCos = Math.cos(lead);
        const leadSin = Math.sin(lead);
        ctx.beginPath();
        for (let i = 0; i <= circle.length; i++) {
          const unit = circle[i % circle.length];
          const u = unit.x * leadCos - unit.y * leadSin;
          const v = unit.x * leadSin + unit.y * leadCos;
          const r = band.r + .09 * (2 * u * v * swell + u);
          const x = u * r;
          const y = strand(x, v, r, swell);
          ctx.lineTo(x * radius, y * radius);
          if (i === 30 || i === circle.length) {
            ctx.globalAlpha = band.weight * (i === 30 ? .7 : .23);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(x * radius, y * radius);
          }
        }
      }
      ctx.fillStyle = band.color;
      for (let i = 0; i < band.points.length; i += compact ? 2 : 1) {
        const p = band.points[i];
        const u = p.x * cos - p.y * sin;
        const v = p.x * sin + p.y * cos;
        const r = band.r + p.jitter + .09 * (2 * u * v * swell + u);
        const x = u * r;
        const y = strand(x, v, r, swell) + p.haze;
        const density = .88 + .32 * (u * band.dx + v * band.dy);
        const alpha = band.weight * p.brightness * density;
        point(x * radius, y * radius, p.size, Math.min(1, alpha * (working ? 1.38 : 1.08)));
      }
    }
  }

  function drawCore(radius, working, warning) {
    const color = warning ? amber : mint;
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, turn);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = color;
    for (let i = 0; i < 180; i++) {
      const a = turn * i / 180;
      const pulse = .5 + .5 * Math.cos(a * 3 - clock * .9);
      const length = (2 + 6 * pulse + (i % 15 === 0 ? 6 : 0)) * Math.min(1, radius / 80);
      ctx.globalAlpha = .25 + .65 * pulse;
      ctx.fillRect(0, -radius - 2, 1, -length);
      ctx.rotate(turn / 180);
    }
    ctx.globalAlpha = 1;
    // A quiet four-point star opens into a spinning eight-point burst.
    // Flagged jobs replace it with a hollow warning triangle.
    ctx.beginPath();
    if (warning) {
      ctx.moveTo(0, -radius * .67);
      ctx.lineTo(radius * .61, radius * .44);
      ctx.lineTo(-radius * .61, radius * .44);
      ctx.closePath();
      ctx.lineWidth = radius * .12;
      ctx.stroke();
    } else {
      const rays = working ? 8 : 4;
      const span = radius * (working ? .72 : .49) * (1 + .11 * Math.sin(clock * (working ? 2.4 : 1)));
      ctx.save();
      if (working) ctx.rotate(clock * .38);
      for (let i = 0; i < rays; i++) {
        ctx.lineTo(0, -span * (working && i % 2 ? .72 : 1));
        ctx.rotate(turn / (2 * rays));
        ctx.lineTo(0, -span * .32);
        ctx.rotate(turn / (2 * rays));
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  // Bit masks for the mini, server, workstation and player, in column order.
  const icons = [
    [0, 0, 0x1fc, 0x3fe, 0x7ff, 0x7ff, 0x401, 0x405, 0x7ff, 0, 0],
    [0x7ff, 0x401, 0x575, 0x401, 0x7ff, 0, 0x7ff, 0x401, 0x575, 0x401, 0x7ff],
    [0x7ff, 0x401, 0x401, 0x401, 0x401, 0x401, 0x401, 0x7ff, 0x70, 0x70, 0x1fc],
    [0x030, 0x038, 0x03c, 0x036, 0x032, 0x030, 0x030, 0x0f0, 0x1f0, 0x1f0, 0x0e0],
  ];
  let nodes = [];
  function setNodes(next) {
    nodes = next;
    if (faded || motion.matches) syncMotion();
  }

  function drawNode(node, index, radius) {
    const side = index < 2 ? -1 : 1;
    const row = index % 2 ? 1 : -1;
    const x = side * width * .38;
    const y = row * height * .345;
    const size = Math.min(width * .071, height * .115);
    const level = Math.min(1, Math.max(0, node.level ?? 0));
    const warning = !stale && node.warning;
    const missing = stale || (node.level == null && !warning);
    const color = warning ? amber : index === 3 ? accent : mint;
    ctx.save();
    if (!missing) {
      // A fixed path anchors each device. Brighter, denser packets indicate
      // higher load; the player only sends packets during actual playback.
      const packets = level > 0 ? 1 + Math.floor(level * 4) : 0;
      const speed = .25 + level * .5;
      ctx.fillStyle = color;
      for (let i = 0; i < 90; i++) {
        const t = i / 90;
        const packet = (t * packets + clock * speed * packets) % 1;
        const intensity = packets ? Math.max(0, 1 - packet * 5) : 0;
        const px = side * radius + (x - side * radius) * t;
        const py = y * (1 - (1 - t) ** 3);
        ctx.globalAlpha = .44 + intensity * .56;
        const dot = Math.min(2.2, size * .11) + intensity * 4;
        ctx.fillRect(px, py, dot, dot);
      }
    }
    ctx.translate(x, y);
    ctx.fillStyle = ink;
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(0, 0, size, 0, turn);
    ctx.fill();
    ctx.strokeStyle = missing ? soft : color;
    ctx.globalAlpha = missing ? .55 : .35;
    ctx.lineWidth = 1.5;
    if (missing) ctx.setLineDash([3, 6]);
    ctx.stroke();
    ctx.fillStyle = missing ? soft : index === 3 && level ? light : color;
    ctx.globalAlpha = missing ? .44 : level || warning ? 1 : .7;
    const pixel = size / 8.5;
    icons[index].forEach((bits, j) => {
      for (let i = 0; i < 11; i++) {
        if (bits & (1 << (10 - i))) ctx.fillRect((i - 5.5) * pixel, (j - 5.5) * pixel, pixel + .2, pixel + .2);
      }
    });
    if (!missing && (level || warning)) {
      ctx.globalAlpha = 1;
      ctx.lineWidth = Math.max(2, size * .09);
      ctx.beginPath();
      ctx.arc(0, 0, size, -turn / 4, turn * ((warning ? 1 : level) - .25));
      ctx.stroke();
      if (warning) {
        ctx.rotate(Math.PI / 4);
        ctx.strokeRect(-size * .85, -size * .85, size * 1.7, size * 1.7);
      }
    }
    ctx.restore();
  }

  function drawRuns(radius) {
    for (const slot of runSlots.values()) {
      const phase = clock * .68 + slots[slot];
      // The track is outside the rim so even a single worker stays visible.
      const r = radius * 1.19;
      ctx.fillStyle = light;
      for (let j = 32; j >= 0; j--) {
        const a = phase - j * .016;
        const x = r * Math.cos(a);
        const y = r * .91 * Math.sin(a);
        if (j) {
          ctx.globalAlpha = (1 - j / 33) * .82;
          ctx.fillRect(x - 1, y - 1, 2, 2);
        } else {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.translate(x, y);
          ctx.rotate(Math.PI / 4);
          const size = Math.min(8, radius * .11);
          ctx.fillRect(-size, -size, size * 2, size * 2);
          ctx.strokeStyle = ink;
          ctx.lineWidth = 1;
          ctx.strokeRect(-size, -size, size * 2, size * 2);
          ctx.restore();
        }
      }
    }
  }

  function paint() {
    if (!ctx || !width || !height || document.hidden) return;
    const working = reading.active > 0;
    const warning = reading.failing > 0;
    const radius = Math.min(width * .129, height * .21);
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    ctx.fillStyle = mint;
    for (const star of dust) {
      ctx.globalAlpha = star.bright * .38;
      const size = star.bright > .97 ? 1.6 : .85;
      ctx.fillRect(star.x * width, star.y * height, size, size);
    }
    ctx.translate(width / 2, height / 2);
    if (!faded) {
      ctx.save();
      ctx.rotate(-.27 + .045 * Math.sin(clock * .27));
      ctx.font = (radius < 62 ? "6px " : "8px ") + mono;
      drawSheets(radius, working);
      ctx.restore();
      drawCore(radius * .89, working, warning);
      if (working) drawRuns(radius);
      releases = releases.filter(born => clock - born < 2);
      for (const born of releases) {
        const age = (clock - born) / 2;
        ctx.globalAlpha = .85 * (1 - age) ** 2;
        ctx.strokeStyle = light;
        ctx.beginPath();
        ctx.arc(0, 0, radius * (1 + age * 1.7), 0, turn);
        ctx.stroke();
      }
    } else {
      ctx.globalAlpha = .55;
      ctx.strokeStyle = mint;
      ctx.setLineDash([3, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, turn);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillRect(-radius * .22, -1, radius * .44, 2);
    }
    ctx.setLineDash([]);
    nodes.forEach((node, index) => drawNode(node, index, radius));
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
    return document.hidden || motion.matches || stale || (faded && !nodes.some(node => node.level > 0));
  }

  function step(now) {
    frame = 0;
    if (paused()) return;
    const night = document.body.dataset.light === "night";
    const interval = night ? 82 : reading.active || releases.length ? 40 : 64;
    if (!previousFrame || now - previousFrame >= interval) {
      if (previousFrame) clock += Math.min(.14, (now - previousFrame) / 1000) * (night ? .5 : 1);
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
      releases = [];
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
  return { update, setNodes };
}
