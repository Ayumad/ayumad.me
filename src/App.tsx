import {
  type AnchorHTMLAttributes,
  Component,
  type ErrorInfo,
  type PropsWithChildren,
  useEffect,
  useRef,
  lazy,
  Suspense,
  useState,
  useSyncExternalStore,
} from "react";
import {
  BrowserRouter,
  Link as RouterLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
  useParams,
} from "react-router-dom";
import { MotionConfig, motion } from "motion/react";
import { useArticleBody } from "./articleContent";
import AsciiOscilloscope from "./AsciiOscilloscope";
import AsciiScene, { type AsciiSceneName } from "./AsciiScene";
import ParticleField from "./ParticleField";
import PhosphorLedger from "./PhosphorLedger";
import {
  isRenderMode,
  RenderModeContext,
  renderModes,
  type RenderMode,
} from "./renderMode";
import { playbackProgress } from "./spotify";
import { SpotifyArtwork } from "./SpotifyArtwork";
import { SpotifyPlaybackProvider } from "./SpotifyPlaybackProvider";
import { useSpotifyPlayback } from "./useSpotifyPlayback";
import { findJournalPost, journalPosts, type JournalPost } from "./journalContent";
import {
  aboutContent,
  gearCategories,
  findGearItem,
  gearSlug,
  homeContent,
  navItems,
  socialLinks,
} from "./siteContent";
import { findProjectArticle, projectArticles, projectsByStage, type ProjectArticle, type ProjectStage } from "./projectContent";
import { CommandPalette } from "./CommandPalette";
import ResumePage from "./ResumePage";

import { migrateLegacyHash } from "./legacyNavigation";
import { routeMeta, siteOrigin } from "./routeMeta";
import { useRendererPreference, useThemePreference } from "./preferences";

const RendererPage = lazy(() => import("./RendererPage"));
const TasteSection = lazy(() => import("./TastePage"));
const JournalCalendar = lazy(() => import("./JournalCalendar"));

const contactField = String.raw`
  ┌─────────────────────────────────────────────┐
  │                                             │
  │    EMAIL  ────────────────┐                │
  │                           ├── AYUMAD       │
  │    GITHUB ────────────────┘                │
  │                                             │
  └─────────────────────────────────────────────┘`;

interface ErrorBoundaryState {
  hasError: boolean;
}

type SiteLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  to: string;
};

function Link({ to, children, ...props }: SiteLinkProps) {
  return (
    <RouterLink to={to} {...props}>
      {children}
    </RouterLink>
  );
}

export class SiteErrorBoundary extends Component<PropsWithChildren, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Ayumad.me render error", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="error-screen">
          <p className="label">Error</p>
          <h1>Something went wrong.</h1>
          <button type="button" onClick={() => window.location.reload()}>
            Reload
          </button>
        </main>
      );
    }
    return this.props.children;
  }
}

