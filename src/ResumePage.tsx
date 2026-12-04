import { Link } from "react-router-dom";
import { socialLinks } from "./siteContent";
import { projectArticles } from "./projectContent";

const RESUME_SUMMARY =
  "Computer engineering student building software across agent systems, web apps, embedded devices, and Linux infrastructure. Led a six-person IPMD robotics build and authored ACM's five-part agentic-AI series.";

const selectedSlugs = [
  "crt-lab",
  "ai-engineering-curriculum",
  "g14-controls",
  "rag-assistant",
  "homelab",
  "ayumad-me",
];

const skillGroups = [
  { label: "Languages", items: ["Python", "C", "C++", "TypeScript", "SQL", "Bash", "QML"] },
  { label: "Systems & Infra", items: ["Linux (Arch / Ubuntu)", "Proxmox VE", "ZFS", "Docker", "Tailscale", "GPU Passthrough", "Git"] },
  { label: "AI & Tooling", items: ["LLM & Agent Systems", "MCP", "RAG / Embeddings", "Ollama", "Model Routing", "Evaluation"] },
  { label: "Web & Signal", items: ["React", "Vite", "HTML/CSS", "Canvas / WebGL", "Vitest", "Playwright"] },
];

// Wording mirrors ~/workspace/resumes/RESUME_FACTS.md; don't add claims that aren't verified there.
const experience = [
  {
    org: "Independent Engineer",
    title: "Full-stack software and agent tooling",
    dates: "2024 – Present",
    bullets: [
      "Run and extend Hermes, an open-source agent runtime, with custom skills, MCP servers, and 10+ scheduled jobs.",
      "Built a FastMCP stdio server exposing Marketplace search and listing lookup as typed tools; validated in the MCP Inspector.",
      "Hardened scraper extraction with network-idle waits and line-based parsing.",
    ],
  },
  {
    org: "EchoSphere — ACM × IPMD",
    title: "Project Lead",
    dates: "Sep – Nov 2026",
    bullets: [
      "Led a six-person team and owned the software track on a 12-week IPMD client build.",
      "Set repo conventions and sprint cadence; ran weekly subteam and company check-ins.",
      "Defined the cloud interface and an offline fallback so the pending API could not block integration.",
    ],
  },
  {
    org: "ACM @ SJSU",
    title: "Workshop Coordinator · Agentic AI Series",
    dates: "2026 – Present",
    bullets: [
      "Authored a five-part agentic-AI series: model landscape, using AI well, local AI, MCP 101, and vibecoding.",
      "Built live demos and runnable examples; co-ran LinkedIn 101 and a Python workshop with NSDC.",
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
          <p>{RESUME_SUMMARY}</p>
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
