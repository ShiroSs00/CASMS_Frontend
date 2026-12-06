import { Fragment, type ReactNode } from 'react'
import styles from './SafeMarkdown.module.css'

type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'paragraph'; lines: string[] }

function parseInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  // Match **bold** or *italic* (non-greedy, single line). Never parses HTML or Markdown links.
  const tokenRegex = /(\*\*([^*\n]+)\*\*|\*([^*\n]+)\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    if (match[2] !== undefined) {
      nodes.push(<strong key={key++}>{match[2]}</strong>)
    } else if (match[3] !== undefined) {
      nodes.push(<em key={key++}>{match[3]}</em>)
    }
    lastIndex = tokenRegex.lastIndex
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function parseSafeMarkdownBlocks(content: string): Block[] {
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  const blocks: Block[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i += 1
      continue
    }

    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(line.trim())
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3 | 4,
        text: headingMatch[2].trim(),
      })
      i += 1
      continue
    }

    if (/^[-*]\s+/.test(line.trim())) {
      const items: string[] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*]\s+/, ''))
        i += 1
      }
      blocks.push({ type: 'ul', items })
      continue
    }

    if (/^\d+\.\s+/.test(line.trim())) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i += 1
      }
      blocks.push({ type: 'ol', items })
      continue
    }

    const paraLines: string[] = []
    while (
      i < lines.length
      && lines[i].trim() !== ''
      && !/^(#{1,4})\s+/.test(lines[i].trim())
      && !/^[-*]\s+/.test(lines[i].trim())
      && !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i])
      i += 1
    }
    blocks.push({ type: 'paragraph', lines: paraLines })
  }

  return blocks
}

/**
 * Zero-dependency React Markdown subset renderer.
 * Renders headings, paragraphs, line breaks, bold, italic, unordered/ordered lists
 * strictly as React elements and escaped text nodes — never dangerouslySetInnerHTML,
 * never raw HTML, never active links or embedded media.
 */
export function SafeMarkdown({
  content,
  className = '',
  emptyLabel = 'Chưa có nội dung.',
}: {
  content: string | null | undefined
  className?: string
  emptyLabel?: string
}) {
  if (!content || !content.trim()) {
    return <p className={styles.empty}>{emptyLabel}</p>
  }

  const blocks = parseSafeMarkdownBlocks(content)

  return (
    <div className={`${styles.markdown} ${className}`.trim()}>
      {blocks.map((block, index) => {
        if (block.type === 'heading') {
          const children = parseInline(block.text)
          if (block.level === 1) return <h2 key={index} className={styles.h1}>{children}</h2>
          if (block.level === 2) return <h3 key={index} className={styles.h2}>{children}</h3>
          if (block.level === 3) return <h4 key={index} className={styles.h3}>{children}</h4>
          return <h5 key={index} className={styles.h4}>{children}</h5>
        }
        if (block.type === 'ul') {
          return (
            <ul key={index} className={styles.list}>
              {block.items.map((item, idx) => <li key={idx}>{parseInline(item)}</li>)}
            </ul>
          )
        }
        if (block.type === 'ol') {
          return (
            <ol key={index} className={styles.list}>
              {block.items.map((item, idx) => <li key={idx}>{parseInline(item)}</li>)}
            </ol>
          )
        }
        return (
          <p key={index} className={styles.paragraph}>
            {block.lines.map((line, idx) => (
              <Fragment key={idx}>
                {idx > 0 && <br />}
                {parseInline(line)}
              </Fragment>
            ))}
          </p>
        )
      })}
    </div>
  )
}