function RouteEffects() {
  const { pathname, hash, key } = useLocation();
  const navigation = useNavigationType();
  const initialKey = useRef(key);
  const hasNavigated = useRef(false);
  const positions = useRef(new Map<string, number>());

  useEffect(() => {
    const meta = routeMeta(pathname);
    const canonical = siteOrigin + meta.path;
    document.title = meta.title;
    document.querySelector('meta[name="description"]')?.setAttribute("content", meta.description);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", meta.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute("content", meta.description);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", canonical);
    document.querySelector('meta[name="twitter:title"]')?.setAttribute("content", meta.title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute("content", meta.description);
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", canonical);
  }, [pathname]);

  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    let fragment: string | undefined;
    try { fragment = hash ? decodeURIComponent(hash.slice(1)) : undefined; } catch { /* invalid fragment */ }
    const firstPage = key === initialKey.current && !hasNavigated.current;
    if (!firstPage) hasNavigated.current = true;
    const savedPositions = positions.current;
    const restore = navigation === "POP" ? savedPositions.get(key) : undefined;
    const scrollOptions = { behavior: "instant" as const };

    function align() {
      const target = fragment ? document.getElementById(fragment) : null;
      if (fragment && !target) return false;
      if (target) {
        target.scrollIntoView?.(scrollOptions);
        if (!firstPage) {
          if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
          target.focus({ preventScroll: true });
        }
      } else if (!firstPage) {
        const heading = main!.querySelector<HTMLElement>("h1");
        if (!heading) return false;
        window.scrollTo({ top: restore ?? 0, ...scrollOptions });
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
      return true;
    }

    const saveScroll = () => savedPositions.set(key, window.scrollY);
    window.addEventListener("scroll", saveScroll, { passive: true });
    if (firstPage && !fragment) {
      return () => window.removeEventListener("scroll", saveScroll);
    }
    const frame = window.requestAnimationFrame(() => {
      if (align()) observer.disconnect();
    });
    const observer = new MutationObserver(() => {
      if (align()) observer.disconnect();
    });
    observer.observe(main, { childList: true, subtree: true });

    return () => {
      window.removeEventListener("scroll", saveScroll);
      window.cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [hash, key, navigation, pathname]);

  return null;
}

function Header({
  path,
  renderMode,
  setRenderMode,
  theme,
  toggleTheme,
  onOpenPalette,
}: {
  path: string;
  renderMode: RenderMode;
  setRenderMode: (mode: RenderMode) => void;
  theme: "dark" | "light";
  toggleTheme: () => void;
  onOpenPalette: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const visibleNav = navItems.filter((item) => item.path !== "/journal" || journalPosts.length > 0);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  return (
    <header className="site-header">
      <div className="header-inner">
        <Link className="wordmark" to="/" aria-label="Ayumad.me home" onClick={() => setMenuOpen(false)}>
          AYUMAD.ME
        </Link>
        <nav className={`site-nav ${menuOpen ? "is-open" : ""}`} id="site-navigation" aria-label="Main navigation">
          {visibleNav.map((item) => {
            const isActive = item.path === "/"
              ? path === "/"
              : path === item.path || path.startsWith(`${item.path}/`);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={isActive ? "nav-link active" : "nav-link"}
                onClick={() => setMenuOpen(false)}
                aria-current={isActive ? "page" : undefined}
              >
                <span>{item.index}</span>{item.label}
              </Link>
            );
          })}
        </nav>
        <div className="header-actions">
          <button
            type="button"
            className="plain-button icon-control cmdk-trigger"
            onClick={onOpenPalette}
            aria-label="Open command palette"
            title="Search site (⌘K or /)"
          >
            <span aria-hidden="true">⌘K</span>
          </button>
          <label className="render-control">
            <span className="sr-only">Renderer</span>
            <select
              className="render-select"
              aria-label="Renderer"
              value={renderMode}
              onChange={(event) => {
                if (isRenderMode(event.target.value)) setRenderMode(event.target.value);
              }}
            >
              {renderModes.map((mode) => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
            </select>
          </label>
          <button
            type="button"
            className="plain-button icon-control"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          >
            <span aria-hidden="true">{theme === "dark" ? "☼" : "◐"}</span>
          </button>
          <button
            type="button"
            className="plain-button icon-control menu-toggle"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            aria-controls="site-navigation"
            aria-label={menuOpen ? "Close navigation" : "Open navigation"}
            title={menuOpen ? "Close navigation" : "Open navigation"}
          >
            <span aria-hidden="true">{menuOpen ? "×" : "≡"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function SectionHeading({
  index,
  label,
  title,
  description,
  scene,
}: {
  index: string;
  label: string;
  title: string;
  description: string;
  scene: AsciiSceneName;
}) {
  return (
    <header className="page-heading">
      <div className="heading-copy">
        <p className="label"><span>{index}</span>{label}</p>
        <h1>{title}</h1>
        <p className="page-intro">{description}</p>
      </div>
      <AsciiScene className={`heading-field art-${scene}`} scene={scene} />
    </header>
  );
}

function AsciiDivider() {
  return <div className="ascii-divider" aria-hidden="true"><span> . : - = + * # % @ </span><i /><span> @ % # * + = - : . </span></div>;
}

function SocialIcon({ label }: { label: string }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (label === "Email") return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="1" /><path d="m4 7 8 6 8-6" /></svg>;
  if (label === "LinkedIn") return <svg {...common}><path d="M6.5 9.5v8M6.5 6.5v.01M10.5 17.5v-8M10.5 13c0-2.2 1.3-3.5 3.3-3.5 2.1 0 3.2 1.4 3.2 4v4" /><rect x="3" y="3" width="18" height="18" rx="2" /></svg>;
  if (label === "GitHub") return <svg {...common}><path d="M9 19c-4.4 1.4-4.4-2.2-6.2-2.7M15 22v-3.5a3 3 0 0 0-.8-2.3c2.7-.3 5.5-1.3 5.5-6a4.7 4.7 0 0 0-1.3-3.3 4.4 4.4 0 0 0-.1-3.3s-1-.3-3.4 1.3a11.8 11.8 0 0 0-6.2 0C6.3 3.3 5.3 3.6 5.3 3.6a4.4 4.4 0 0 0-.1 3.3 4.7 4.7 0 0 0-1.3 3.3c0 4.7 2.8 5.7 5.5 6A3 3 0 0 0 8.6 18.5V22" /></svg>;
  return <svg {...common}><path d="M5 4 19 20M19 4 5 20M7.5 4H5l11.5 16H19" /></svg>;
}

function HomePage() {
  const featuredWork: { index: string; title: string; description: string; to: string; external?: boolean; tag: string }[] = [
    {
      index: "01",
      title: "EchoSphere",
      description: "Emotional-companion robot built with a partner company: I lead the six-person hardware, software, and electronics team.",
      to: "/projects/echosphere",
      tag: "Team lead",
    },
    {
      index: "02",
      title: "CRT Lab",
      description: "Local-first browser signal workstation for routing patterns, media, and emulation through an adjustable CRT display.",
      to: "/projects/crt-lab",
      tag: "Live V1",
    },
    {
      index: "03",
      title: "Vault RAG",
      description: "Fully local hybrid retrieval over 623 notes: recall@5 0.95 and MRR 0.81 on a 40-question eval, p50 under 9 ms.",
      to: "/projects/rag-assistant",
      tag: "Measured",
    },
    {
      index: "04",
      title: "Hermes Agent",
      description: "Always-on Mac mini operations agent for daily briefs, memory, scheduled routines, and multi-model routing.",
      to: "/projects/hermes-agent",
      tag: "Active build",
    },
  ];
  const hermesBand = "░░▒▒▓▓████".repeat(4);
  const hermesMid = "░▒▓█▓▒░".repeat(6);
  const hermesLow = "████▓▓▒▒░░".repeat(4);

  return (
    <>
      <section className="hero section-shell">
        <div className="hero-copy">
          <p className="label">Computer Engineering</p>
          <h1 aria-label="Ayush Madhukar"><span>Ayush</span><span>Madhukar</span></h1>
          <div className="hero-socials" aria-label="Contact links">
            {socialLinks.map((link) => <a className="hero-social-link" key={link.label} href={link.href} target={link.external ? "_blank" : undefined} rel={link.external ? "noreferrer" : undefined} aria-label={link.label} title={link.label}><SocialIcon label={link.label} /></a>)}
          </div>
          <p className="hero-deck">{homeContent.intro}</p>
          <div className="hero-actions"><Link className="button primary" to="/projects">Projects</Link><Link className="button" to="/about">About</Link></div>
          <SpotifyHomeSignal />
        </div>
        <AsciiOscilloscope />
        <aside className="hero-index" aria-label="Primary interests">
          <p className="label">Topics</p>
          <ol>{homeContent.topics.map((topic, index) => <li key={topic}><span>0{index + 1}</span>{topic}</li>)}</ol>
          <p>Bay Area, California</p>
        </aside>
      </section>
      <PhosphorLedger posts={journalPosts} />
      <section className="home-index section-shell" aria-labelledby="featured-title">
        <AsciiDivider />
        <div className="section-title section-title-split">
          <div>
            <p className="label">Selected work</p>
            <h2 id="featured-title">Featured</h2>
          </div>
          <Link className="text-link" to="/projects">All {projectArticles.length} projects <span aria-hidden="true">↗</span></Link>
        </div>
        <div className="index-list">
          {featuredWork.map((item) => (
            <motion.div key={item.title} whileHover={{ x: 6 }} transition={{ duration: 0.14 }}>
              {item.external ? (
                <a href={item.to} className="index-row">
                  <span>{item.index}</span>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <i aria-hidden="true">↗</i>
                </a>
              ) : (
                <Link to={item.to} className="index-row">
                  <span>{item.index}</span>
                  <h3>{item.title}</h3>
                  <p>{item.description}</p>
                  <i aria-hidden="true">↗</i>
                </Link>
              )}
            </motion.div>
          ))}
        </div>
      </section>
      <section className="current section-shell">
        <div className="current-art" aria-hidden="true"><span>{hermesBand}</span><span>{hermesMid}</span><span>{hermesLow}</span></div>
        <div><p className="label">Current</p><h2>{homeContent.current.title}</h2></div>
        <p>{homeContent.current.description}</p>
        <Link className="text-link" to="/projects/hermes-agent">Hermes <span aria-hidden="true">↗</span></Link>
      </section>
    </>
  );
}

function statusLabel(stage: ProjectStage) {
  if (stage === "in-progress") return "In progress";
  if (stage === "planned") return "Planned";
  return "Deployed / shipped";
}

function ProjectCard({ project, index }: { project: ProjectArticle; index: number }) {
  const liveExternal = Boolean(project.liveUrl && (project.liveUrl.startsWith("http") || project.liveUrl.startsWith("/ai")));
  return (
    <motion.div initial={false} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ delay: index * 0.04 }}>
      <article className={`project-row project-row-${project.stage} ${project.featured ? "project-row-featured" : ""}`}>
        <div className="project-index" aria-hidden="true"><span>0{index + 1}</span><i>░▒▓█</i></div>
        <div className="project-main">
          <div className="project-meta"><span className={`status status-${project.stage}`}>{statusLabel(project.stage)}</span><span>{project.year}</span></div>
          <Link className="project-card-hit" to={`/projects/${project.slug}`}>
            <h2>{project.title}</h2>
            <p>{project.summary}</p>
          </Link>
        </div>
        <div className="project-detail">
          <ul className="tag-list" aria-label={`${project.title} technologies`}>{project.stack.map((tool) => <li key={tool}>{tool}</li>)}</ul>
          <div className="project-card-links">
            <span className="project-availability">{project.statusNote}</span>
            <span className="project-quick-actions">
              {project.liveUrl ? (
                liveExternal ? (
                  <a className="project-quick-link" href={project.liveUrl} target={project.liveUrl.startsWith("http") ? "_blank" : undefined} rel={project.liveUrl.startsWith("http") ? "noreferrer" : undefined}>
                    Live ↗
                  </a>
                ) : (
                  <Link className="project-quick-link" to={project.liveUrl}>Live ↗</Link>
                )
              ) : null}
              {project.sourceUrl ? (
                <a className="project-quick-link" href={project.sourceUrl} target="_blank" rel="noreferrer">
                  Source ↗
                </a>
              ) : null}
              <Link className="project-link-label" to={`/projects/${project.slug}`}>Read article <span aria-hidden="true">↗</span></Link>
            </span>
          </div>
        </div>
      </article>
    </motion.div>
  );
}

function ProjectPage({ project }: { project: ProjectArticle }) {
  const { html } = useArticleBody("projects", project.slug);
  const links = [
    project.liveUrl ? { label: project.liveLabel ?? "Open live project", href: project.liveUrl, external: project.liveUrl.startsWith("http") || project.liveUrl.startsWith("/ai") } : null,
    project.sourceUrl ? { label: project.sourceLabel ?? "View source", href: project.sourceUrl, external: true } : null,
  ].filter(Boolean) as { label: string; href: string; external: boolean }[];
  return (
    <section className="section-shell page-section project-page project-page-article">
      <Link className="back-link" to="/projects">← All projects</Link>
      <div className="project-page-header">
        <p className="label">Project / {project.year}</p>
        <div className="project-meta"><span className={`status status-${project.stage}`}>{statusLabel(project.stage)}</span><span>{project.statusNote}</span></div>
        <h1>{project.title}</h1>
        <p className="article-summary">{project.summary}</p>
      </div>
      <div className="project-page-content">
        <aside className="project-facts" aria-label={`${project.title} facts`}>
          <div><p className="label">Stage</p><p>{statusLabel(project.stage)}</p></div>
          <div><p className="label">Status</p><p>{project.statusNote}</p></div>
          <div><p className="label">Year</p><p>{project.year}</p></div>
          <div><p className="label">Stack</p><ul className="tag-list" aria-label={`${project.title} technologies`}>{project.stack.map((tool) => <li key={tool}>{tool}</li>)}</ul></div>
          {links.length ? <div><p className="label">Links</p><ul className="project-fact-links">{links.map((link) => link.external ? <li key={link.href}><a className="text-link" href={link.href} target="_blank" rel="noreferrer">{link.label} ↗</a></li> : <li key={link.href}><Link className="text-link" to={link.href}>{link.label} ↗</Link></li>)}</ul></div> : null}
        </aside>
        <article className="article-body article-markdown" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </section>
  );
}

function ProjectDetailRoute() {
  const { slug } = useParams();
  const project = slug ? findProjectArticle(slug) : undefined;
  return project ? <Suspense fallback={<p className="label">Loading project…</p>}><ProjectPage project={project} /></Suspense> : <NotFoundPage />;
}

function ProjectsPage() {
  const groups: { stage: ProjectStage; label: string; jumpLabel: string; description: string }[] = [
    { stage: "deployed", label: "Deployed / Shipped", jumpLabel: "Deployed", description: "Public work with a live surface or released source." },
    { stage: "in-progress", label: "In Progress", jumpLabel: "In progress", description: "Active systems and prototypes being built now." },
    { stage: "planned", label: "Planned", jumpLabel: "Planned", description: "Forward-looking concepts that are not released." },
  ];
  return (
    <section className="section-shell page-section">
      <SectionHeading index="01" label="Projects" title="Projects" description="A status-driven index of the systems, tools, and experiments worth following." scene="projects" />
      <nav className="project-status-jumps" aria-label="Project lifecycle sections">{groups.map((group) => <a key={group.stage} href={`#project-${group.stage}`}><span>{group.jumpLabel}</span><small>{projectsByStage(group.stage).length} entries</small><i aria-hidden="true">↓</i></a>)}</nav>
      <div className="project-status-groups">{groups.map((group) => {
        const entries = projectsByStage(group.stage);
        return <section className={`project-status-group project-status-group-${group.stage}`} id={`project-${group.stage}`} key={group.stage} aria-labelledby={`project-${group.stage}-title`}><header className="project-status-header"><div><p className="label">Lifecycle</p><h2 id={`project-${group.stage}-title`}>{group.label}</h2><p>{group.description}</p></div></header><div className="project-list">{entries.map((project, index) => <ProjectCard key={project.slug} project={project} index={index} />)}</div></section>;
      })}</div>
    </section>
  );
}

const gearStatusFilters = ["all", "active", "lent", "stored", "sale-planned", "available"] as const;
type GearStatusFilter = (typeof gearStatusFilters)[number];

function categoryAnchor(name: string) {
  return `gear-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
}

function GearPage() {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<GearStatusFilter>("all");
  const productCount = gearCategories.reduce((count, category) => count + category.items.length, 0);
  const needle = query.trim().toLowerCase();

  const filteredCategories = gearCategories
    .map((category) => ({
      ...category,
      items: category.items.filter((item) => {
        if (statusFilter !== "all" && item.status !== statusFilter) return false;
        if (!needle) return true;
        return `${item.name} ${item.role ?? ""} ${item.note} ${category.category}`.toLowerCase().includes(needle);
      }),
    }))
    .filter((category) => category.items.length > 0);

  const visibleCount = filteredCategories.reduce((count, category) => count + category.items.length, 0);

  return (
    <section className="section-shell page-section">
      <SectionHeading
        index="02"
        label="Gear"
        title="Gear"
        description={`A working index of the ${productCount} core devices and tools in my loadout. I leave smaller accessories and network hardware out; open any row for the role, configuration, or reason each system stays.`}
        scene="gear"
      />
      <div className="gear-toolbar" role="region" aria-label="Filter gear">
        <div className="gear-toolbar-top">
          <input
            type="search"
            className="gear-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={`Search ${productCount} devices by name, role, or spec…`}
            aria-label="Search gear"
          />
          <div className="gear-status-pills" role="group" aria-label="Filter by status">
            {gearStatusFilters.map((status) => (
              <button
                key={status}
                type="button"
                className={statusFilter === status ? "is-active" : undefined}
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {status === "all" ? "All" : status === "sale-planned" ? "Sale" : status}
              </button>
            ))}
          </div>
          <span className="gear-count" aria-live="polite">
            {visibleCount} / {productCount}
          </span>
        </div>
        <nav className="gear-jumps" aria-label="Gear categories">
          {filteredCategories.map((category) => (
            <a key={category.category} href={`#${categoryAnchor(category.category)}`}>
              <span>{category.category}</span>
              <small>{category.items.length}</small>
            </a>
          ))}
        </nav>
      </div>
      {filteredCategories.length === 0 ? (
        <div className="gear-empty">
          <p>No gear matches “{query}”.</p>
          <button
            type="button"
            className="button"
            onClick={() => {
              setQuery("");
              setStatusFilter("all");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="gear-categories">
          {filteredCategories.map((category, categoryIndex) => (
            <motion.section
              className="gear-category"
              id={categoryAnchor(category.category)}
              key={category.category}
              initial={false}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ delay: categoryIndex * 0.04 }}
            >
              <div className="gear-category-heading">
                <h2>{category.category}</h2>
                <span>{category.items.length} products</span>
              </div>
              <div className="gear-table">
                {category.items.map((item) => (
                  <Link
                    className="gear-row"
                    key={`${category.category}-${item.name}`}
                    to={`/gear/${gearSlug(category.category, item.name)}`}
                    aria-label={`Open ${item.name} gear page`}
                  >
                    <span className="gear-name">{item.name}</span>
                    <span className="gear-role">{item.role ?? "—"}</span>
                    <span className={`gear-status gear-status-${item.status}`}>{item.status.replace("-", " ")}</span>
                  </Link>
                ))}
              </div>
            </motion.section>
          ))}
        </div>
      )}
    </section>
  );
}

