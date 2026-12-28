// Puts the docs of the project (docs/architecture of the runit-project superproject, the same files its website shows) into
// public/docs/docs.json, so the app has them with no network: src/app/docs/. RUNIT_DOCS names another folder.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'

/** What a page says between `<main>` and `</main>`: the rest of it is the website's frame. */
const mainOf = (path, html) => {
  const main = /<main>([\s\S]*)<\/main>/.exec(html)?.[1]
  if (main === undefined) throw new Error(`docs: ${path} has no <main>`)
  return main
}

/** The heading each marker (`<!-- driver bme280 -->`) stands under. */
const marked = (html, marker) => [...html.matchAll(marker)].flatMap((found) => {
  const id = [...html.slice(0, found.index).matchAll(/<h2 id="([^"]+)"/g)].at(-1)?.[1]
  return found[1].split(' ').map((name) => [name, id])
})

/** The docs in one piece, from their files by path. */
export const docsOf = (files) => {
  const tree = /const TREE = (\{[\s\S]*?\n {2}\})\n/.exec(files['tree.js'])?.[1]
  if (!tree) throw new Error('docs: no TREE in tree.js')
  const found = {}
  runInNewContext(files['search-index.js'], found)
  const pages = Object.fromEntries(Object.entries(files).filter(([path]) => path.endsWith('.html')).map(([path, html]) => [path, mainOf(path, html)]))
  const drivers = {}
  const contracts = {}
  const blocks = {}
  for (const [page, html] of Object.entries(pages)) {
    for (const [name, id] of marked(html, /<!-- driver ([\w ]+?) -->/g)) drivers[name] = { page, id }
    for (const [, name] of html.matchAll(/<!-- block (\w+) -->/g)) blocks[name] = { page }
    if (/\/contract-[^/]+$/.test(page)) for (const [name, id] of marked(html, /<!-- commands (\w+) -->/g)) contracts[name] = { page, id }
  }
  return {
    tree: runInNewContext(`(${tree})`), pages, index: found.DOCS_INDEX, drivers, contracts, blocks,
    css: files['docs.css'], scripts: [files['code.js'], files['follow.js']],
    simulation: [files['block-models.js'], files['block-sim.js'], files['block-scenes.js']],
  }
}

export function syncDocs(appDir) {
  const from = process.env.RUNIT_DOCS ?? join(appDir, '..', 'docs', 'architecture')
  const to = join(appDir, 'public', 'docs')
  if (!existsSync(join(from, 'tree.js'))) return console.log('docs: none beside this checkout')
  const names = readdirSync(from, { recursive: true }).map((name) => name.replaceAll('\\', '/')).filter((name) => /\.(html|js|css)$/.test(name))
  const docs = docsOf(Object.fromEntries(names.map((name) => [name, readFileSync(join(from, name), 'utf8').replaceAll('\r\n', '\n')])))
  const text = JSON.stringify(docs)
  const target = join(to, 'docs.json')
  mkdirSync(to, { recursive: true })
  if (!existsSync(target) || readFileSync(target, 'utf8') !== text) writeFileSync(target, text)
  console.log(`docs: ${Object.keys(docs.pages).length} pages`)
}
