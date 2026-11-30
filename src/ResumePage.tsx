import { Link } from "react-router-dom";
import { aboutContent, socialLinks } from "./siteContent";
import { projectArticles } from "./projectContent";

const selectedSlugs = [
  "crt-lab",
  "ai-engineering-curriculum",
  "g14-controls",
  "hermes-agent",
  "homelab",
  "ayumad-me",
];

const skillGroups = [
  { label: "Languages", items: ["Python", "C", "C++", "TypeScript", "SQL", "Bash", "QML"] },
  { label: "Systems & Infra", items: ["Linux (Arch / Ubuntu)", "Proxmox VE", "ZFS", "Docker", "Tailscale", "GPU Passthrough", "Git"] },
  { label: "AI & Tooling", items: ["LLM & Agent Systems", "MCP", "RAG / Embeddings", "Ollama", "Multi-Model Routing"] },
  { label: "Web & Signal", items: ["React", "Vite", "HTML/CSS", "Canvas", "Web Audio"] },
];

// Wording mirrors ~/workspace/resumes/RESUME_FACTS.md; don't add claims that aren't verified there.
const experience = [
  {
    org: "EchoSphere — ACM × IPMD",
    title: "Project Lead",
    dates: "Sep 2026 – Present",
    bullets: [
      "Lead a 12-week client-facing build with a partner company; run weekly check-ins and own integration.",
      "Designed the software path: ESP32 firmware, a state machine, and a cloud API client plus an offline fallback.",
      "Own build plan, BOM/budget, and integration across a 6-person hardware/software/electronics team.",
    ],
  },
  {
    org: "ACM @ SJSU",
    title: "Workshop Coordinator",
    dates: "2026 – Present",
    bullets: [
      "Designed and taught a four-part agentic AI curriculum: model landscape, context engineering, local agents, and MCP.",
      "Built live demos and runnable examples; ran LinkedIn 101 and a Python workshop with NSDC.",
    ],
  },
];

export default function ResumePage() {
  const highlighted = selectedSlugs
    .map((slug) => projectArticles.find((project) => project.slug === slug))
    .filter((project): project is NonNullable<typeof project> => Boolean(project));

  return (
    <section className="section-shell page-section resume-page">
      <div className="resume-toolbar">
        <Link className="article-back" to="/about">← About</Link>
        <button type="button" className="button primary" onClick={() => window.print()}>
          Print / Save PDF
        </button>
      </div>

      <article className="resume-sheet">
        <header className="resume-header">
          <div>
            <p className="label">Curriculum Vitae</p>
            <h1>Ayush Madhukar</h1>
            <p className="resume-subtitle">Computer Engineering · Bay Area, California</p>
          </div>
          <ul className="resume-contacts">
            {socialLinks.map((link) => (
              <li key={link.label}>
                <a
                  href={link.href}
                  target={link.external ? "_blank" : undefined}
                  rel={link.external ? "noreferrer" : undefined}
                >
                  <span>{link.label}</span>
                  <strong>{link.handle}</strong>
                </a>
              </li>
            ))}
            <li>
              <Link to="/">
                <span>Web</span>
                <strong>ayumad.me</strong>
              </Link>
            </li>
          </ul>
        </header>

        <section className="resume-section" aria-labelledby="resume-summary">
          <h2 id="resume-summary">Summary</h2>
          <p>{aboutContent.intro}</p>
        </section>

        <section className="resume-section" aria-labelledby="resume-education">
          <h2 id="resume-education">Education</h2>
          <div className="resume-edu-list">
            <div className="resume-row">
              <div>
                <h3>San José State University</h3>
                <p>B.S. Computer Engineering · Expected December 2027</p>
              </div>
              <span className="resume-meta">Jan 2024 – Present</span>
            </div>
            <div className="resume-row">
              <div>
                <h3>Foothill College</h3>
                <p>A.S. Computer Science · Co-president, Data Science &amp; AI Club</p>
              </div>
              <span className="resume-meta">2022 – Jan 2024</span>
            </div>
          </div>
        </section>

        <section className="resume-section" aria-labelledby="resume-experience">
          <h2 id="resume-experience">Experience</h2>
          <div className="resume-edu-list">
            {experience.map((role) => (
              <div className="resume-row" key={role.org}>
                <div>
                  <h3>{role.org}</h3>
                  <p>{role.title}</p>
                  <ul className="resume-bullets">
                    {role.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
                  </ul>
                </div>
                <span className="resume-meta">{role.dates}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="resume-section" aria-labelledby="resume-projects">
          <h2 id="resume-projects">Selected Systems &amp; Projects</h2>
          <div className="resume-projects">
            {highlighted.map((project) => (
              <div className="resume-project" key={project.slug}>
                <div className="resume-project-head">
                  <h3>
                    <Link to={`/projects/${project.slug}`}>{project.title}</Link>
                  </h3>
                  <span className="resume-meta">{project.statusNote} · {project.year}</span>
                </div>
                <p>{project.summary}</p>
                <div className="resume-project-foot">
                  <ul className="tag-list">
                    {project.stack.map((tech) => <li key={tech}>{tech}</li>)}
                  </ul>
                  <span className="resume-project-links">
                    {project.liveUrl ? (
                      <a href={project.liveUrl} target={project.liveUrl.startsWith("http") ? "_blank" : undefined} rel={project.liveUrl.startsWith("http") ? "noreferrer" : undefined}>
                        Live ↗
                      </a>
                    ) : null}
                    {project.sourceUrl ? (
                      <a href={project.sourceUrl} target="_blank" rel="noreferrer">
                        Source ↗
                      </a>
                    ) : null}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="resume-section" aria-labelledby="resume-skills">
          <h2 id="resume-skills">Technical Skills</h2>
          <dl className="resume-skills">
            {skillGroups.map((group) => (
              <div key={group.label}>
                <dt>{group.label}</dt>
                <dd>{group.items.join(" · ")}</dd>
              </div>
            ))}
          </dl>
        </section>
      </article>
    </section>
  );
}
