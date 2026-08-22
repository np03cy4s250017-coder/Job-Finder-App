import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'

export interface LegalSection {
  readonly title: string
  readonly paragraphs: readonly string[]
}

export interface LegalDocumentProps {
  readonly eyebrow: string
  readonly title: string
  readonly summary: string
  readonly sections: readonly LegalSection[]
}

export function LegalDocument({ eyebrow, title, summary, sections }: LegalDocumentProps) {
  return (
    <main id="main" className="page-shell legal-page" tabIndex={-1}>
      <Link className="back-link" to="/register">
        <ArrowLeft size={18} aria-hidden="true" /> Back to registration
      </Link>
      <header className="legal-header">
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p>{summary}</p>
        <p className="legal-effective-date">Effective 22 August 2026</p>
      </header>
      <article className="legal-document">
        {sections.map((section) => (
          <section key={section.title}>
            <h2>{section.title}</h2>
            {section.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          </section>
        ))}
      </article>
    </main>
  )
}
