/**
 * Safe, zero-dependency bidirectional Markdown <-> AST / DOM serializer for Policy Document WYSIWYG editing.
 * Never uses innerHTML or dangerouslySetInnerHTML; constructs DOM nodes exclusively via createElement/createTextNode.
 */

export type InlineRun =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3; runs: InlineRun[] }
  | { type: 'paragraph'; runs: InlineRun[] }
  | { type: 'ul'; items: InlineRun[][] }
  | { type: 'ol'; items: InlineRun[][] }

export function parseInlineRuns(text: string): InlineRun[] {
  const runs: InlineRun[] = []
  const tokenRegex = /(\*\*([^*\n]+)\*\*|\*([^*\n]+)\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ kind: 'text', text: text.slice(lastIndex, match.index) })
    }
    if (match[2] !== undefined) {
      runs.push({ kind: 'bold', text: match[2] })
    } else if (match[3] !== undefined) {
      runs.push({ kind: 'italic', text: match[3] })
    }
    lastIndex = tokenRegex.lastIndex
  }
  if (lastIndex < text.length) {
    runs.push({ kind: 'text', text: text.slice(lastIndex) })
  }
  return runs
}

export function serializeInlineRuns(runs: InlineRun[]): string {
  return runs
    .map((run) => {
      if (run.kind === 'bold') return run.text ? `**${run.text}**` : ''
      if (run.kind === 'italic') return run.text ? `*${run.text}*` : ''
      return run.text
    })
    .join('')
}

/**
 * Detects legacy Markdown syntax outside our safe WYSIWYG subset (fenced code, blockquotes,
 * pipe tables, horizontal rules, nested indented lists, or raw HTML/links).
 */