const relatedGearPages: Record<string, { label: string; to: string }[]> = {
  [gearSlug("Computers", "Apple Mac mini (M4, 2024)")]: [{ label: "Read the Hermes case study", to: "/projects/hermes-agent" }],
  [gearSlug("Computers", "Lenovo ThinkStation P520")]: [{ label: "Read the P520 GPU passthrough journal", to: "/journal/gpu-passthrough-p520" }, { label: "Read the school VM journal", to: "/journal/school-vm-p520" }],
  [gearSlug("Computers", "Panasonic Let's Note SV1")]: [{ label: "Read the Arch daily-driver journal", to: "/journal/arch-daily-driver" }],
  [gearSlug("Computers", "Creekwood")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "ASUS ROG Zephyrus G14")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "Dell Alienware m16 (Ryzen 9, GeForce RTX 4080)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "ASUS ROG Flow Z13 (2025)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "Engineering Desktop (Radeon RX 6600)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "SFF PC (Ryzen 5 5600, Radeon RX 9070 XT)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "SFF PC (Ryzen 5 3600, Radeon RX 9060 XT)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "Desktop PC (Core i9-12900K, GeForce RTX 4080)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Computers", "ASUS Vivobook Pro 15 (OLED, RTX 4050)")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Gaming", "Valve Steam Deck OLED")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Gaming", "ASUS ROG Ally")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
  [gearSlug("Gaming", "Retroid Pocket Nova")]: [{ label: "Read the gaming fleet benchmark", to: "/journal/gaming-fleet-roundup" }],
};

