const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

module.exports = function createTypeScriptLoader(mocks = {}) {
  const cache = new Map()
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports
    const mod = { exports: {} }
    cache.set(file, mod)
    const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText
    const requireFromSource = (name) => {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name.startsWith('@/')) return load(path.resolve(name.slice(2) + '.ts'))
      if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name + '.ts'))
      return require(name)
    }
    new Function('exports', 'require', 'module', code)(mod.exports, requireFromSource, mod)
    return mod.exports
  }
  return (file) => load(path.resolve(file))
}
