import type { ReactNode } from 'react'

const sections = [
  { id: 'brief', title: 'Brief' },
  { id: 'deadline', title: 'Deadline' },
  { id: 'assignments', title: 'Assignments' },
] as const

type SectionId = (typeof sections)[number]['id']

export function EmailWorkspace({ content = {} }: { content?: Partial<Record<SectionId, ReactNode>> }) {
  return (
    <>
      <h1 className="mb-5 text-2xl font-semibold">Email workspace</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {sections.map(({ id, title }) => (
          <section key={id} aria-labelledby={id} className="rounded-lg border border-line bg-white p-5">
            <h2 id={id} className="mb-2 text-lg font-semibold">{title}</h2>
            {content[id] ?? <p className="text-sm text-muted">Placeholder. Email data is unavailable.</p>}
          </section>
        ))}
      </div>
    </>
  )
}