function GearDetailPage() {
  const { slug } = useParams();
  const gear = slug ? findGearItem(slug) : undefined;
  if (!gear) return <NotFoundPage />;
  const related = relatedGearPages[gearSlug(gear.category, gear.item.name)] ?? [];
  const heroSubtitle = gear.item.role ?? `${gear.category} · ${gear.item.status.replace("-", " ")}`;
  return <section className="section-shell page-section gear-detail-page"><Link className="article-back" to="/gear">← All gear</Link><SectionHeading index="02 / GEAR" label={gear.category} title={gear.item.name} description={heroSubtitle} scene="gear" /><div className="gear-detail-grid"><div><p className="label">Status</p><p className={`gear-detail-status gear-status-${gear.item.status}`}>{gear.item.status.replace("-", " ")}</p></div><div><p className="label">Category</p><p>{gear.category}</p></div><div><p className="label">Related pages</p>{related.length ? <ul className="gear-related-links">{related.map((link) => <li key={link.to}><Link className="text-link" to={link.to}>{link.label} ↗</Link></li>)}</ul> : <p className="gear-detail-muted">No dedicated notes yet.</p>}</div></div><article className="gear-detail-note"><p className="label">Field note</p><p>{gear.item.note}</p></article><Link className="button" to="/gear">Back to Gear</Link></section>;
}