export function hasUnsupportedLegacyMarkdown(markdown: string): boolean {
  if (!markdown) return false
  const lines = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
  return lines.some((line) => (
    /^\s*```/.test(line)
    || /^\s*>/.test(line)
    || /^\s*\|.+\|\s*$/.test(line)
    || /^\s*([-*_])\1{2,}\s*$/.test(line)
    || /^\s{2,}[-*]\s+/.test(line)
    || /^\s{2,}\d+\.\s+/.test(line)
    || /<|>|\[[^\]]+\]\(/.test(line)
  ))
}

export function parseMarkdownToBlocks(markdown: string): MarkdownBlock[] {
  const normalized = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
  const lines = normalized.split('\n')
  const blocks: MarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const raw = lines[i]
    const trimmed = raw.trim()
    if (!trimmed) {
      i += 1
      continue
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      blocks.push({
        type: 'heading',
        level: headingMatch[1].length as 1 | 2 | 3,
        runs: parseInlineRuns(headingMatch[2].trim()),
      })
      i += 1
      continue
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: InlineRun[][] = []
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(parseInlineRuns(lines[i].trim().replace(/^[-*]\s+/, '')))
        i += 1
      }
      blocks.push({ type: 'ul', items })
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: InlineRun[][] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(parseInlineRuns(lines[i].trim().replace(/^\d+\.\s+/, '')))
        i += 1
      }
      blocks.push({ type: 'ol', items })
      continue
    }

    const paraLines: string[] = []
    while (
      i < lines.length
      && lines[i].trim() !== ''
      && !/^(#{1,3})\s+/.test(lines[i].trim())
      && !/^[-*]\s+/.test(lines[i].trim())
      && !/^\d+\.\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim())
      i += 1
    }
    blocks.push({
      type: 'paragraph',
      runs: parseInlineRuns(paraLines.join(' ')),
    })
  }

  return blocks
}

export function serializeBlocksToMarkdown(blocks: MarkdownBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.type === 'heading') {
      const text = serializeInlineRuns(block.runs).trim()
      if (text) parts.push(`${'#'.repeat(block.level)} ${text}`)
    } else if (block.type === 'paragraph') {
      const text = serializeInlineRuns(block.runs).trim()
      if (text) parts.push(text)
    } else if (block.type === 'ul') {
      const lines = block.items
        .map((item) => serializeInlineRuns(item).trim())
        .filter(Boolean)
        .map((line) => `- ${line}`)
      if (lines.length) parts.push(lines.join('\n'))
    } else if (block.type === 'ol') {
      const lines = block.items
        .map((item) => serializeInlineRuns(item).trim())
        .filter(Boolean)
        .map((line, idx) => `${idx + 1}. ${line}`)
      if (lines.length) parts.push(lines.join('\n'))
    }
  }
  return parts.join('\n\n')
}

function appendInlineRunsToElement(doc: Document, parent: HTMLElement, runs: InlineRun[]) {
  for (const run of runs) {
    if (run.kind === 'bold') {
      const el = doc.createElement('strong')
      el.appendChild(doc.createTextNode(run.text))
      parent.appendChild(el)
    } else if (run.kind === 'italic') {
      const el = doc.createElement('em')
      el.appendChild(doc.createTextNode(run.text))
      parent.appendChild(el)
    } else {
      parent.appendChild(doc.createTextNode(run.text))
    }
  }
}

/**
 * Safely populates a DocumentFragment from Markdown using strictly DOM node creation (zero innerHTML).
 */
export function buildSafeDomFragment(doc: Document, markdown: string): DocumentFragment {
  const frag = doc.createDocumentFragment()
  const blocks = parseMarkdownToBlocks(markdown)
  if (blocks.length === 0) {
    const p = doc.createElement('p')
    p.appendChild(doc.createElement('br'))
    frag.appendChild(p)
    return frag
  }

  for (const block of blocks) {
    if (block.type === 'heading') {
      const el = doc.createElement(`h${block.level}`)
      appendInlineRunsToElement(doc, el, block.runs)
      frag.appendChild(el)
    } else if (block.type === 'paragraph') {
      const el = doc.createElement('p')
      appendInlineRunsToElement(doc, el, block.runs)
      frag.appendChild(el)
    } else if (block.type === 'ul' || block.type === 'ol') {
      const list = doc.createElement(block.type)
      for (const itemRuns of block.items) {
        const li = doc.createElement('li')
        appendInlineRunsToElement(doc, li, itemRuns)
        list.appendChild(li)
      }
      frag.appendChild(list)
    }
  }
  return frag
}

function serializeInlineNode(node: Node): string {
  if (node.nodeType === 3) {
    return (node.textContent ?? '').replace(/\u00a0/g, ' ')
  }
  if (node.nodeType !== 1) return ''
  const el = node as HTMLElement
  const tag = el.tagName.toUpperCase()
  if (tag === 'BR') return ''

  let inner = ''
  for (const child of Array.from(el.childNodes)) {
    inner += serializeInlineNode(child)
  }

  if (tag === 'STRONG' || tag === 'B') {
    const trimmed = inner.trim()
    return trimmed ? `**${trimmed}**` : ''
  }
  if (tag === 'EM' || tag === 'I') {
    const trimmed = inner.trim()
    return trimmed ? `*${trimmed}*` : ''
  }
  return inner
}

/**
 * Serializes a controlled rich-text container back to clean, canonical Markdown.
 */
export function serializeDomToMarkdown(root: HTMLElement): string {
  const blocks: string[] = []

  const processChild = (node: Node) => {
    if (node.nodeType === 3) {
      const text = (node.textContent ?? '').replace(/\u00a0/g, ' ').trim()
      if (text) blocks.push(text)
      return
    }
    if (node.nodeType !== 1) return
    const el = node as HTMLElement
    const tag = el.tagName.toUpperCase()

    if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
      const level = Number(tag.slice(1))
      const text = serializeInlineNode(el).trim()
      if (text) blocks.push(`${'#'.repeat(level)} ${text}`)
      return
    }
    if (tag === 'UL') {
      const items = Array.from(el.children)
        .filter((child) => child.tagName.toUpperCase() === 'LI')
        .map((li) => serializeInlineNode(li).trim())
        .filter(Boolean)
        .map((line) => `- ${line}`)
      if (items.length) blocks.push(items.join('\n'))
      return
    }
    if (tag === 'OL') {
      const items = Array.from(el.children)
        .filter((child) => child.tagName.toUpperCase() === 'LI')
        .map((li) => serializeInlineNode(li).trim())
        .filter(Boolean)
        .map((line, idx) => `${idx + 1}. ${line}`)
      if (items.length) blocks.push(items.join('\n'))
      return
    }
    if (tag === 'P' || tag === 'DIV') {
      const text = serializeInlineNode(el).trim()
      if (text) blocks.push(text)
      return
    }
    const fallback = serializeInlineNode(el).trim()
    if (fallback) blocks.push(fallback)
  }

  for (const child of Array.from(root.childNodes)) {
    processChild(child)
  }

  return blocks.join('\n\n')
}
