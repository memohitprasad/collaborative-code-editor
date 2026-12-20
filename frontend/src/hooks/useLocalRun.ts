import { useEffect, useRef, useState } from 'react'
import type { ExecutionResponse } from '../types'
import Runner from '../runner.worker?worker'

export function useLocalRun() {
  const cancel = useRef(() => {})
  const [result, setResult] = useState<ExecutionResponse | null>(null)
  const [running, setRunning] = useState(false)
  useEffect(() => () => cancel.current(), [])

  function run(code: string) {
    cancel.current()
    setResult(null)
    setRunning(true)
    const start = performance.now()
    const worker = new Runner()
    const finish = (data: Partial<ExecutionResponse>) => {
      cancel.current()
      setRunning(false)
      setResult({ executionId: 'local', status: 'FAILED', ...data, executionTimeMs: Math.round(performance.now() - start) })
    }
    const timer = setTimeout(() => finish({ status: 'TIMEOUT' }), 5000)
    cancel.current = () => { clearTimeout(timer); worker.terminate() }
    worker.onmessage = e => finish(e.data)
    worker.onerror = () => finish({ error: 'Unable to run JavaScript. Check that WebAssembly is enabled.' })
    worker.postMessage(code)
  }
  return { result, running, run }
}
