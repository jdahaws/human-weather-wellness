import type { SourcedPoint, WhyItMattersContent } from "../../../schemas/why-it-matters";

function Refs({ point, content }: { point: SourcedPoint; content: WhyItMattersContent }) {
  return (
    <>
      {point.sources.map((i) => (
        <a
          key={i}
          href={content.sources[i].url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Source ${i + 1}: ${content.sources[i].label}`}
          className="ml-1 font-mono text-[11px] text-[#8f3d1e] hover:underline"
        >
          [{i + 1}]
        </a>
      ))}
    </>
  );
}

export function WhyItMatters({ content }: { content: WhyItMattersContent }) {
  const columns = [
    { heading: "Well established", points: content.established },
    { heading: "Less certain", points: content.uncertain },
    { heading: "What can help", points: content.helps },
  ];
  return (
    <section id="why-it-matters" className="surface-card rounded-2xl p-5 sm:p-6">
      <h2 className="font-serif text-2xl font-bold text-[var(--color-ink)]">{content.title}</h2>
      <p className="mt-2 max-w-3xl text-base leading-relaxed text-[var(--color-ink)]">
        {content.intro.text}
        <Refs point={content.intro} content={content} />
      </p>
      {content.steps && (
        <>
          <h3 className="mt-5 text-sm font-bold text-[var(--color-ink)]">How the weather could lead to illness</h3>
          <ol className="mt-2 max-w-3xl list-decimal space-y-2 pl-5 text-sm leading-relaxed text-[var(--color-ink)]">
            {content.steps.map((step) => (
              <li key={step.text}>
                {step.text}
                <Refs point={step} content={content} />
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="mt-5 grid gap-6 lg:grid-cols-3">
        {columns.map(({ heading, points }) => (
          <div key={heading}>
            <h3 className="border-b border-[var(--color-border)] pb-1.5 text-sm font-bold text-[var(--color-ink)]">
              {heading}
            </h3>
            <ul className="mt-2.5 space-y-2.5 text-sm leading-relaxed text-[var(--color-ink)]">
              {points.map((point) => (
                <li key={point.text}>
                  {point.text}
                  <Refs point={point} content={content} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="mt-5 max-w-3xl text-sm leading-relaxed text-[var(--color-ink-muted)]">
        <strong className="text-[var(--color-ink)]">What this score can't tell you.</strong>{" "}
        {content.scoreLimits}
      </p>
      <details className="mt-3 text-xs text-[var(--color-ink-muted)]">
        <summary className="cursor-pointer font-semibold">
          Sources (checked {content.reviewed})
        </summary>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          {content.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">
                {s.label}
              </a>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
