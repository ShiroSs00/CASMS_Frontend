import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import { buildSafeDomFragment, serializeDomToMarkdown } from '../model/markdown-wysiwyg'
import styles from './RegulationDocument.module.css'

export type WysiwygCommand = 'p' | 'h1' | 'h2' | 'bold' | 'italic' | 'ul' | 'ol'

export type PolicyEditorHandle = {
  focus: () => void
  applyCommand: (command: WysiwygCommand) => void
}

type PolicyWysiwygEditorProps = {
  id: string
  ariaLabel: string
  placeholder: string
  value: string
  disabled?: boolean
  onChange: (nextMarkdown: string) => void
  onFocus?: () => void
  onUndoShortcut?: () => void
  onRedoShortcut?: () => void
}

/**
 * True visual WYSIWYG editor backed by Markdown persistence.
 * - Renders headings, paragraphs, bold, italic, and lists directly (zero raw Markdown syntax in visual mode).
 * - Never uses innerHTML or dangerouslySetInnerHTML (all DOM nodes created via buildSafeDomFragment).
 * - Preserves Vietnamese IME composition (compositionstart/compositionend).
 * - Strips pasted HTML to plain text so unsafe HTML/scripts can never enter the surface.
 */
export const PolicyWysiwygEditor = forwardRef<PolicyEditorHandle, PolicyWysiwygEditorProps>(
  function PolicyWysiwygEditor(
    {
      id,
      ariaLabel,
      placeholder,
      value,
      disabled = false,
      onChange,
      onFocus,
      onUndoShortcut,
      onRedoShortcut,
    },
    ref,
  ) {
    const surfaceRef = useRef<HTMLDivElement>(null)
    const isComposingRef = useRef(false)
    const lastEmittedRef = useRef<string>(value)

    // Synchronize external value changes (initial load, undo/redo, mode switch, reset) safely without innerHTML.
    useEffect(() => {
      const el = surfaceRef.current
      if (!el) return
      if (value === lastEmittedRef.current && el.childNodes.length > 0) return
      el.replaceChildren(buildSafeDomFragment(document, value))
      lastEmittedRef.current = value
    }, [value])

    function syncToMarkdown() {
      const el = surfaceRef.current
      if (!el || isComposingRef.current) return
      const next = serializeDomToMarkdown(el)
      if (next !== lastEmittedRef.current) {
        lastEmittedRef.current = next
        onChange(next)
      }
    }

    function applyCommand(command: WysiwygCommand) {
      const el = surfaceRef.current
      if (!el || disabled) return
      el.focus()

      // Ensure selection is inside the editor surface
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0 || !el.contains(selection.anchorNode)) {
        const range = document.createRange()
        range.selectNodeContents(el)
        range.collapse(false)
        selection?.removeAllRanges()
        selection?.addRange(range)
      }

      try {
        if (command === 'bold') {
          document.execCommand('bold')
        } else if (command === 'italic') {
          document.execCommand('italic')
        } else if (command === 'ul') {
          document.execCommand('insertUnorderedList')
        } else if (command === 'ol') {
          document.execCommand('insertOrderedList')
        } else if (command === 'h1') {
          document.execCommand('formatBlock', false, '<h1>')
        } else if (command === 'h2') {
          document.execCommand('formatBlock', false, '<h2>')
        } else if (command === 'p') {
          document.execCommand('formatBlock', false, '<p>')
        }
      } catch {
        // Fallback if browser blocks execCommand: append structured block node directly
        if (command === 'h1' || command === 'h2' || command === 'p') {
          const block = document.createElement(command)
          block.appendChild(document.createTextNode(command === 'p' ? 'Đoạn văn mới' : 'Tiêu đề mục'))
          el.appendChild(block)
        }
      }
      syncToMarkdown()
    }

    useImperativeHandle(ref, () => ({
      focus: () => surfaceRef.current?.focus(),
      applyCommand,
    }))

    function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
      event.preventDefault()
      if (disabled) return
      const text = event.clipboardData.getData('text/plain')
      if (!text) return
      const selection = window.getSelection()
      if (!selection || selection.rangeCount === 0) return
      const range = selection.getRangeAt(0)
      range.deleteContents()
      const textNode = document.createTextNode(text)
      range.insertNode(textNode)
      range.setStartAfter(textNode)
      range.collapse(true)
      selection.removeAllRanges()
      selection.addRange(range)
      syncToMarkdown()
    }

    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase()
        if (key === 'z' && !event.shiftKey && onUndoShortcut) {
          event.preventDefault()
          onUndoShortcut()
          return
        }
        if ((key === 'y' || (key === 'z' && event.shiftKey)) && onRedoShortcut) {
          event.preventDefault()
          onRedoShortcut()
          return
        }
        if (key === 'b') {
          event.preventDefault()
          applyCommand('bold')
          return
        }
        if (key === 'i') {
          event.preventDefault()
          applyCommand('italic')
          return
        }
      }
    }

    return (
      <div
        ref={surfaceRef}
        id={id}
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-placeholder={placeholder}
        data-empty={value.trim() ? 'false' : 'true'}
        className={styles.wysiwygSurface}
        onFocus={onFocus}
        onInput={syncToMarkdown}
        onBlur={syncToMarkdown}
        onPaste={handlePaste}
        onKeyDown={handleKeyDown}
        onCompositionStart={() => {
          isComposingRef.current = true
        }}
        onCompositionEnd={() => {
          isComposingRef.current = false
          syncToMarkdown()
        }}
      />
    )
  },
)