function subscribeToCalendar() {
  return () => {};
}

function DailyCalendar() {
  const interactive = useSyncExternalStore(subscribeToCalendar, () => true, () => false);
  const placeholder = <p className="label">Daily journal</p>;
  return interactive
    ? <Suspense fallback={placeholder}><JournalCalendar /></Suspense>
    : placeholder;
}

function JournalPage() {
  return <section className="section-shell page-section"><SectionHeading index="03" label="Journal" title="Journal" description="Daily logs and curated field notes on building, configuring, and understanding things." scene="systems" /><div className="journal-intro"><p>Every logged day is on the calendar below — weekly, monthly, or yearly. Hover or open a marked day, or open a whole week for its review. Longer articles and field notes follow.</p></div><DailyCalendar /><div className="journal-list">{journalPosts.map((post, index) => <motion.article className="writeup-row" key={post.slug} initial={false} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ delay: index * 0.04 }}><Link className="writeup-link" to={`/journal/${post.slug}`}><div className="writeup-meta"><time dateTime={post.date}>{post.date}</time><ul className="tag-list">{post.tags.map((tag) => <li key={tag}>{tag}</li>)}</ul></div><div className="writeup-main"><h2>{post.title}</h2><p>{post.summary}</p></div><span className="writeup-arrow" aria-hidden="true">↗</span></Link></motion.article>)}</div></section>;
}

