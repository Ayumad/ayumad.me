import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { gearCategories, gearSlug, socialLinks } from "./siteContent";
import { journalPosts } from "./journalContent";
import { projectArticles } from "./projectContent";
import { renderModes, type RenderMode } from "./renderMode";

interface PaletteItem {
  id: string;
  group: "Pages" | "Projects" | "Journal" | "Gear" | "Actions";
  title: string;
  meta: string;
  keywords: string;
  run: () => void;
}

export function CommandPalette({
  onClose,
  renderMode,
  setRenderMode,
  theme,
  toggleTheme,
}: {
  onClose: () => void;
  renderMode: RenderMode;
  setRenderMode: (mode: RenderMode) => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  const items = useMemo<PaletteItem[]>(() => {
    const go = (to: string) => {
      onClose();
      if (to.startsWith("/ai") || to.startsWith("/dashboard") || to.startsWith("/status") || to.startsWith("/vault")) {
        window.location.assign(to);
        return;
      }
      navigate(to);
    };

    const pages: PaletteItem[] = [
      { id: "p-home", group: "Pages", title: "Home", meta: "/", keywords: "index oscilloscope", run: () => go("/") },
      { id: "p-projects", group: "Pages", title: "Projects", meta: "/projects", keywords: "portfolio work shipped", run: () => go("/projects") },
      { id: "p-gear", group: "Pages", title: "Gear", meta: "/gear", keywords: "loadout hardware devices", run: () => go("/gear") },
      { id: "p-journal", group: "Pages", title: "Journal", meta: "/journal", keywords: "blog writing essays daily", run: () => go("/journal") },
      { id: "p-about", group: "Pages", title: "About", meta: "/about", keywords: "bio contact taste spotify", run: () => go("/about") },
      { id: "p-resume", group: "Pages", title: "Resume / CV", meta: "/resume", keywords: "cv hiring recruiter experience education", run: () => go("/resume") },
      { id: "p-renderer", group: "Pages", title: "Renderer", meta: "/renderer", keywords: "xy oscilloscope crt music studio sequencer wav", run: () => go("/renderer") },
      { id: "p-ai", group: "Pages", title: "AI Engineering Curriculum", meta: "/ai", keywords: "wiki notes llm agents rag", run: () => go("/ai") },
      { id: "p-status", group: "Pages", title: "System Status", meta: "/status", keywords: "homelab ops proxmox hermes", run: () => go("/status") },
      { id: "p-dashboard", group: "Pages", title: "Life Dashboard", meta: "/dashboard", keywords: "wallboard telemetry", run: () => go("/dashboard") },
      { id: "p-vault", group: "Pages", title: "Vault", meta: "/vault", keywords: "obsidian encrypted notes", run: () => go("/vault") },
    ];

    const projects: PaletteItem[] = projectArticles.map((project) => ({
      id: `proj-${project.slug}`,
      group: "Projects",
      title: project.title,
      meta: project.stage.replace("-", " "),
      keywords: `${project.summary} ${project.stack.join(" ")}`,
      run: () => go(`/projects/${project.slug}`),
    }));

    const posts: PaletteItem[] = journalPosts.map((post) => ({
      id: `post-${post.slug}`,
      group: "Journal",
      title: post.title,
      meta: post.date,
      keywords: `${post.summary} ${post.tags.join(" ")}`,
      run: () => go(`/journal/${post.slug}`),
    }));

    const gear: PaletteItem[] = gearCategories.flatMap((category) =>
      category.items.map((item) => ({
        id: `gear-${gearSlug(category.category, item.name)}`,
        group: "Gear" as const,
        title: item.name,
        meta: `${category.category} · ${item.status.replace("-", " ")}`,
        keywords: `${item.role ?? ""} ${item.note} ${category.category}`,
        run: () => go(`/gear/${gearSlug(category.category, item.name)}`),
      })),
    );

    const emailLink = socialLinks.find((link) => link.label === "Email");
    const emailAddress = emailLink?.handle ?? "Ayumadbro123@gmail.com";

    const actions: PaletteItem[] = [
      {
        id: "act-theme",
        group: "Actions",
        title: `Switch to ${theme === "dark" ? "light" : "dark"} theme`,
        meta: `Currently ${theme}`,
        keywords: "appearance mode colors",
        run: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: "act-email",
        group: "Actions",
        title: copied ? "Email copied" : `Copy email (${emailAddress})`,
        meta: "clipboard",
        keywords: "contact mail",
        run: () => {
          if (navigator.clipboard) {
            void navigator.clipboard.writeText(emailAddress);
            setCopied(true);
            window.setTimeout(() => {
              setCopied(false);
              onClose();
            }, 450);
          } else {
            window.location.assign(`mailto:${emailAddress}`);
            onClose();
          }
        },
      },
      ...renderModes.map((mode) => ({
        id: `act-render-${mode.value}`,
        group: "Actions" as const,
        title: `Renderer: ${mode.label}`,
        meta: renderMode === mode.value ? "active" : "switch",
        keywords: "display adapter ascii dither glitch particles crt",
        run: () => {
          setRenderMode(mode.value);
          onClose();
        },
      })),
    ];

    return [...pages, ...projects, ...posts, ...actions, ...gear];
  }, [copied, navigate, onClose, renderMode, setRenderMode, theme, toggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return items.filter((item) => item.group !== "Gear").slice(0, 14);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    return items
      .filter((item) => {
        const hay = `${item.title} ${item.meta} ${item.group} ${item.keywords}`.toLowerCase();
        return tokens.every((token) => hay.includes(token));
      })
      .slice(0, 18);
  }, [items, query]);

  useEffect(() => {
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const clampedIndex = filtered.length === 0 ? -1 : Math.min(activeIndex, filtered.length - 1);

  return (
    <div
      className="cmdk-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cmdk-panel">
        <div className="cmdk-head">
          <span className="cmdk-prompt" aria-hidden="true">&gt;</span>
          <input
            ref={inputRef}
            className="cmdk-input"
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (filtered.length > 0) setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
              } else if (event.key === "Enter" && clampedIndex >= 0) {
                event.preventDefault();
                filtered[clampedIndex].run();
              }
            }}
            placeholder="Jump to pages, projects, 98 gear items, journal, or actions…"
            aria-label="Search site"
          />
          <button type="button" className="cmdk-esc" onClick={onClose}>ESC</button>
        </div>
        <div className="cmdk-list" role="listbox" aria-label="Search results">
          {filtered.length === 0 ? (
            <p className="cmdk-empty">No matches for “{query}”.</p>
          ) : (
            filtered.map((item, index) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={index === clampedIndex}
                className={`cmdk-item${index === clampedIndex ? " is-active" : ""}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={item.run}
              >
                <span className="cmdk-group">{item.group}</span>
                <span className="cmdk-title">{item.title}</span>
                <span className="cmdk-meta">{item.meta}</span>
              </button>
            ))
          )}
        </div>
        <div className="cmdk-foot" aria-hidden="true">
          <span>↑↓ navigate</span>
          <span>↵ open</span>
          <span>ESC close</span>
        </div>
      </div>
    </div>
  );
}
