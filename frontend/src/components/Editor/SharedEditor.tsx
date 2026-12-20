import type { useReviews } from '../../hooks/useReviews'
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
  review: ReturnType<typeof useReviews>
  showThread:(id?:string)=>void
  fileId: string
  readOnly: boolean
  doc: Doc
  language: Language
  cursors: Map<string, number>
  onCursor: (offset: number) => void
}

export default function SharedEditor({ review, showThread, doc, fileId, readOnly, language, cursors, onCursor }: Props) {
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

  useEffect(()=>{
    const instance = editor.current!
    const model = instance.getModel()!
    review.read.current = () => {
      const sel = instance.getSelection()
      if (!sel) return
      const range = sel.isEmpty() ? new monaco.Range(sel.startLineNumber,1,
        sel.startLineNumber,model.getLineMaxColumn(sel.startLineNumber)) : sel
      return {file:fileId,start:model.getOffsetAt(range.getStartPosition()),end:model.getOffsetAt(range.getEndPosition())}
    }
    return ()=>{ review.read.current = undefined }
  },[fileId,review.read])
  useEffect(()=>{
    const instance = editor.current!
    const action = instance.addAction({
      id:'codecollab.new-review', label:'Start review', contextMenuGroupId:'navigation',
      keybindings:[monaco.KeyMod.CtrlCmd | monaco.KeyMod.Alt | monaco.KeyCode.KeyM],
      run:()=>showThread(),
    })
    return ()=>action.dispose()
  },[showThread,fileId])
  useEffect(()=>{
    const instance = editor.current!
    const model = instance.getModel()!
    const marks = review.open.flatMap(({t,loc,current})=>{
      if (!loc || loc.file !== fileId || !current) return []
      const range = monaco.Range.fromPositions(model.getPositionAt(loc.start),model.getPositionAt(loc.end))
      return [{id:t.id,range,options:{inlineClassName:'review-highlight',linesDecorationsClassName:'review-pin'}}]
    })
    const collection = instance.createDecorationsCollection(marks)
    const listener = instance.onMouseDown(e=>{
      if (e.target.type !== monaco.editor.MouseTargetType.GUTTER_LINE_DECORATIONS) return
      const line = e.target.position.lineNumber
      const hit = marks.find(m=>m.range.startLineNumber<=line && m.range.endLineNumber>=line)
      if (hit) showThread(hit.id)
    })
    return ()=>{listener.dispose(); if (instance.getModel()) collection.clear()}
  },[review.open,showThread,fileId])
  useEffect(()=>{
    const loc = review.target
    if (!loc || loc.file !== fileId) return
    const instance = editor.current!
    const model = instance.getModel()!
    const range = monaco.Range.fromPositions(model.getPositionAt(loc.start),model.getPositionAt(loc.end))
    instance.setSelection(range)
    instance.revealRangeInCenter(range)
    instance.focus()
    review.jump(undefined)
  },[fileId,review.target,review.jump])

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