function JournalArticlePage({ post }: { post: JournalPost }) {
  const { html, headings, minutes } = useArticleBody("journal", post.slug);
  const position = journalPosts.findIndex((entry) => entry.slug === post.slug);
  const newer = position > 0 ? journalPosts[position - 1] : undefined;
  const older = position >= 0 && position + 1 < journalPosts.length ? journalPosts[position + 1] : undefined;
  const sections = headings.filter((heading) => heading.level === 2);

  return (
    <section className="section-shell page-section article-page">
      <Link className="article-back" to="/journal">← All journal entries</Link>
      <header className="article-header">
        <div className="article-meta">
          <p className="label"><time dateTime={post.date}>{post.date}</time></p>
          <span className="article-dot" aria-hidden="true" />
          <p className="label">{minutes} min read</p>
        </div>
        <h1>{post.title}</h1>
        <p className="article-summary">{post.summary}</p>
        <ul className="tag-list">{post.tags.map((tag) => <li key={tag}>{tag}</li>)}</ul>
      </header>
      {sections.length >= 5 ? (
        <nav className="article-toc" aria-label="Sections in this article">
          <span className="article-toc-label">In this article</span>
          <ol>
            {sections.map((heading, index) => (
              <li key={heading.id} className={sections.length % 2 === 1 && index === sections.length - 1 ? "is-wide" : undefined}>
                <a href={`#${heading.id}`}>{heading.text}</a>
              </li>
            ))}
          </ol>
        </nav>
      ) : null}
      <article className="article-body article-markdown" dangerouslySetInnerHTML={{ __html: html }} />
      {older || newer ? (
        <nav className="article-pager" aria-label="More journal entries">
          {older ? <Link className="article-pager-link" to={`/journal/${older.slug}`}><span className="label">← Previous</span><strong>{older.title}</strong></Link> : null}
          {newer ? <Link className="article-pager-link is-next" to={`/journal/${newer.slug}`}><span className="label">Next →</span><strong>{newer.title}</strong></Link> : null}
        </nav>
      ) : null}
      <a className="article-top" href="#main-content">↑ Back to top</a>
    </section>
  );
}

