(() => {
  "use strict";

  const LA = "America/Los_Angeles";
  const IS_WALL = location.pathname.endsWith(".html") || location.protocol === "file:";
  if (!IS_WALL) {
    const system = matchMedia("(prefers-color-scheme: dark)");
    let theme;
    try { theme = localStorage.getItem("ayumad-theme"); } catch { /* Follow the system. */ }
    document.documentElement.dataset.theme = theme === "light" || theme === "dark"
      ? theme : system.matches ? "dark" : "light";
  }
  const DATA_POLL_MS = IS_WALL ? 10000 : 30000;
  const VM_SAMPLE_MAX_AGE_MS = 120000;
  const PVE_VM_SAMPLE_MAX_AGE_MS = 480000;
  const PVE_JOB_MAX_AGE_MS = 360000;
  const SPOTIFY_URL = IS_WALL ? "./spotify-playback.json" : "/api/spotify";
  const SPOTIFY_POLL_MS = 60000;
  const SPOTIFY_WALL_MAX_AGE_MS = 150000;
  const DASH = "—";
  const agentNames = { hermes: "Hermes", t3: "T3 Code", claude: "Claude", codex: "Codex", agy: "Antigravity", opencode: "OpenCode" };
  const engineNames = { codex: "Codex", claude: "Claude", opencode: "OpenCode", agy: "AGY" };
  const allowanceProviders = new Map(Object.entries({
    ...engineNames, agy: "Antigravity", anthropic: "Anthropic", openai: "OpenAI",
    openrouter: "OpenRouter", deepseek: "DeepSeek", google: "Google", unknown: "Provider unknown",
  }));
  const allowanceDurations = { session: 300, weekly: 10080 };
  const allowanceStaleMs = 2 * 3600000;
  const $ = (id) => document.getElementById(id);
  const list = (value) => Array.isArray(value) ? value.filter(Boolean) : [];
  const count = (...values) => values.find((value) => Number.isFinite(value) && value >= 0);
  const metric = (value, label) => value === undefined ? DASH : `${value} ${label}`;
  const dateKey = (value) => String(value ?? "").match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
  const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
  const dateFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: LA, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const dayFormat = new Intl.DateTimeFormat("en-US", {
    timeZone: LA, weekday: "long", month: "short", day: "numeric",
  });
  const timeFormat = new Intl.DateTimeFormat("en-US", { timeZone: LA, hour: "numeric", minute: "2-digit" });
  const receiptFormat = new Intl.DateTimeFormat("en-US", {
    timeZone: LA, month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const dateTag = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" });

  const state = { data: null, pending: false, source: "", failed: false, stale: false, weather: null, weatherFailed: false };
  const listening = { playback: null, pending: false, failed: false, nextPollAt: 0 };
  const machines = createActiveMachine($("machine-panel"), {
    wall: IS_WALL, getJSON, setText, ageText, onFeed: () => { renderSpotify(); renderHermes(state.data ?? {}, model(state.data ?? {})); },
  });
  const clockDate = (now = new Date()) => {
    const parts = Object.fromEntries(dateFormat.formatToParts(now).map(({ type, value }) => [type, value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const utcDate = (key) => new Date(`${key}T12:00:00Z`);
  const formatDate = (value) => dateKey(value) && Number.isFinite(+utcDate(dateKey(value)))
    ? dateTag.format(utcDate(dateKey(value))) : DASH;
  const formatWeekday = (key) => key && Number.isFinite(+utcDate(key)) ? weekday.format(utcDate(key)) : DASH;
  const isWeekend = (key) => ["FRI", "SAT", "SUN"].includes(formatWeekday(key).toUpperCase());

  function setText(node, value) {
    const text = String(value ?? DASH);
    if (node.textContent !== text) node.textContent = text;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function timeInfo(now = new Date()) {
    const parts = Object.fromEntries(timeFormat.formatToParts(now).map(({ type, value }) => [type, value]));
    const minute = (Number(parts.hour) % 12) * 60 + Number(parts.minute) + (parts.dayPeriod === "PM" ? 720 : 0);
    return { minute, second: now.getSeconds(), face: `${parts.hour}:${parts.minute}`, period: parts.dayPeriod };
  }

  function parseTime(value) {
    const parts = String(value ?? "").match(/^(1[0-2]|0?[1-9]):([0-5]\d)\s*([AP])M$/i);
    return parts ? (Number(parts[1]) % 12) * 60 + Number(parts[2]) + (parts[3].toUpperCase() === "P" ? 720 : 0) : null;
  }

  function formatTime(minutes) {
    const value = Math.floor(minutes) % 1440;
    return `${Math.floor(value / 60) % 12 || 12}:${String(value % 60).padStart(2, "0")} ${value >= 720 ? "PM" : "AM"}`;
  }

  function relativeDays(value, today) {
    const key = dateKey(value);
    return key ? (+utcDate(key) - +utcDate(today)) / 86400000 : NaN;
  }

  function clean(value) {
    return String(value ?? "").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
  }

  function shorten(value, max) {
    const text = clean(value);
    if (!text) return DASH;
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const space = cut.lastIndexOf(" ");
    return `${(space > max * 0.55 ? cut.slice(0, space) : cut).trimEnd()}…`;
  }

  const withoutAside = (value) => clean(value).replace(/\s*\([^)]*\)/g, "").trim();
  const courseOf = (value) => String(value ?? "").match(/\b(CMPE|CS|MATH|PHYS|POLS|ENGR|EE|ME|BIOL|CHEM)\s*-?\s*(\d{2,3})\b/i)?.slice(1).join(" ").toUpperCase();
  const projectOf = (value) => clean(value).match(/\bproject\s+\d+\b/i)?.[0].toLowerCase();
  const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const titleDeadline = /\b(?:due|by)\s+(?:(today|tonight)\b[ ,]*|(?:\w+\s+)?([a-z]{3})[a-z]*\s+(\d{1,2})(?:,?\s+(\d{4}))?\b[ ,]*)?(\d{1,2}:\d{2}\s*[AP]M)\b/i;

  function deadlineOf(item, today, minute, snapshotDay) {
    const fieldDate = dateKey(item.due);
    const stamp = /T.*(?:Z|[+-]\d\d:\d\d)$/i.test(item.due) ? new Date(item.due) : null;
    const timed = stamp && Number.isFinite(+stamp);
    let day = timed ? clockDate(stamp) : fieldDate;
    let time = timed ? timeInfo(stamp).minute : null;
    const explicit = String(item.title ?? "").match(titleDeadline);
    if (explicit) {
      const [, relative, month, date, year, clock] = explicit;
      const matchTime = parseTime(clock);
      const monthIndex = months.indexOf(month?.toLowerCase());
      let matchDay = relative ? snapshotDay || day : day;
      if (monthIndex >= 0) {
        // Use the due field to anchor abbreviated dates around New Year's.
        const anchor = day || today;
        const anchorYear = Number(anchor.slice(0, 4));
        const years = year ? [Number(year)] : [anchorYear, anchorYear - 1, anchorYear + 1];
        const suffix = `-${String(monthIndex + 1).padStart(2, "0")}-${date.padStart(2, "0")}`;
        matchDay = years.map((value) => `${value}${suffix}`)
          .filter((key) => Number.isFinite(+utcDate(key)) && utcDate(key).toISOString().startsWith(key))
          .sort((a, b) => Math.abs(relativeDays(a, anchor)) - Math.abs(relativeDays(b, anchor)))[0];
      }
      if (matchDay && matchTime !== null) {
        day = matchDay;
        time = matchTime;
      }
    }
    const overdue = day ? day < today || (day === today && time !== null && minute >= time) : item.overdue === true;
    const imminent = day === today && !overdue;
    const tonight = imminent && time !== null && time >= 1080;
    return { day, time, overdue, imminent, tonight, label: overdue ? "Overdue" : tonight ? "Due tonight" : imminent ? "Due today" : null };
  }

  function taskSchedule(data, today, minute) {
    const reported = count(data.tasks?.overdue, data.now?.overdue_tasks);
    if (data.public || data.errors?.tasks) return { tasks: [], overdue: reported, tonight: 0 };
    const snapshot = new Date(data.generated_at ?? NaN);
    const snapshotDay = Number.isFinite(+snapshot) ? clockDate(snapshot) : "";
    const tasks = list(data.tasks?.items).filter(item => !Number.isFinite(Date.parse(item.completed_at))).map((item) => ({ item, ...deadlineOf(item, today, minute, snapshotDay) }));
    // Replace only the flags for tasks included in this snapshot's item list.
    const flagged = tasks.filter(({ item }) => item.overdue === true).length;
    const verified = tasks.filter(({ overdue }) => overdue).length;
    const overdue = reported === undefined ? verified || undefined : Math.max(0, reported - flagged) + verified;
    return { tasks, overdue, tonight: tasks.filter(({ tonight }) => tonight).length };
  }
  const datedFirst = (a, b) => (dateKey(a.due) || "9999-12-31").localeCompare(dateKey(b.due) || "9999-12-31");
  const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const calLabel = (cal) => {
    if (/canvas/i.test(cal)) return "Canvas";
    if (/class/i.test(cal)) return "Class";
    if (String(cal ?? "").includes("@")) return /sjsu|school/i.test(cal) ? "School" : "Personal";
    return cal || "Calendar";
  };
  const isSchoolEvent = (item) => {
    const cal = calLabel(item.cal);
    return cal === "Canvas" || cal === "Class" || !!courseOf(item.summary)
      || /^(Term Project|Chapter \d|SJSU Title IX|PART FIVE)/i.test(clean(item.summary));
  };

  function taskCopy(item, omitSubject = false) {
    const title = withoutAside(item.title).replace(titleDeadline, "").replace(/[\s,·—-]+$/, "");
    const separator = title.indexOf(": ");
    const action = separator > -1 ? title.slice(separator + 2) : title;
    const [primary, followup] = action.split(/, then\s/i, 2);
    const shortAction = primary.split(/\s+[—+]\s+/)[0]
      .replace(/\b(website|app) for (?:looking through|browsing|viewing) (?:my |the )?(.+)$/i, "$2 $1");
    if (omitSubject && separator > -1) {
      const second = followup && followup.length <= 12 ? ` · ${sentence(followup)}` : "";
      const compact = shortAction.replace(/\bthe (\d+ )?(teammates['’]) full names\b/i, "$1$2 names");
      return `${sentence(second ? compact.replace(/\s+to the title page$/i, "") : compact)}${second}`;
    }
    return (separator > -1 ? `${title.slice(0, separator)} · ${shortAction}` : shortAction) || DASH;
  }

  function schoolCopy(item) {
    const title = withoutAside(item.title).replace(/^Term Project:\s*/i, "").split(/\s+and\s+|\s+-\s+|\s*[-–]\s*Requires\b/i)[0];
    return title ? [item.course, title].filter(Boolean).join(" · ") : DASH;
  }

  function duration(minutes) {
    const hours = Math.floor(minutes / 60);
    return hours ? [hours + "h", minutes % 60 ? minutes % 60 + "m" : ""].filter(Boolean).join(" ") : minutes + "m";
  }

  // Only use dated entries when looking ahead. Calendar times are Pacific.
  function renderBrief(data, agenda, tasks, today, minute) {
    const brief = $("brief-time").parentElement;
    const alert = $("urgency");
    brief.hidden = alert.hidden = true;
    setText($("brief-time"), "");
    setText($("brief-title"), "");
    setText(alert, "");
    if (!state.data || data.public) return;
    if (state.stale) {
      brief.hidden = false;
      setText($("brief-time"), "Delayed");
      setText($("brief-title"), "Showing last known readings");
      return;
    }
    const urgent = tasks.tasks.filter(task => task.imminent && task.time !== null)
      .sort((a, b) => a.time - b.time)[0];
    const overdue = isWeekend(today)
      ? tasks.tasks.filter(task => task.overdue).length
      : tasks.overdue;
    if (!data.errors?.tasks && (overdue || urgent)) {
      alert.hidden = false;
      alert.dataset.tone = overdue ? "bad" : "warn";
      setText(alert, overdue ? overdue + " overdue" : "Due in " + duration(urgent.time - minute));
    }
    if (data.errors?.calendar) return;
    const next = agenda.find(({ start }) => start !== null && start > minute);
    if (next) {
      setText($("brief-time"), "In " + duration(next.start - minute));
      setText($("brief-title"), clean(next.item.summary) || formatTime(next.start));
    } else {
      const tomorrow = list(data.calendar?.week)
        .filter(item => relativeDays(item.sort, today) === 1 && (!isWeekend(dateKey(item.sort)) || !isSchoolEvent(item)))
        .sort((a, b) => (parseTime(a.time) ?? 1440) - (parseTime(b.time) ?? 1440))[0];
      if (!tomorrow) return;
      const start = parseTime(tomorrow.time);
      setText($("brief-time"), start === null ? "Tomorrow" : "Tomorrow " + formatTime(start));
      setText($("brief-title"), clean(tomorrow.summary) || DASH);
    }
    brief.hidden = false;
  }

  function focusFor(data, today, minute, tasks) {
    const phase = minute < 300 ? "Wind down" : minute < 540 ? "Morning setup" : minute < 720 ? "Class block"
      : minute < 1020 ? "Deep work" : minute < 1260 ? "Evening sprint" : "Wrap up";
    const publicView = !!data.public;
    const weekend = isWeekend(today);
    const candidates = [{
      kicker: "Likely", title: phase, detail: publicView ? "" : "No immediate commitments",
      tone: "soft", score: 10,
    }];
    if (publicView) return candidates[0];
    const { errors } = data;
    for (const item of list(errors?.calendar ? null : data.calendar?.events)) {
      if (dateKey(item.sort) !== today || (weekend && isSchoolEvent(item))) continue;
      const start = parseTime(item.time);
      if (start === null) continue;
      const reportedEnd = parseTime(item.end_time);
      const end = reportedEnd > start ? reportedEnd : start + 1;
      const label = calLabel(item.cal);
      const common = { hub: "calendar", title: shorten(item.summary, 56), item, tone: label === "Canvas" ? "violet" : "cyan" };
      if (start <= minute && minute < end) {
        candidates.push({
          ...common, kicker: "Now",
          detail: reportedEnd > start ? `Until ${formatTime(end)} · ${label}` : label,
          window: reportedEnd > start ? [start, end] : null, score: 120,
        });
      } else if (start > minute && start - minute <= 120) {
        const wait = start - minute;
        candidates.push({ ...common, kicker: "Next", detail: `In ${wait}m · ${label}`, window: [start - 120, start], score: wait <= 15 ? 115 : 85 - wait / 10 });
      }
    }

    for (const { item, day, time, overdue, tonight, label } of tasks) {
      if (!label || (weekend && item.list === "School")) continue;
      const title = withoutAside(item.title);
      const separator = title.indexOf(":");
      const due = time === null ? day && formatDate(day) : day === today ? formatTime(time) : `${formatDate(day)} at ${formatTime(time)}`;
      candidates.push({
        hub: "tasks", item, kicker: label,
        title: shorten(separator > 12 ? title.slice(0, separator) : title, 49),
        detail: [due && `Due ${due}`, item.list || "Task"].filter(Boolean).join(" · "),
        tone: overdue ? "bad" : "warn",
        window: day === today && time > 0 ? [0, time] : null,
        score: overdue ? (day && day < today ? 89 : 112)
          : time !== null && time - minute <= 60 ? 114 - (time - minute) / 60 : tonight ? 94 : 85,
      });
    }

    const now = Date.now();
    const snapshotAge = ageInSeconds(Date.parse(data.generated_at), now);
    const elapsed = Math.floor((snapshotAge ?? 0) / 60);
    for (const note of list(errors?.recent ? null : data.recent)) {
      if (!Number.isFinite(note.age_min) || note.age_min < 0) continue;
      const age = note.age_min + elapsed;
      if (age > 180) continue;
      const hub = /project/i.test(note.folder) ? "projects" : "vault";
      candidates.push({
        hub, item: note, kicker: "Working on", title: shorten(note.label, 44),
        detail: `Edited ${age}m ago · ${note.folder || "Vault"}`,
        tone: "cyan", score: age <= 20 ? 92 : age <= 60 ? 80 : 70,
      });
    }

    const sessions = agentSessions(data, now);
    const bestWork = sessions.map(work => ({ work, score: agentScore(work) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || b.work.stamp - a.work.stamp)[0];
    if (bestWork) {
      const { work, score } = bestWork;
      const { agent, title, surface, project, model, status, age } = work;
      const otherLive = sessions.filter(row => row !== work && row.status === "running").length;
      candidates.push({
        hub: "projects", work,
        title: shorten(title, 44),
        detail: [agent !== "t3" && surface !== agentNames[agent] && surface, project, model,
          status === "running" ? "running" : status === "waiting" ? "needs input" : ageText(Math.floor(age)),
          otherLive && `+${otherLive} live`].filter(Boolean).join(" · "),
        tone: "cyan", score,
      });
    }

    const next = weekend ? null : list(errors?.school ? null : data.school?.next).find((item) => relativeDays(item.due, today) >= 0);
    if (next) {
      candidates.push({
        hub: "school", item: next, kicker: "Due soon", title: shorten(next.title, 56),
        detail: `Due ${formatDate(next.due)}${next.course ? ` · ${next.course}` : ""}`,
        tone: "violet", score: relativeDays(next.due, today) <= 3 ? 65 : 50,
      });
    }

    return candidates.reduce((best, item) => item.score > best.score ? item : best);
  }

  function model(data) {
    const { now = {}, tasks, school, calendar, homelab, hermes, errors } = data;
    const events = count(calendar?.count, Array.isArray(calendar?.events) ? calendar.events.length : undefined);
    const open = count(tasks?.open, now?.open_tasks);
    const upcoming = count(school?.upcoming, now?.assignments_upcoming);
    const projects = count(now?.active_projects);
    const failing = errors?.cron_ledger ? undefined : count(hermes?.cron_failing_count, now?.jobs_failing);
    const up = count(now?.services_up, homelab?.services_up);
    const total = count(now?.services_total, homelab?.services_total);
    const mac = hermes?.host ?? {};
    const macCpu = count(mac.cpu_pct);
    const macMem = count(mac.mem_pct)
      ?? (Number.isFinite(mac.mem_used_gb) && Number.isFinite(mac.mem_total_gb) && mac.mem_total_gb > 0
        ? Math.round(mac.mem_used_gb / mac.mem_total_gb * 100) : undefined);
    const p520 = homelab?.host ?? {};
    const p520LoadRaw = Number.parseFloat(list(p520.load)[0]);
    const p520Load = Number.isFinite(p520LoadRaw) ? p520LoadRaw : undefined;
    const p520Mem = Number.isFinite(p520.mem_used_gb) && Number.isFinite(p520.mem_total_gb) && p520.mem_total_gb > 0
      ? Math.round(p520.mem_used_gb / p520.mem_total_gb * 100) : undefined;
    const gpuOwner = clean(homelab?.gpu?.owner_name).replace(/-vm$/i, "").toUpperCase();
    const gpuMode = clean(homelab?.gpu?.mode).toLowerCase();
    const dashboardGpu = gpuOwner === "KIOSK" || (!gpuOwner && /\b(?:dashboard|kiosk)\b/.test(gpuMode));
    const gpu = dashboardGpu ? "DISPLAY" : gpuOwner ? gpuOwner
      : gpuMode.includes("ai") ? "AI" : gpuMode.includes("media") ? "MEDIA" : DASH;
    return { events, open, upcoming, projects, failing, up, total, macCpu, macMem, p520Load, p520Mem, gpu };
  }

  function panelState(key, value) {
    if (state.failed && !state.data) return "error";
    if (state.data?.errors?.[key]) return "error";
    if (state.stale) return "stale";
    return value === undefined || value === 0 ? "empty" : "ready";
  }

  function setPanel(id, key, value, meta, label) {
    const status = panelState(key, value);
    $(id).dataset.state = status;
    const text = status === "error" ? "Unavailable" : label;
    setText($(meta), text);
    return status;
  }

  function appendRow(target, text, options = {}) {
    const row = el("li", "rail-row");
    const { lead, tail, title, tone, active, past, textClass } = options;
    if (past) row.dataset.past = "true";
    if (active) row.dataset.active = "true";
    if (tone) row.dataset.tone = tone;
    if (lead) row.append(el("span", `row-time leading ${textClass || ""}`, lead));
    if (text === null) {
      row.classList.add("date-only");
    } else {
      const label = el("span", `row-text${textClass === "week-day" ? " week-title" : ""}`, text);
      if (title) label.title = title;
      row.append(label);
    }
    if (tail) row.append(el("span", textClass === "week-day" ? "row-time week-count" : "row-time", tail));
    target.append(row);
  }

  function finishRail(target, shown, total, empty, status) {
    if (!shown) {
      target.append(el("li", "placeholder rail-empty", status === "error" ? "Data unavailable" : empty));
    } else if (total > shown) {
      target.append(el("li", "row-more", `+${total - shown} more`));
    }
  }

  function matchingAssignment(event, focus) {
    const project = projectOf(event.summary);
    const eventCourse = courseOf(event.summary);
    return focus.hub === "tasks" && event.time === "all-day" && project &&
      project === projectOf(focus.item.title) && eventCourse && eventCourse === courseOf(focus.item.title);
  }

  function scheduleEvents(data, today, minute) {
    return list(data.calendar?.events)
      .filter(({ sort }) => !dateKey(sort) || dateKey(sort) === today)
      .map((item) => {
        const start = parseTime(item.time);
        const end = parseTime(item.end_time);
        const past = start !== null && minute >= Math.max(start + 1, end ?? 0);
        return { item, start, past };
      })
      .sort((a, b) => (a.start ?? 1440) - (b.start ?? 1440));
  }

  function renderSchedule(data, values, focus, today, agenda) {
    const events = $("events");
    const ticks = $("dayticks");
    const disclosure = $("event-more");
    const moreLabel = $("event-more-label");
    const moreRows = $("event-overflow");
    const todayLabel = $("todaylabel");
    const track = $("today").querySelector(".daytrack");
    const hours = $("today").querySelector(".dayhours");
    events.replaceChildren();
    ticks.replaceChildren();
    moreRows.replaceChildren();
    const isPublic = !!data.public;
    const weekend = isWeekend(today);
    const nowMinute = timeInfo().minute;
    const focusCourse = courseOf(focus.item?.summary ?? focus.item?.title ?? focus.item?.course);
    const hasCurrentFocus = focus.hub === "calendar" && agenda.some(({ item, past }) => item === focus.item && !past);
    const hasUpcoming = agenda.some(({ item, start, past }) => item !== focus.item && item.time !== "all-day" && start !== null && !past);
    const nextMode = !hasCurrentFocus && !hasUpcoming;
    const weekCount = count(data.calendar?.week_count);
    const calendarValue = isPublic && nextMode ? weekCount
      : values.events || (nextMode && (list(data.calendar?.week).length || list(data.calendar?.week_days).length) ? 1 : 0);
    const calendarLabel = isPublic && nextMode ? metric(weekCount, "this week")
      : metric(values.events, values.events === 1 ? "event" : "events");
    const status = setPanel("today", "calendar", calendarValue, "calmeta", calendarLabel);

    function eventRow(target, { item, start, past }) {
      const lead = start !== null ? formatTime(start) : item.time === "all-day" ? "All day" : DASH;
      const itemCourse = courseOf(item.summary);
      const related = !past && itemCourse && itemCourse === focusCourse;
      const title = clean(item.summary).replace(/^\([^)]*\)\s*/, "").split(/\s+-\s+/)[0];
      appendRow(target, title.replace(" — ", " · ") || DASH, { lead, title: item.summary, active: related, past });
    }

    if (nextMode) {
      setText(todayLabel, "NEXT UP");
      track.hidden = true;
      hours.hidden = true;
      if (isPublic) {
        disclosure.hidden = true;
        disclosure.open = false;
        return;
      }
      const nextEntries = list(data.calendar?.week)
        .filter((item) => !weekend || !isSchoolEvent(item))
        .filter((item) => {
          const day = dateKey(item.sort);
          if (day > today) return true;
          if (day !== today) return false;
          const start = parseTime(item.time);
          return start !== null && start > nowMinute;
        })
        .map((item) => ({ item, start: parseTime(item.time), date: dateKey(item.sort) }))
        .filter(({ date }) => date)
        .sort((a, b) => a.date.localeCompare(b.date) || ((a.start ?? 0) - (b.start ?? 0)));
      const rows = nextEntries.slice(0, 3);
      const overflow = nextEntries.slice(3);
      const compactDate = (date) => date.slice(0, 7) === today.slice(0, 7)
        ? `${formatWeekday(date)} ${Number(date.slice(8, 10))}`
        : `${formatWeekday(date)} ${formatDate(date)}`;
      for (const { item, start, date } of rows) {
        const title = clean(item.summary).replace(/^\([^)]*\)\s*/, "").split(/\s+-\s+/)[0];
        appendRow(events, title.replace(" — ", " · ") || DASH, {
          lead: compactDate(date),
          tail: start !== null ? formatTime(start) : item.time === "all-day" ? "All day" : DASH,
          title: item.summary,
        });
      }
      for (const { item, start, date } of overflow) {
        const title = clean(item.summary).replace(/^\([^)]*\)\s*/, "").split(/\s+-\s+/)[0];
        appendRow(moreRows, title.replace(" — ", " · ") || DASH, {
          lead: compactDate(date),
          tail: start !== null ? formatTime(start) : item.time === "all-day" ? "All day" : DASH,
          title: item.summary,
        });
      }
      disclosure.hidden = !overflow.length;
      if (disclosure.hidden) disclosure.open = false;
      else setText(moreLabel, `+${overflow.length} more`);
      if (status !== "error") setText($("calmeta"), nextEntries.length ? `${nextEntries.length} upcoming` : "Clear");
      if (!rows.length) finishRail(events, 0, 0, "No upcoming events", status);
      ticks.replaceChildren();
    } else {
      setText(todayLabel, "TODAY");
      track.hidden = false;
      hours.hidden = false;
      const eligible = isPublic ? [] : agenda.filter(({ item }) => item !== focus.item)
        .filter(({ item }) => !matchingAssignment(item, focus));
      eligible.sort((a, b) => Number(a.past) - Number(b.past));
      const rows = eligible.slice(0, 3);
      const overflow = eligible.slice(3);
      for (const entry of rows) eventRow(events, entry);
      for (const entry of overflow) eventRow(moreRows, entry);
      disclosure.hidden = !overflow.length;
      if (disclosure.hidden) {
        disclosure.open = false;
      } else {
        setText(moreLabel, `+${overflow.length} more`);
      }
      const tickTimes = new Map();
      for (const entry of agenda) {
        if (entry.start === null) continue;
        const visible = rows.includes(entry) || entry.item === focus.item || isPublic;
        tickTimes.set(entry.start, tickTimes.get(entry.start) || visible);
      }
      for (const [start, visible] of tickTimes) {
        const tick = el("i");
        if (visible) tick.dataset.featured = "true";
        tick.style.left = `${start / 1440 * 100}%`;
        ticks.append(tick);
      }
      const empty = values.events === 0 ? "Clear day" : DASH;
      if (!isPublic && !rows.length && !overflow.length) {
        finishRail(events, 0, 0, focus.hub === "calendar" ? "See current focus" : empty, status);
      }
    }
  }

  function renderActions(data, values, focus, today, taskState) {
    const tasks = $("tasks");
    const school = $("school");
    const schoolPanel = $("school-panel");
    const weekend = isWeekend(today);
    tasks.replaceChildren();
    school.replaceChildren();
    schoolPanel.hidden = Boolean(data.public && weekend);
    schoolPanel.dataset.mode = weekend ? "projects" : "school";
    setText($("schoollabel"), weekend ? "PROJECTS" : "SCHOOL DEADLINES");
    const schoolStatus = setPanel("school-panel", "school", weekend ? values.projects : values.upcoming,
      "schoolmeta", weekend ? metric(values.projects, "active") : metric(values.upcoming, "due"));

    if (data.public) {
      const status = setPanel("task-panel", "tasks", values.open, "taskmeta", metric(values.open, "open"));
      if (status !== "error" && taskState.overdue > 0) {
        appendRow(tasks, metric(taskState.overdue, "overdue"), { tone: "bad" });
      }
      return;
    }

    const nearTasks = taskState.tasks.filter(({ day }) => !day || relativeDays(day, today) <= 7);
    const taskStatus = setPanel("task-panel", "tasks", nearTasks.length, "taskmeta", metric(nearTasks.length, "near"));
    if (taskStatus === "error") {
      finishRail(tasks, 0, 0, DASH, taskStatus);
    } else {
      const represented = focus.hub === "tasks" && !withoutAside(focus.item.title).includes(": ") ? 1 : 0;
      const ranked = nearTasks.filter(({ item }) => !represented || item !== focus.item)
        .sort((a, b) => Number(b.item === focus.item) - Number(a.item === focus.item)
          || Number(b.overdue) - Number(a.overdue) || (a.day || "9999").localeCompare(b.day || "9999")
          || (a.time ?? 1440) - (b.time ?? 1440));
      const rows = ranked.slice(0, 3);
      for (const { item, day, label, overdue, imminent } of rows) {
        const active = item === focus.item;
        appendRow(tasks, taskCopy(item, active), {
          tail: label ?? formatDate(day),
          title: item.title, active, tone: overdue ? "bad" : imminent ? "warn" : "soft",
        });
      }
      finishRail(tasks, rows.length, nearTasks.length - represented,
        represented && !ranked.length ? "See current focus" : nearTasks.length === 0 ? "Nothing near" : DASH, taskStatus);
    }

    if (weekend) {
      const seen = new Set();
      const projectRows = [];
      for (const note of list(data.recent)) {
        if (!/project/i.test(note.folder) || !clean(note.label)) continue;
        const key = clean(note.label).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        projectRows.push({ label: clean(note.label), meta: note.age_min < 60 ? `${note.age_min}m ago` : "Recent" });
      }
      for (const node of list(data.brain?.nodes)) {
        if (node.group !== "projects" || !clean(node.label)) continue;
        const key = clean(node.label).toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        projectRows.push({ label: clean(node.label), meta: "Active" });
      }
      const rows = projectRows.slice(0, 2);
      for (const item of rows) {
        appendRow(school, shorten(item.label, 48), { tail: item.meta, title: item.label, tone: "violet" });
      }
      finishRail(school, rows.length, projectRows.length, values.projects === 0 ? "No active projects" : "Pick a project", schoolStatus);
    } else {
      const upcoming = schoolStatus === "error" ? [] : list(data.school?.next)
        .filter((item) => item !== focus.item)
        .sort(datedFirst);
      const rows = upcoming.slice(0, 2);
      for (const item of rows) {
        const days = relativeDays(item.due, today);
        appendRow(school, schoolCopy(item), {
          tail: formatDate(item.due), title: item.title, tone: days < 0 ? "bad" : days <= 3 ? "warn" : "soft",
        });
      }
      const representedByFocus = focus.hub === "school" ? 1 : 0;
      const empty = representedByFocus ? "See current focus" : values.upcoming === 0 ? "Clear" : DASH;
      finishRail(school, rows.length, (values.upcoming ?? upcoming.length) - representedByFocus, empty, schoolStatus);
    }
  }

  function activityTime(item, data) {
    const stamp = Date.parse(item.updated_at);
    if (Number.isFinite(stamp)) return stamp;
    const age = count(item.age_min);
    return age === undefined ? NaN : Date.parse(data.generated_at) - age * 60000;
  }

  function legacyAgentSessions(data) {
    const codex = data.errors?.codex ? {} : (data.codex ?? {});
    const claude = data.errors?.claude ? {} : (data.claude ?? {});
    return [
      [list(codex.tasks), "codex", "Codex Cloud"],
      [list(codex.recent), "codex", "Codex session"],
      [list(codex.remote), "codex", "Codex account"],
      [list(claude.recent), "claude", "Claude"],
    ].flatMap(([items, provider, origin]) => items.filter(item => !/^(queued|pending)$/i.test(item.status)).map(item => {
      const agent = item.source === "t3" ? "t3" : provider;
      const status = /^(running|in[ _-]?progress|active)$/i.test(item.status) ? "running"
        : item.status === "waiting" ? "waiting" : "session";
      const surface = agent === "t3" ? "T3 Code" : agent === "claude" ? clean(item.surface) || origin : origin;
      return { ...item, agent, status, surface };
    }));
  }

  function agentSessions(data, now = Date.now()) {
    if (data.public) return [];
    const unified = Array.isArray(data.agents?.recent);
    const items = unified ? list(data.agents.recent) : legacyAgentSessions(data);
    return items.flatMap(item => {
      const { agent, status } = item;
      const title = clean(item.label) || clean(item.title);
      if (!title || !Object.hasOwn(agentNames, agent) || !["running", "waiting", "session"].includes(status)) return [];
      const recorded = unified ? Date.parse(item.updated_at) : activityTime(item, data);
      const stamp = !unified && !Number.isFinite(recorded) && status === "running" ? Date.parse(data.generated_at) : recorded;
      if (!Number.isFinite(stamp) || stamp > now) return [];
      const engine = agent === "t3" && Object.hasOwn(engineNames, item.engine) ? item.engine : undefined;
      const surface = clean(item.surface);
      return [{ item, agent, engine, status, title, surface, source: surface || agentNames[agent],
        project: clean(item.project), model: clean(item.model_label), recorded, stamp, age: (now - stamp) / 1000 }];
    });
  }

  function agentScore({ status, age }) {
    if (status === "waiting") return age <= 12 * 3600 ? 111 : 0;
    if (status === "running") return age <= 2 * 3600 ? 110 : 0;
    return age <= 15 * 60 ? 104 : age <= 60 * 60 ? 93 : age <= 120 * 60 ? 72 : 0;
  }

  function projectPulse(data) {
    if (data.public) return null;
    const now = Date.now();
    const key = value => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const candidates = list(data.projects).filter(project =>
      project.name && ["active", "in-progress"].includes(project.status)
      && !/^\d\d\s|^workshop\s|^intro to\s/i.test(project.name)
    ).map(project => {
      const stamp = Date.parse(project.updated);
      const names = [project.name, project.repo, ...list(project.aliases)].map(key).filter(Boolean);
      if (names.includes("personal website") || names.includes("ayumad me")) names.push("ayumad me", "ayumad ayumad me");
      return { project, names, stamp: stamp <= now ? stamp : -Infinity };
    });

    function record(item, title, source, stamp, matchTitle = title) {
      if (!Number.isFinite(stamp) || stamp > now) return;
      const explicit = key(item.project ?? item.project_name ?? item.repo);
      const label = key(matchTitle);
      const matches = candidates.filter(({ names }) => names.some(name => explicit
        ? explicit === name
        : label === name || (name.length >= 5 && (" " + label + " ").includes(" " + name + " "))));
      if (matches.length !== 1 || stamp <= matches[0].stamp) return;
      Object.assign(matches[0], { stamp, source, title: clean(title) });
    }

    for (const item of list(data.website_activity)) {
      record(item, item.title, item.source, Date.parse(item.updated_at));
    }
    for (const work of agentSessions(data, now)) {
      record(work.item, work.title, work.source, work.recorded, clean(work.item.title) || work.title);
    }
    for (const note of list(data.errors?.recent ? null : data.recent)) {
      if (/project/i.test(note.folder) || note.project) record(note, note.label, "Note", activityTime(note, data));
    }
    if (!data.errors?.tasks) {
      for (const task of [...list(data.tasks?.items), ...list(data.tasks?.completed)]) {
        record(task, task.title, "Completed", Date.parse(task.completed_at));
      }
    }
    return candidates.sort((a, b) => b.stamp - a.stamp || a.project.name.localeCompare(b.project.name))[0];
  }

  function renderProjectPulse(data, values, today) {
    const panel = $("project-pulse");
    const pulse = projectPulse(data);
    const project = pulse?.project;
    const status = panelState("projects", data.public ? values.projects : project ? 1 : undefined);
    panel.dataset.state = status;
    setText($("projectlabel"), data.public ? "Projects" : "Project pulse");
    setText($("projectmeta"), data.public && status === "error" ? "Unavailable"
      : !data.public && status === "stale" ? "Stale" : metric(values.projects, "active"));
    $("project-card").hidden = !project;
    const message = $("project-message");
    message.hidden = Boolean(data.public || project);
    setText(message, status === "error" ? "Unavailable" : state.data ? "No active project details" : DASH);
    if (!project) {
      for (const id of ["projectname", "projectstatus", "projectage", "projectnext", "projectactions"]) setText($(id), "");
      $("projectnext").removeAttribute("title");
      return;
    }
    const { stamp, source, title } = pulse;
    const seconds = ageInSeconds(stamp, Date.now());
    const dateOnly = !source && /^\d{4}-\d{2}-\d{2}$/.test(project.updated);
    const days = seconds === null ? null : -relativeDays(dateOnly ? project.updated : clockDate(new Date(stamp)), today);
    const age = days === null ? DASH : days > 0 ? days + "d ago" : dateOnly ? "Today" : ageText(seconds);
    setText($("projectstatus"), source || "Project record");
    setText($("projectage"), age);
    setText($("projectname"), shorten(project.name, 42));
    const next = (title && title !== project.name ? title : "") || clean(project.next_action) || clean(project.summary) || "No open action";
    setText($("projectnext"), shorten(next, 92));
    $("projectnext").title = next;
    setText($("projectactions"), metric(count(project.open_actions), "open"));
  }

  function renderSpotify() {
    const panel = $("spotify");
    const desktop = state.data?.public ? null : machines.desktopSpotify();
    const desktopAge = Date.now() - Date.parse(desktop?.updatedAt);
    const desktopFresh = desktopAge < SPOTIFY_WALL_MAX_AGE_MS;
    const desktopAvailable = desktop?.source === "desktop" && clean(desktop.title)
      && desktopAge >= 0 && (desktopFresh || !IS_WALL);
    const fromDesktop = desktopAvailable && (!listening.playback?.configured || listening.failed);
    const spotify = fromDesktop ? desktop : listening.playback ?? state.data?.spotify;
    const card = $("spotifycard");
    const art = $("spotifyart");
    const note = $("spotifynote");
    art.onerror = () => { art.hidden = true; note.hidden = false; };
    const stale = fromDesktop ? !desktopFresh : !listening.playback || listening.failed;
    const playing = !stale && spotify?.isPlaying === true;
    const recent = !stale && spotify?.state === "recent";
    const hasTrack = !!spotify?.title;
    const offline = !fromDesktop && (spotify?.configured === false || listening.failed);
    state.playback = stale || offline ? null : Number(playing);
    card.querySelector(".eq").hidden = !playing;
    const desktopLabel = stale ? "LAST SEEN ON CREEKWOOD" : playing ? "PLAYING ON CREEKWOOD" : "PAUSED ON CREEKWOOD";
    setText($("spotifystate"), fromDesktop ? desktopLabel : playing ? "NOW LISTENING" : recent ? "LAST LISTENED"
      : stale && hasTrack ? "PLAYBACK STALE" : offline ? "SPOTIFY OFFLINE" : "SPOTIFY");
    setText($("spotifytitle"), spotify?.title || "Spotify");
    setText($("spotifyartist"), list(spotify?.artists).join(", ") || spotify?.album
      || (spotify?.configured === false ? "Not connected" : listening.failed ? "Audio signal unavailable"
        : listening.playback ? "No recent playback" : "Checking playback…"));
    setText($("spotifymeta"), fromDesktop ? (stale ? "STALE" : playing ? "LIVE" : "PAUSED")
      : playing ? "LIVE" : recent ? "RECENT" : stale && hasTrack ? "STALE" : offline ? "OFFLINE" : DASH);
    panel.dataset.state = stale && hasTrack ? "stale" : offline ? "error" : hasTrack ? "ready" : "empty";
    if (spotify?.url) {
      card.href = spotify.url;
      card.target = "_blank";
      card.rel = "noreferrer";
    } else {
      card.removeAttribute("href");
    }
    if (spotify?.artwork) {
      if (art.getAttribute("src") !== spotify.artwork) {
        art.src = spotify.artwork;
        art.hidden = false;
        note.hidden = true;
      }
    } else {
      art.hidden = true;
      art.removeAttribute("src");
      note.hidden = false;
    }
    renderSpotifyProgress();
    confluence.setPlayback(state.playback === 1);
  }

  function renderSpotifyProgress(now = Date.now()) {
    const spotify = listening.playback;
    let progress = 0;
    if (!listening.failed && Number.isFinite(spotify?.progressMs) && Number.isFinite(spotify.durationMs) && spotify.durationMs > 0) {
      const stamp = Date.parse(spotify.updatedAt);
      const elapsed = spotify.isPlaying && Number.isFinite(stamp) ? Math.max(0, now - stamp) : 0;
      progress = clamp((spotify.progressMs + elapsed) / spotify.durationMs);
    }
    $("spotifyfill").style.width = `${progress * 100}%`;
  }

  async function loadSpotify() {
    const now = Date.now();
    if (document.hidden || listening.pending || now < listening.nextPollAt) return;
    listening.pending = true;
    listening.nextPollAt = now + SPOTIFY_POLL_MS;
    try {
      const playback = await getJSON(SPOTIFY_URL, "default");
      if (typeof playback?.configured !== "boolean" || !["playing", "recent", "idle", "unavailable"].includes(playback.state)
        || (playback.configured && playback.state === "unavailable")) throw new Error("invalid playback");
      listening.playback = playback;
      const sample = Date.parse(playback.updatedAt);
      listening.failed = IS_WALL && playback.configured
        && (!Number.isFinite(sample) || now - sample > SPOTIFY_WALL_MAX_AGE_MS);
    } catch {
      listening.failed = true;
    } finally {
      listening.pending = false;
    }
    renderSpotify();
  }

  function renderActivity(data) {
    const panel = $("activity");
    panel.hidden = !!data.public;
    const note = data.public ? null : list(data.recent).find(({ label }) => clean(label));
    const status = setPanel("activity", "recent", note ? 1 : undefined, "activity-meta", "");
    const stamp = Date.parse(data.generated_at);
    const age = note && Number.isFinite(note.age_min) && note.age_min >= 0 && Number.isFinite(stamp)
      ? note.age_min + Math.max(0, Math.floor((Date.now() - stamp) / 60000)) : null;
    const label = status === "error" ? "Data unavailable" : note ? clean(note.label) : "No recent activity";
    setText($("activity-title"), label);
    setText($("activity-age"), status === "error" || !note ? "" : age === null ? DASH : age < 60 ? `${age}m ago` : `${Math.floor(age / 60)}h ago`);
    if (status === "stale") setText($("activity-meta"), "Stale");
  }

  const confluence = createHermesFlow($("hermes-field").querySelector("canvas"), IS_WALL);

  const samples = [];

  function recordServices(stamp, { up, total }) {
    if (!Number.isFinite(stamp) || state.stale || up === undefined || !(total > 0) || state.data?.errors?.homelab) return;
    if (samples.length && samples.at(-1).stamp >= stamp) return;
    samples.push({ stamp, value: clamp(up / total) });
    if (samples.length > 12) samples.shift();
  }

  function renderHealth(values) {
    const pct = (value) => value === undefined ? DASH : `${Math.round(value)}%`;
    const load = (value) => value === undefined ? DASH : value.toFixed(1);
    const hasReadings = [values.macCpu, values.macMem, values.p520Load, values.p520Mem]
      .some(Number.isFinite) || values.gpu !== DASH;
    $("health").dataset.state = panelState("health", hasReadings ? 1 : undefined);
    setText($("mac-cpu"), pct(values.macCpu));
    setText($("mac-mem"), pct(values.macMem));
    setText($("p520-load"), load(values.p520Load));
    setText($("p520-mem"), pct(values.p520Mem));
    setText($("p520-gpu"), values.gpu);
  }

  function renderVmActivity(data) {
    const panel = $("vm-activity");
    panel.hidden = Boolean(data.public);
    const detail = $("vm-activity-detail");
    const show = (status, text) => {
      panel.dataset.state = status;
      setText(detail, text);
      detail.title = text;
    };
    if (panel.hidden) return show("empty", DASH);
    if (state.failed && !state.data) return show("error", "VM activity unavailable");
    if (data.errors?.homelab || data.homelab?.reachable === false) return show("error", "P520 offline");

    const running = list(data.homelab?.guests).filter((guest) => guest.type === "qemu" && guest.status === "running");
    const percentage = (value) => Number.isFinite(value) && value >= 0 && value <= 100;
    const samples = running.filter(({ activity }) => activity
      && [activity.cpu_pct, activity.gpu_pct, activity.mem_pct].some(percentage));
    const now = Date.now();
    const fresh = samples.filter(({ activity }) => {
      const age = now - Date.parse(activity.checked_at);
      const limit = activity.source === "proxmox" ? PVE_VM_SAMPLE_MAX_AGE_MS : VM_SAMPLE_MAX_AGE_MS;
      return age >= 0 && age < limit;
    });
    const stale = state.stale || (samples.length > 0 && !fresh.length);
    if (stale && (IS_WALL || !samples.length)) return show("stale", "VM readings stale");
    const count = `${running.length} VM${running.length === 1 ? "" : "s"} running`;
    if (!samples.length) {
      if (!Array.isArray(data.homelab?.guests)) return show("empty", state.data ? "VM inventory unavailable" : DASH);
      return show("empty", running.length ? `${count} · Load unavailable` : "No VMs running");
    }

    const guestName = (guest) => clean(guest.name).replace(/^kiosk(?:-vm)?$/i, "Dashboard") || `VM ${guest.id ?? DASH}`;
    let busiest = null;
    for (const guest of stale ? [] : fresh) {
      const { activity } = guest;
      const job = clean(activity.job?.label);
      if (activity.source === "proxmox" && now - Date.parse(activity.checked_at) >= PVE_JOB_MAX_AGE_MS) continue;
      if (activity.job?.status !== "running" || !job) continue;
      const metrics = [["CPU", activity.cpu_pct, 70], ["GPU", activity.gpu_pct, 70], ["RAM", activity.mem_pct, 85]]
        .filter(([, value, threshold]) => Number.isFinite(value) && value >= threshold && value <= 100)
        .sort((a, b) => b[1] - a[1]);
      if (!metrics.length) continue;
      const [resource, value] = metrics[0];
      if (!busiest || value > busiest.value) busiest = { guest, job, resource, value };
    }
    if (busiest) {
      const { guest, job, resource, value } = busiest;
      const age = ageInSeconds(Date.parse(guest.activity.checked_at), now);
      const sample = age >= 60 ? ` · ${ageText(age)}` : "";
      return show("ready", `${guestName(guest)} · ${resource} ${Math.round(value)}% · ${job}${sample}`);
    }
    const load = ({ activity }) => Math.max(...[activity.cpu_pct, activity.gpu_pct].filter(percentage), -1);
    const leading = (stale ? samples : fresh).sort((a, b) => load(b) - load(a))[0];
    const { cpu_pct: cpu, mem_pct: ram, gpu_pct: gpu } = leading.activity;
    const resources = [["CPU", cpu], ["GPU", gpu], ["RAM", ram]]
      .filter(([, value]) => percentage(value)).map(([label, value]) => `${label} ${Math.round(value)}%`);
    const age = ageInSeconds(Date.parse(leading.activity.checked_at), now);
    const sample = stale ? age === null ? "Last sample" : `Sampled ${ageText(age)}` : "";
    return show(stale ? "stale" : "ready", [count, guestName(leading), ...resources, sample].filter(Boolean).join(" · "));
  }

  function renderHermes(data, values) {
    const { macCpu, p520Load, up, total } = values;
    const serverDown = data.homelab?.reachable === false;
    const degraded = total > 0 && Number.isFinite(up) && up < total;
    // Linux load is a count of runnable or blocked tasks, not a percentage.
    const threads = data.homelab?.host?.cores;
    const server = !data.errors?.homelab && !serverDown && p520Load >= 0 && Number.isFinite(threads) && threads > 0
      ? clamp(p520Load / threads) : null;
    const flow = data.public ? null : data.hermes?.flow;
    const hasFlow = flow && typeof flow === "object" && !Array.isArray(flow);
    const active = hasFlow ? (Array.isArray(flow.runs) ? flow.runs.length : 0) : count(data.hermes?.active_runs);
    const signal = confluence.update(data, {
      active,
      mac: data.errors?.hermes || !Number.isFinite(macCpu) ? null : clamp(macCpu / 100),
      server,
      warning: serverDown || (!data.errors?.homelab && degraded),
      workstation: data.public ? [] : machines.history(),
      failing: values.failing,
      stale: state.stale,
      unavailable: Boolean((state.failed && !state.data) || data.errors?.hermes),
    });
    const lastSeen = state.source === "Snapshot" && (signal.state === "idle" || (signal.state === "working" && !hasFlow));
    setText($("hermes-status"), lastSeen ? `Last seen ${signal.headline.toLowerCase()}` : signal.headline);
    const counts = $("hermes-counts");
    counts.hidden = !signal.counts;
    setText(counts, signal.counts);
    const sample = $("hermes-sample-time");
    $("hermes-sample").hidden = !signal.counts;
    sample.hidden = signal.sampledAt === null;
    setText($("hermes-sample-label"), sample.hidden ? "Sample time unavailable" : "Sampled ");
    if (sample.hidden) sample.removeAttribute("datetime");
    else sample.dateTime = new Date(signal.sampledAt).toISOString();
    refreshHermesSample(Date.now());
    const job = $("hermes-job");
    job.hidden = !signal.detail;
    setText(job, signal.detail);

    const result = signal.lastResult;
    $("hermes-receipt").hidden = !result;
    setText($("hermes-result"), result?.text ?? "");
    const at = $("hermes-result-time");
    setText(at, result ? receiptFormat.format(result.when) : "");
    if (result) at.dateTime = new Date(result.when).toISOString();
    else at.removeAttribute("datetime");
  }

  function agentMark(agent) {
    const mark = el("i", "agent-mark");
    mark.dataset.agent = agent;
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }

  function renderFocusKicker(focus) {
    const panel = $("focus");
    const kicker = $("focuskicker");
    const work = state.stale ? null : focus.work;
    if (!work) {
      delete panel.dataset.agent;
      delete panel.dataset.engine;
      delete panel.dataset.agentState;
      setText(kicker, state.stale ? "Last known" : focus.kicker);
      return;
    }

    const { agent, engine, status } = work;
    if (panel.dataset.agent === agent && panel.dataset.engine === engine && panel.dataset.agentState === status) return;
    panel.dataset.agent = agent;
    panel.dataset.agentState = status;
    kicker.replaceChildren(agentMark(agent), agentNames[agent]);
    if (engine) {
      panel.dataset.engine = engine;
      const chip = el("span", "agent-engine");
      chip.dataset.agent = engine;
      chip.append(agentMark(engine), engineNames[engine]);
      kicker.append(" ", chip);
    } else {
      delete panel.dataset.engine;
    }
    if (status === "running") kicker.append(" · Live");
    if (status === "waiting") kicker.append(" · Needs input");
  }

  function renderAllowance(now) {
    const data = state.data;
    const allowance = data?.public ? null : data?.agents?.allowance;
    const provider = allowanceProviders.get(allowance?.provider);
    $("ai-allowance").hidden = !provider;
    setText($("allowance-provider"), provider ?? "");
    let hasSample = false;
    for (const row of $("allowance-windows").children) {
      const kind = row.dataset.window;
      const reading = provider && allowance.windows?.[kind];
      const sampled = Date.parse(reading?.sampled_at);
      const age = now - sampled;
      const pct = reading?.remaining_pct;
      const observed = Number.isFinite(age) && age >= 0 && Number.isFinite(pct) && pct >= 0 && pct <= 100;
      const resets = Date.parse(reading?.resets_at);
      const timed = Number.isFinite(resets) && resets > sampled;
      const expired = observed && (timed ? resets <= now : age >= allowanceDurations[kind] * 60000);
      const low = observed && !expired && pct <= 20;
      hasSample ||= observed;
      row.dataset.tone = low ? "warn" : observed && !expired ? "cyan" : "soft";
      row.dataset.stale = observed && age >= allowanceStaleMs;
      setText(row.querySelector(".allowance-value span"), observed && !expired ? `${pct}% remaining${low ? " · Low" : ""}` : DASH);
      const bar = row.querySelector(".allowance-bar");
      bar.hidden = !observed || expired;
      bar.firstElementChild.style.width = bar.hidden ? "" : `${pct}%`;
      const resetTime = row.querySelector(".allowance-reset time");
      const countdown = resetTime.nextElementSibling;
      if (observed && timed && !expired) {
        const resetDay = formatWeekday(clockDate(new Date(resets)));
        setText(resetTime, `${resetDay} ${timeFormat.format(resets)}`);
        resetTime.dateTime = reading.resets_at;
        const minutes = Math.ceil((resets - now) / 60000);
        const hours = Math.floor(minutes / 60);
        const remaining = hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` :
          hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
        setText(countdown, `· Reset in ${remaining}`);
      } else {
        resetTime.removeAttribute("datetime");
        setText(resetTime, !observed ? "" : timed ? "Reset passed" : expired ? "Sample expired" : "Reset —");
        setText(countdown, "");
      }
      const sample = row.querySelector(".allowance-sample time");
      setText(sample, observed ? `${age >= allowanceStaleMs ? "Stale" : "Sampled"} ${ageText(Math.floor(age / 1000))}` : "");
      if (observed) sample.dateTime = reading.sampled_at;
      else sample.removeAttribute("datetime");
    }
    $("allowance-windows").hidden = !hasSample;
    $("allowance-message").hidden = !provider || hasSample;
  }

  function render() {
    const data = state.data ?? {};
    const time = timeInfo();
    const today = clockDate();
    const values = model(data);
    const taskState = taskSchedule(data, today, time.minute);
    if (isWeekend(today)) taskState.tasks = taskState.tasks.filter(task => task.item.list !== "School");
    const agenda = data.errors?.calendar ? [] : scheduleEvents(data, today, time.minute)
      .filter(({ item }) => !isWeekend(today) || !isSchoolEvent(item));
    renderBrief(data, agenda, taskState, today, time.minute);
    const hasFocusData = !!(data.public || data.calendar || data.tasks || data.school || data.recent || data.agents || data.codex || data.claude);
    const focus = hasFocusData ? focusFor(data, today, time.minute, taskState.tasks) : {
      title: DASH, kicker: state.failed ? "Unavailable" : DASH, tone: state.failed ? "bad" : "soft",
    };
    $("focus").dataset.state = panelState("focus", hasFocusData ? 1 : undefined);
    $("focus").dataset.tone = state.stale ? "warn" : focus.tone;
    document.documentElement.style.setProperty("--focus-tone", `var(--${focus.tone})`);
    renderFocusKicker(focus);
    setText($("focustitle"), focus.title);
    setText($("focusdetail"), focus.detail);
    $("focusdetail").hidden = Boolean(data.public);
    const track = $("focus-track");
    const [start, end] = focus.window ?? [];
    track.hidden = state.stale || !(end > start && time.minute >= start && time.minute < end);
    if (!track.hidden) track.firstElementChild.style.width = `${100 * (time.minute - start) / (end - start)}%`;
    $("signin").hidden = !data.public;
    document.body.dataset.view = data.public ? "public" : "full";

    renderSchedule(data, values, focus, today, agenda);
    renderActions(data, values, focus, today, taskState);
    renderProjectPulse(data, values, today);
    if (data.public) {
      for (const id of ["calmeta", "projectmeta", "taskmeta", "schoolmeta"]) {
        const label = $(id);
        const match = /^(\d+)( .+)$/.exec(label.textContent);
        if (match && !label.firstElementChild) {
          const count = document.createElement("b");
          count.textContent = match[1];
          label.replaceChildren(count, match[2]);
        }
      }
    }
    machines.update(state.data);
    renderSpotify();
    renderHealth(values);
    for (const [id, value] of [["mac-mem", values.macMem], ["p520-mem", values.p520Mem]]) {
      const bar = $(id).parentElement.querySelector(".memory");
      bar.hidden = !Number.isFinite(value);
      if (!bar.hidden) bar.style.setProperty("--used", `${clamp(value / 100) * 100}%`);
    }
    const services = $("service-count");
    services.hidden = !!data.public || !!data.errors?.homelab || !(values.total > 0 && values.up >= 0 && values.up <= values.total);
    services.dataset.tone = state.stale ? "soft" : values.up === values.total ? "cyan" : "warn";
    setText(services, services.hidden ? "" : values.up + "/" + values.total + " services up");
    renderVmActivity(data);
    renderHermes(data, values);
    renderAllowance(Date.now());
  }

  function ageInSeconds(stamp, now) {
    return Number.isFinite(stamp) ? Math.max(0, Math.floor((now - stamp) / 1000)) : null;
  }

  function ageText(seconds) {
    if (seconds === 0) return "now";
    if (seconds < 60) return `${seconds}s ago`;
    const minutes = Math.floor(seconds / 60);
    return minutes < 60 ? `${minutes}m ago` : `${Math.floor(minutes / 60)}h ago`;
  }

  function refreshHermesSample(now) {
    const sample = $("hermes-sample-time");
    const seconds = ageInSeconds(Date.parse(sample.dateTime), now);
    setText(sample, seconds === null ? "" : ageText(seconds));
  }

  function refreshSource(now) {
    const stamp = Date.parse(state.data?.generated_at);
    const seconds = ageInSeconds(stamp, now);
    const minutes = seconds === null ? null : Math.floor(seconds / 60);
    const stale = !!state.data && (state.failed || (minutes !== null && minutes >= (state.source === "Live" ? 15 : 480)));
    const status = state.failed && !state.data ? "Offline" : stale ? "Stale" : state.data?.public ? "Public" : state.source || DASH;
    if (state.stale !== stale) {
      state.stale = stale;
      render();
    }
    setText($("source"), status);
    $("source").dataset.tone = status === "Offline" ? "bad" : stale ? "warn" : status === "Live" ? "cyan" : "soft";
    setText($("updated"), seconds === null ? DASH : `Updated ${ageText(seconds)}`);
  }

  let lastMinute = null;
  function clock() {
    const now = new Date();
    const time = timeInfo(now);
    if (lastMinute !== time.minute) {
      if (lastMinute !== null) render();
      lastMinute = time.minute;
    }
    const lighting = time.minute < 360 || time.minute >= 1320 ? "night" : "day";
    if (document.body.dataset.light !== lighting) document.body.dataset.light = lighting;
    setText($("clock"), time.face);
    setText($("secs"), `:${String(time.second).padStart(2, "0")}`);
    setText($("ampm"), time.period);
    setText($("dayline"), dayFormat.format(now));
    $("dayline").dateTime = clockDate(now);
    $("secfill").style.transitionDuration = time.second ? "" : "0s";
    $("secfill").style.width = `${time.second / 60 * 100}%`;
    const dayProgress = `${(time.minute + time.second / 60) / 1440 * 100}%`;
    $("dayfill").style.width = dayProgress;
    $("daynow").style.left = dayProgress;
    refreshSource(+now);
    refreshHermesSample(+now);
    renderAllowance(+now);
    renderSpotifyProgress(+now);
    if (state.weather && !state.weatherFailed && +now - state.weather.receivedAt >= 1800000 && $("weather").dataset.state !== "stale") {
      renderWeather();
    }
  }
  const WMO = {
    0: "CLEAR", 1: "MOSTLY CLEAR", 2: "PARTLY CLOUDY", 3: "OVERCAST",
    45: "FOG", 48: "FREEZING FOG",
    51: "LIGHT DRIZZLE", 53: "DRIZZLE", 55: "HEAVY DRIZZLE",
    56: "FREEZING DRIZZLE", 57: "FREEZING DRIZZLE",
    61: "LIGHT RAIN", 63: "RAIN", 65: "HEAVY RAIN",
    66: "FREEZING RAIN", 67: "FREEZING RAIN",
    71: "LIGHT SNOW", 73: "SNOW", 75: "HEAVY SNOW", 77: "SNOW GRAINS",
    80: "LIGHT SHOWERS", 81: "SHOWERS", 82: "HEAVY SHOWERS",
    85: "SNOW SHOWERS", 86: "SNOW SHOWERS",
    95: "THUNDERSTORM", 96: "THUNDERSTORM", 99: "THUNDERSTORM",
  };

  const SVG = (body, view = "0 0 48 48") =>
    `<svg viewBox="${view}" aria-hidden="true">${body}</svg>`;

  const ICONS = {
    sun: SVG('<circle cx="24" cy="24" r="7.5"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11.3 11.3l3.5 3.5M33.2 33.2l3.5 3.5M36.7 11.3l-3.5 3.5M14.8 33.2l-3.5 3.5"/>'),
    moon: SVG('<path d="M29 8a16 16 0 1 0 11 27A17 17 0 0 1 29 8Z"/>'),
    partly: SVG('<circle cx="18" cy="17" r="5.5"/><path d="M18 6v4M18 24v3M7 17h4M25 17h3M10.2 9.2l2.8 2.8M23 22.2l2.8 2.8"/><path d="M17 30h15a6 6 0 0 0 0-12 8 8 0 0 0-15 4 4 4 0 0 0 0 8Z"/>'),
    cloud: SVG('<path d="M13 33h22a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-3 16Z"/>'),
    rain: SVG('<path d="M13 29h22a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-3 16Z"/><path d="M16 35l-2 5M24 35l-2 5M32 35l-2 5"/>'),
    drizzle: SVG('<path d="M13 29h22a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-3 16Z"/><path d="M19 35v3M27 35v3M35 35v3"/>'),
    snow: SVG('<path d="M13 27h22a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-3 16Z"/><path d="M17 35h.1M24 38h.1M31 35h.1"/>'),
    storm: SVG('<path d="M13 27h22a7 7 0 0 0 0-14 10 10 0 0 0-19-2 8 8 0 0 0-3 16Z"/><path d="M26 27l-4 8h5l-2 7 7-10h-5l3-5"/>'),
    fog: SVG('<path d="M10 18h28M7 25h30M12 32h24M15 39h18"/>'),
  };

  function iconFor(code, isDay = 1) {
    const c = Number(code);
    if (c === 0 || c === 1) return isDay ? ICONS.sun : ICONS.moon;
    if (c === 2) return ICONS.partly;
    if (c === 3) return ICONS.cloud;
    if (c === 45 || c === 48) return ICONS.fog;
    if (c >= 71 && c <= 77) return ICONS.snow;
    if (c === 85 || c === 86) return ICONS.snow;
    if (c >= 95) return ICONS.storm;
    if (c === 51 || c === 53 || c === 55 || c === 56 || c === 57) return ICONS.drizzle;
    if (c >= 61) return ICONS.rain;
    return ICONS.cloud;
  }

  async function getJSON(url, cache = "no-store") {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const response = await fetch(url, {
        cache,
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) throw new Error(String(response.status));
      const type = response.headers.get("content-type") || "";
      if (!type.includes("json")) throw new Error("not json");
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  }


  function temperature(value) {
    return Number.isFinite(value) ? `${Math.round(value)}°` : DASH;
  }

  function renderWeather() {
    const weather = state.weather;
    const daily = weather?.daily;
    const current = weather?.current;
    const temp = temperature(current?.temperature_2m);
    const condition = Number.isInteger(current?.weather_code) ? WMO[current.weather_code] : undefined;
    const old = weather && (state.weatherFailed || Date.now() - weather.receivedAt >= 1800000);
    const status = old ? "stale" : state.weatherFailed ? "error" : temp === DASH && !condition ? "empty" : "ready";
    $("weather").dataset.state = status;
    setText($("wtemp"), temp);
    setText($("wcond"), status === "stale" ? "Weather stale" : status === "error" ? "Unavailable" : condition ?? DASH);
    const today = clockDate();
    const dates = Array.isArray(daily?.time) ? daily.time : [];
    const todayIndex = dates.indexOf(today);
    const high = temperature(daily?.temperature_2m_max?.[todayIndex]);
    const low = temperature(daily?.temperature_2m_min?.[todayIndex]);
    setText($("wrange"), high === DASH && low === DASH ? DASH : `${high} / ${low}`);
    $("wicon").innerHTML = condition ? iconFor(current.weather_code, current.is_day) : "";

    const forecast = $("forecast");
    forecast.replaceChildren();
    for (const [index, date] of dates.entries()) {
      const offset = relativeDays(date, today);
      if (!(offset >= 1 && offset <= 3)) continue;
      const day = el("span", "forecast-day");
      const heading = el("span", "forecast-heading");
      const label = el("time", "", formatWeekday(date));
      label.dateTime = date;
      heading.append(label);
      const code = daily?.weather_code?.[index];
      if (Number.isInteger(code) && WMO[code]) {
        const icon = el("span", "weather-icon");
        icon.innerHTML = iconFor(code);
        icon.setAttribute("role", "img");
        icon.setAttribute("aria-label", WMO[code]);
        icon.title = WMO[code];
        heading.append(icon);
      }
      day.append(heading,
        el("b", "", `${temperature(daily?.temperature_2m_max?.[index])} / ${temperature(daily?.temperature_2m_min?.[index])}`));
      forecast.append(day);
    }
    forecast.dataset.state = forecast.childElementCount || status !== "ready" ? status : "empty";
    if (!forecast.childElementCount) setText(forecast, DASH);
  }

  async function weather() {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=37.5483&longitude=-121.9886"
      + "&current=temperature_2m,is_day,weather_code"
      + "&daily=temperature_2m_max,temperature_2m_min,weather_code"
      + "&temperature_unit=fahrenheit&timezone=America%2FLos_Angeles&forecast_days=4";
    try {
      state.weather = { ...await getJSON(url), receivedAt: Date.now() };
      state.weatherFailed = false;
    } catch {
      state.weatherFailed = true;
    }
    renderWeather();
  }

  async function load() {
    // A wall kiosk that gets occluded reports document.hidden and used to stop
    // loading forever, freezing the display on whatever it last painted. Only
    // throttle background polls for the site page, never for the wall.
    if (state.pending) return;
    if (document.hidden && !IS_WALL && state.data) return;
    state.pending = true;
    try {
      const data = await getJSON(IS_WALL ? "./dashboard.json" : "/dashboard/data");
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid dashboard payload");
      state.data = data;
      state.source = IS_WALL ? "Live" : "Snapshot";
      state.failed = false;
    } catch {
      state.failed = true;
    } finally {
      state.pending = false;
    }
    refreshSource(Date.now());
    if (state.data) recordServices(Date.parse(state.data.generated_at), model(state.data));
    render();
  }

  // The wall kiosk keeps one Chromium page for days, so a deployed redesign can sit
  // invisible behind it. Reload when the served page file changes, plus once a night.
  function watchWallPage() {
    if (!IS_WALL || location.protocol === "file:") return;
    const stamp = async () => {
      try {
        const response = await fetch(location.pathname, { method: "HEAD", cache: "no-store" });
        return response.headers.get("etag") || response.headers.get("last-modified");
      } catch {
        return null;
      }
    };
    let current = null;
    stamp().then((value) => { current = value; });
    setInterval(async () => {
      const next = await stamp();
      if (!next) return;
      if (current && next !== current) {
        location.reload();
        return;
      }
      current = next;
    }, 60000);
    const reloadAt = () => {
      const now = new Date();
      const next = new Date(now);
      next.setHours(4, 0, 0, 0);
      if (next <= now) next.setDate(next.getDate() + 1);
      setTimeout(() => location.reload(), next.getTime() - now.getTime());
    };
    reloadAt();
  }

  document.body.dataset.wall = String(IS_WALL);
  clock();
  render();
  load();
  loadSpotify();
  machines.poll();
  weather();
  watchWallPage();
  setInterval(clock, 1000);
  setInterval(render, 15000);
  setInterval(load, DATA_POLL_MS);
  document.addEventListener("visibilitychange", load);
  window.addEventListener("online", () => {
    listening.nextPollAt = 0;
    load();
    loadSpotify();
    machines.poll();
    weather();
  });
  setInterval(loadSpotify, SPOTIFY_POLL_MS);
  document.addEventListener("visibilitychange", loadSpotify);
  setInterval(machines.poll, 10000);
  document.addEventListener("visibilitychange", machines.poll);
  setInterval(weather, 900000);
})();
