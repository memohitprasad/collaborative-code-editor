import { getQuickJS } from 'quickjs-emscripten'

self.onmessage = async ({ data: code }) => {
  const engine = await getQuickJS()
  const vm = engine.newContext()
  let output = ''
  vm.runtime.setMemoryLimit(32 * 1024 * 1024)
  const log = vm.newFunction('print', (...args) => {
    if (output.length >= 32000) return
    output += args.map(arg => vm.getString(arg)).join(' ').slice(0, 32000 - output.length) + '\n'
  })
  vm.setProp(vm.global, 'print', log)
  log.dispose()
  try {
    vm.unwrapResult(vm.evalCode(`
      (() => {
      const write = (...args) => print(...args.map(x => {
        try { return typeof x === 'object' ? JSON.stringify(x) : String(x) }
        catch { return '[object]' }
      }))
      globalThis.console = { log: write, info: write, warn: write, error: write }
      })()
    `)).dispose()
    vm.unwrapResult(vm.evalCode(code)).dispose()
    vm.unwrapResult(vm.runtime.executePendingJobs())
    self.postMessage({ status: 'COMPLETED', exitCode: 0, output: output || 'Finished with no output.' })
  } catch (error) {
    self.postMessage({ status: 'FAILED', exitCode: 1, output, error: String(error).slice(0, 4000) })
  } finally {
    vm.dispose()
  }
}