function AboutPage() {
  return (
    <section className="section-shell page-section">
      <SectionHeading index="04" label="About" title="About" description={aboutContent.intro} scene="about" />
      <div className="about-layout">
        <article className="about-story">{aboutContent.story.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}</article>
        <aside className="about-profile">
          <div className="ascii-monogram" aria-hidden="true"><pre>{String.raw` █████╗ ███╗   ███╗
██╔══██╗████╗ ████║
███████║██╔████╔██║
██╔══██║██║╚██╔╝██║
██║  ██║██║ ╚═╝ ██║
╚═╝  ╚═╝╚═╝     ╚═╝`}</pre></div>
          <p>Ayush Madhukar</p><span>Bay Area, California</span>
          <Link className="button about-resume-link" to="/resume">Resume / CV ↗</Link>
        </aside>
      </div>
      <div className="about-data">
        <section><p className="label">Education</p><dl>{aboutContent.education.map((entry) => <div key={entry.school}><dt>{entry.school}</dt><dd>{entry.program}</dd></div>)}</dl></section>
        <section><p className="label">Skills</p><ul className="large-tags">{aboutContent.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul></section>
        <section><p className="label">Interests</p><ul className="interest-list">{aboutContent.interests.map((interest) => <li key={interest}>{interest}</li>)}</ul></section>
      </div>
      <section className="about-contact" id="contact" aria-labelledby="about-contact-title">
        <div className="contact-intro"><p className="label">Contact</p><h2 id="about-contact-title">Want to talk?</h2><p>For project questions, collaborations, or a good hardware rabbit hole.</p></div>
        <div className="contact-stack">
          <pre className="contact-field" aria-hidden="true">{contactField}</pre>
          <div className="contact-links">{socialLinks.map((link) => <a key={link.label} href={link.href} target={link.external ? "_blank" : undefined} rel={link.external ? "noreferrer" : undefined}><span>{link.label}</span><strong>{link.handle}</strong><i aria-hidden="true">↗</i></a>)}</div>
        </div>
      </section>
      <Suspense fallback={<p className="label">Loading listening history…</p>}><TasteSection /></Suspense>
    </section>
  );
}

function SpotifyHomeSignal() {
  const { playback, requestFailed } = useSpotifyPlayback();
  const [now, setNow] = useState(Date.now);
  const playing = !requestFailed && playback?.isPlaying === true;
  useEffect(() => {
    if (!playing) return;
    const tick = window.setInterval(() => {
      if (document.visibilityState === "visible") setNow(Date.now());
    }, 1_000);
    return () => window.clearInterval(tick);
  }, [playing]);

  const progress = playback && !requestFailed ? playbackProgress(playback, now) : null;
  const hasTrack = Boolean(playback?.configured && playback.title);
  const status = requestFailed ? "offline" : playback?.state === "playing" ? "live" : playback?.state === "recent" ? "recent" : "standby";
  const label = playing ? "Now listening" : requestFailed && hasTrack ? "Last known track"
    : playback?.state === "recent" ? "Last listened" : "Audio signal";
  const fallback = requestFailed ? "Listening activity is temporarily unavailable." : playback === null ? "Checking Spotify…" : !playback.configured ? "Spotify is not connected." : playback.state === "idle" ? "Nothing has played recently." : "Listening activity is temporarily unavailable.";
  const content = (
    <>
      <span className="spotify-home-fallback" aria-hidden="true">
        {playback?.artwork ? <SpotifyArtwork artwork={playback.artwork} album={playback.album} compact /> : "♪"}
      </span>
      <span className="spotify-home-copy">
        <span className="spotify-home-meta"><span>{label}</span><i>{status}</i></span>
        {hasTrack ? <>
          <strong>{playback?.title}</strong>
          <small>{playback?.artists?.join(", ") || playback?.album || "Spotify"}</small>
        </> : <><strong>Spotify</strong><small>{fallback}</small></>}
      </span>
      {progress !== null && (
        <span
          className="spotify-home-progress"
          role="progressbar"
          aria-label="Track progress"
          aria-live="off"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
        >
          <i style={{ width: `${progress}%` }} />
        </span>
      )}
      <span className="spotify-home-arrow" aria-hidden="true">↗</span>
    </>
  );
  return playback?.url ? <a className="spotify-home-signal is-linked" href={playback.url} target="_blank" rel="noreferrer" aria-live="polite">{content}</a> : <div className="spotify-home-signal" aria-live="polite">{content}</div>;
}

function NotFoundPage() {
  return <section className="section-shell not-found"><p className="label">404</p><h1>Not found</h1><p>The requested page does not exist.</p><Link className="button primary" to="/">Home</Link></section>;
}

const FOOTER_TEXTURE = Array.from({ length: 24 }, () => "░▒▓█▓▒░").join(" · ");

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-texture" aria-hidden="true">{FOOTER_TEXTURE}</div>
      <div className="section-shell footer-inner">
        <p>AYUMAD.ME</p>
        <p>2026</p>
        <nav aria-label="Footer links">
          <a href="/status">Status</a>
          <a href="/dashboard">Dashboard</a>
          <a href="/ai">AI Curriculum</a>
          <Link to="/renderer">Renderer</Link>
          <Link to="/resume">Resume</Link>
          <a href="https://github.com/ayumad" target="_blank" rel="noreferrer">GitHub ↗</a>
          <a href="mailto:Ayumadbro123@gmail.com">Email ↗</a>
        </nav>
      </div>
    </footer>
  );
}

