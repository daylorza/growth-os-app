import type { ReactNode } from 'react'

/** Bold, code and links inside one line. */
const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s)]+[^\s).,])/g).map((part, i) =>
    part.startsWith('**') ? <strong key={i} className="font-semibold">{part.slice(2, -2)}</strong>
      : part.startsWith('`') ? <code key={i} className="rounded bg-fg/7 px-1 text-[0.9em]">{part.slice(1, -1)}</code>
        : /^https?:/.test(part) ? <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all text-accent underline underline-offset-2">{part}</a>
          : part)

const BULLET = /^\s*[-*]\s+(?:\[([ x])\]\s+)?/i
const NUMBER = /^\s*(\d+)[.)]\s+/

/** An outline, easy to read on a phone. Headings, lists and paragraphs; anything else shows as written. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="flex flex-col gap-2.5 text-base leading-relaxed">
      {children.split(/\r?\n/).map((line, i) => {
        if (!line.trim() || /^\s*---+\s*$/.test(line)) return null
        const heading = /^#{1,6}\s+(.*)$/.exec(line)
        if (heading) return <h3 key={i} className="mt-4 text-sm font-semibold first:mt-0">{inline(heading[1])}</h3>
        const bullet = BULLET.exec(line)
        const number = NUMBER.exec(line)
        if (bullet || number)
          return (
            <p key={i} className="flex gap-3">
              <span aria-hidden className="w-4 shrink-0 text-right text-muted tabular-nums">{number ? `${number[1]}.` : bullet![1] ? (bullet![1] === ' ' ? '☐' : '☑') : '•'}</span>
              <span className="min-w-0">{inline(line.slice((bullet ?? number)![0].length))}</span>
            </p>
          )
        return <p key={i} className={/^\s{2,}/.test(line) ? 'pl-7 text-muted' : undefined}>{inline(line.trim())}</p>
      })}
    </div>
  )
}
