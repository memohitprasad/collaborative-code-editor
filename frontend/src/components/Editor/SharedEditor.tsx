import { useEffect, useRef } from 'react'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import 'monaco-editor/esm/vs/editor/editor.all.js'
import 'monaco-editor/esm/vs/basic-languages/javascript/javascript.contribution'
import 'monaco-editor/esm/vs/basic-languages/python/python.contribution'
import 'monaco-editor/esm/vs/basic-languages/java/java.contribution'
import 'monaco-editor/esm/vs/basic-languages/cpp/cpp.contribution'
import 'monaco-editor/esm/vs/basic-languages/go/go.contribution'
import 'monaco-editor/esm/vs/basic-languages/rust/rust.contribution'
import Worker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import { MonacoBinding } from 'y-monaco'
import type { Doc } from 'yjs'
import type { Language } from '../../types'
import { themes, useWorkspace } from '../../Workspace'
import { getUserColor } from '../../utils/colors'

for (const {id, colors:[bg,accent,keyword,string]} of themes) {
  const light = id === 'paper'
  monaco.editor.defineTheme('cc-'+id, {
    base: light ? 'vs' : id === 'contrast' ? 'hc-black' : 'vs-dark',
    inherit: true,
    rules: [
      {token:'keyword',foreground:keyword.slice(1)},
      {token:'string',foreground:string.slice(1)},
      {token:'number',foreground:accent.slice(1)},
      {token:'comment',foreground:light?'587266':'91a39d',fontStyle:'italic'},
    ],
    colors: {
      'editor.background':bg,'editor.foreground':light?'#202b40':'#e5eaf5',
      'editorCursor.foreground':accent,'editor.lineHighlightBackground':accent+'0D',
      'editor.selectionBackground':accent+'40','editorLineNumber.activeForeground':accent,
    }
  })
}

self.MonacoEnvironment = { getWorker: () => new Worker() }

interface Props {
  fileId: string
  readOnly: boolean
  doc: Doc
  language: Language
  cursors: Map<string, number>
  onCursor: (offset: number) => void
}

export default function SharedEditor({ doc, fileId, readOnly, language, cursors, onCursor }: Props) {
  const {palette} = useWorkspace()
  const container = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor>()
  const markers = useRef<monaco.editor.IEditorDecorationsCollection>()
  useEffect(() => {
    const instance = monaco.editor.create(container.current!, {
      theme: 'cc-'+palette, readOnly, automaticLayout: true, fontSize: 15, tabSize: 2, wordWrap: 'on',
      // File switches dispose the model while Monaco's delayed word highlight is pending.
      occurrencesHighlight: 'off',
      minimap: { enabled: false }, padding: { top: 18 }, scrollBeyondLastLine: false,
      ariaLabel: 'Shared code', links: false, unicodeHighlight: { ambiguousCharacters: true },
    })
    editor.current = instance
    markers.current = instance.createDecorationsCollection()
    const model = instance.getModel()!
    model.setEOL(monaco.editor.EndOfLineSequence.LF)
    new MonacoBinding(doc.getText(fileId), model, new Set([instance]))
    let frame = 0
    instance.onDidChangeCursorPosition(e => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => onCursor(model.getOffsetAt(e.position)))
    })
    instance.focus()
    return () => {
      cancelAnimationFrame(frame)
      instance.dispose()
      model.dispose()
    }
  }, [doc, onCursor, fileId])

  useEffect(()=>{ monaco.editor.setTheme('cc-'+palette) },[palette])
  useEffect(()=>{ editor.current?.updateOptions({readOnly}) },[readOnly])

  useEffect(() => { monaco.editor.setModelLanguage(editor.current!.getModel()!, language) }, [language, fileId])
  useEffect(() => {
    const model = editor.current!.getModel()!
    markers.current?.set([...cursors].map(([name, offset]) => ({
      range: monaco.Range.fromPositions(model.getPositionAt(offset)),
      options: { beforeContentClassName: 'peer-' + getUserColor(name).slice(1), hoverMessage: { value: name } },
    })))
  }, [cursors])

  return <div className="flex-1 min-h-0 relative">
    <style>{[...cursors.keys()].map(name => {
      const color = getUserColor(name)
      return '.peer-' + color.slice(1) + '{border-left:2px solid ' + color + '}'
    }).join('')}</style>
    <div ref={container} className="absolute inset-0" />
  </div>
}