function LegacyWriteupRedirect() {
  const { slug } = useParams();
  return <Navigate to={slug ? `/journal/${slug}` : "/journal"} replace />;
}

export function RoutedSite() {
  const location = useLocation();
  const { renderMode, setRenderMode } = useRendererPreference();
  const { theme, toggleTheme } = useThemePreference();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const path = location.pathname;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        return;
      }
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
        event.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <RenderModeContext.Provider value={renderMode}>
      <MotionConfig reducedMotion="user">
        <RouteEffects />
        <ParticleField />
        <div className="dither-wash" aria-hidden="true" />
        <div className="render-overlay" aria-hidden="true" />
        <a className="skip-link" href="#main-content">Skip to content</a>
        <Header
          path={path}
          renderMode={renderMode}
          setRenderMode={setRenderMode}
          theme={theme}
          toggleTheme={toggleTheme}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main id="main-content" tabIndex={-1}>
          <div className="route-frame" key={path}>
            <Routes>
              <Route path="/" element={<SpotifyPlaybackProvider><HomePage /></SpotifyPlaybackProvider>} />
              <Route path="/projects" element={<ProjectsPage />} />
              <Route path="/projects/hermes" element={<Navigate to="/projects/hermes-agent" replace />} />
              <Route path="/projects/daily-brief" element={<Navigate to="/projects/hermes-agent" replace />} />
              <Route path="/projects/owlbot" element={<Navigate to="/projects" replace />} />
              <Route path="/projects/delulubot" element={<Navigate to="/projects" replace />} />
              <Route path="/projects/audio-visualization" element={<Navigate to="/projects" replace />} />
              <Route path="/projects/:slug" element={<ProjectDetailRoute />} />
              <Route path="/gear" element={<GearPage />} />
              <Route path="/gear/:slug" element={<GearDetailPage />} />
              <Route path="/journal" element={<JournalPage />} />
              <Route path="/journal/:slug" element={<JournalArticleRoute />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/resume" element={<ResumePage />} />
              <Route path="/renderer" element={
                <Suspense fallback={<p className="label">Loading renderer…</p>}>
                  <SpotifyPlaybackProvider><RendererPage /></SpotifyPlaybackProvider>
                </Suspense>
              } />
              <Route path="/taste" element={<Navigate to="/about#taste" replace />} />
              <Route path="/showcase" element={<Navigate to="/projects" replace />} />
              <Route path="/systems" element={<Navigate to="/projects" replace />} />
              <Route path="/now" element={<Navigate to="/projects" replace />} />
              <Route path="/hermes" element={<Navigate to="/projects/hermes-agent" replace />} />
              <Route path="/contact" element={<Navigate to="/about#contact" replace />} />
              <Route path="/writeups" element={<Navigate to="/journal" replace />} />
              <Route path="/writeups/:slug" element={<LegacyWriteupRedirect />} />
              <Route path="/blog" element={<Navigate to="/journal" replace />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </div>
        </main>
        <Footer />
        {paletteOpen ? (
          <CommandPalette
            onClose={() => setPaletteOpen(false)}
            renderMode={renderMode}
            setRenderMode={setRenderMode}
            theme={theme}
            toggleTheme={toggleTheme}
          />
        ) : null}
      </MotionConfig>
    </RenderModeContext.Provider>
  );
}

function JournalArticleRoute() {
  const { slug } = useParams();
  const post = slug ? findJournalPost(slug) : undefined;
  return post ? <Suspense fallback={<p className="label">Loading article…</p>}><JournalArticlePage post={post} /></Suspense> : <NotFoundPage />;
}

export default function App() {
  if (typeof window !== "undefined") migrateLegacyHash();
  return <BrowserRouter><RoutedSite /></BrowserRouter>;
}
