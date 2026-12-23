/**
 * Make a PDF of a text item (a node and everything under it in the tree).
 *
 *   npx tsx scripts/make-pdf.ts <key> [key...] [options]
 *   npm run pdf -- vp-prj --out vp-prj.pdf
 *
 * <key> is a node key from text.db, e.g. vp-prj (Pārājikapāḷi), dn (Dīghanikāya), sp (whole Suttapiṭaka).
 * The text comes from public/static/text/<file>.json in tree order (DFS), with Pāḷi | Sinhala side by side
 * in the reader's styling, footnotes at the end of each printed page, and a title page.
 *
 * Options:
 *   --out <file|dir>   output .pdf file for one key, else a directory (default: <key>.pdf in cwd)
 *   --title <roman>    roman title for the title page footer (default: Roman Pāḷi title from text.db)
 *   --lang <both|pali|sinh>  columns to print (default: both)
 *   --db <path>        text.db (default: db/text.db)
 *   --text <dir>       text JSON dir (default: public/static/text)
 *
 * Layout: Letter landscape, 0.25in margins (set in the CSS `@page` rule and page.pdf margins).
 * Requires the Playwright Chromium browser that the repo's dev dependencies already use.
 */
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { chromium } from '@playwright/test'
import { convert } from '@pnfo/pali-converter'
import { parseMarkup, tokensToHtml } from '../shared/markup.ts'

interface Entry { text: string; type?: string; level?: number }
const TYPES = ['centered', 'heading', 'paragraph', 'gatha', 'unindented'] as const
const LANGS = ['pali', 'sinh'] as const
type Lang = (typeof LANGS)[number]

const USAGE = `usage: npx tsx scripts/make-pdf.ts <key> [key...] [--out file|dir] [--title roman] [--lang both|pali|sinh] [--db path] [--text dir]`

function parseArgs(argv: string[]) {
  const keys: string[] = []
  const opts: { out?: string; title?: string; lang: 'both' | Lang; db: string; text: string } =
    { lang: 'both', db: 'db/text.db', text: 'public/static/text' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0) }
    else if (a.startsWith('--')) {
      const v = argv[++i]
      if (v === undefined) throw new Error(`${a} needs a value`)
      if (a === '--out') opts.out = v
      else if (a === '--title') opts.title = v
      else if (a === '--lang') {
        if (v !== 'both' && !LANGS.includes(v as Lang)) throw new Error(`--lang must be both, pali or sinh (got ${v})`)
        opts.lang = v as 'both' | Lang
      } else if (a === '--db') opts.db = v
      else if (a === '--text') opts.text = v
      else throw new Error(`unknown option ${a}`)
    } else keys.push(a)
  }
  if (!keys.length) throw new Error(USAGE)
  return { keys, opts }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const md = (text: string) => tokensToHtml(parseMarkup(text))
const fnText = (total: string) => {
  const m = /^(\d+\.)\s*([\s\S]*)$/.exec(total)
  return m ? `<b>${esc(m[1])}</b> ${md(m[2])}` : md(total)
}
const toRoman = (paliSinh: string) => convert(paliSinh, 'latn', 'sinh')

function cell(e: Entry | undefined, fallback: Entry | undefined) {
  if (!e) return '<div class="e"></div>'
  const type = e.type ?? fallback?.type ?? 'paragraph'
  const level = e.level ?? fallback?.level
  const cls = (TYPES as readonly string[]).includes(type) ? type : 'paragraph'
  const lvl = level !== undefined ? ` data-level="${level}"` : ''
  return `<div class="e ${cls}"${lvl}>${md(e.text)}</div>`
}

const CSS = (regular: string, bold: string) => `
@font-face { font-family: 'sinhala'; src: url(data:font/woff2;base64,${regular}) format('woff2'); font-weight: 400; }
@font-face { font-family: 'sinhala'; src: url(data:font/woff2;base64,${bold}) format('woff2'); font-weight: 700; }
@page { size: letter landscape; margin: 0.25in; }
* { box-sizing: border-box; }
body { font-family: 'sinhala', serif; font-size: 10pt; line-height: 1.35; color: #1c1917; margin: 0; }
.title { page-break-after: always; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 170mm; text-align: center; }
.title .t1 { font-size: 20pt; color: #7a2e14; font-weight: 400; margin-bottom: 8mm; }
.title .t2 { font-size: 34pt; font-weight: 700; color: #7a2e14; margin-bottom: 4mm; }
.title .t3 { font-size: 26pt; font-weight: 700; color: #7a2e14; }
.page { position: relative; }
.pnum { font-size: 8pt; color: #6b625c; text-align: center; margin: 4mm 0 1.5mm; border-top: 0.4pt solid #d6cfc7; padding-top: 0.8mm; }
.page:first-of-type .pnum { margin-top: 0; border-top: none; padding-top: 0; }
.row { display: flex; gap: 6mm; break-inside: avoid; margin-bottom: 0.4mm; }
.row > .e { flex: 1 1 0; min-width: 0; }
.e { text-align: justify; word-break: break-word; }
.e.heading { font-weight: 700; color: #7a2e14; text-align: center; }
.e.heading[data-level="5"] { font-size: 1.8em; }
.e.heading[data-level="4"] { font-size: 1.7em; }
.e.heading[data-level="3"] { font-size: 1.6em; }
.e.heading[data-level="2"] { font-size: 1.4em; }
.e.heading[data-level="1"] { font-size: 1.3em; }
.e.centered { font-weight: 700; text-align: center; }
.e.centered[data-level="5"] { font-size: 2.1em; }
.e.centered[data-level="4"] { font-size: 1.8em; }
.e.centered[data-level="3"] { font-size: 1.5em; }
.e.centered[data-level="2"] { font-size: 1.25em; }
.e.centered[data-level="1"] { font-size: 1.1em; }
.e.centered[data-level="0"] { font-weight: 400; }
.e.paragraph { text-indent: 1.4em; }
.e.gatha { text-indent: 0; padding-left: 2.4em; text-align: left; }
.e.gatha[data-level="2"] { padding-left: 5em; }
.e.unindented { text-indent: 0; text-align: left; }
sup.fn { font-size: 0.75em; color: #2a6496; }
b { font-weight: 700; }
.editorial { font-style: italic; }
u { text-decoration: underline; text-decoration-color: #c62828; }
hr { border: none; border-top: 0.5pt solid #999; margin: 1mm 0; }
.fns { display: flex; gap: 6mm; font-size: 0.82em; line-height: 1.25; margin-top: 1.5mm; border-top: 0.4pt solid #e0d9d0; padding-top: 1mm; }
.fncol { flex: 1 1 0; min-width: 0; }
.fnline { margin-bottom: 0.5mm; text-align: left; }
`

interface NodeRow { id: number; parent_id: number | null; key: string; pali: string; sinh: string }

function itemHtml(db: Database.Database, node: NodeRow, root: NodeRow, textDir: string, lang: 'both' | Lang) {
  const files = db.prepare(`
    WITH RECURSIVE t(id) AS (SELECT ? UNION ALL SELECT n.id FROM node n JOIN t ON n.parent_id = t.id)
    SELECT f.name, MIN(n.id) AS first_node FROM node n JOIN file f ON f.id = n.file_id JOIN t ON t.id = n.id
    GROUP BY f.id ORDER BY first_node
  `).all(node.id) as { name: string }[]
  if (!files.length) throw new Error(`${node.key}: no text files under this node (no node has a file_id)`)

  const langs: Lang[] = lang === 'both' ? [...LANGS] : [lang]
  let body = ''
  for (const { name } of files) {
    const file = path.join(textDir, `${name}.json`)
    if (!fs.existsSync(file)) throw new Error(`${node.key}: missing ${file}`)
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    for (const p of data.pages) {
      const pe: Entry[] = p.pali?.entries || []
      const se: Entry[] = p.sinh?.entries || []
      const n = Math.max(pe.length, se.length)
      let rows = ''
      for (let i = 0; i < n; i++) {
        const parts = langs.map(l => l === 'pali' ? cell(pe[i], se[i]) : cell(se[i], pe[i]))
        rows += `<div class="row">${parts.join('')}</div>\n`
      }
      const fnotes = langs.map(l => (p[l]?.footnotes || []).map((x: any) => x.text ?? String(x)) as string[])
      const fnHtml = fnotes.some(f => f.length)
        ? `<div class="fns">${fnotes.map(f => `<div class="fncol">${f.map(x => `<div class="fnline">${fnText(x)}</div>`).join('')}</div>`).join('')}</div>`
        : ''
      body += `<section class="page"><div class="pnum">${p.pageNum}</div>${rows}${fnHtml}</section>\n`
    }
  }

  const t1 = root.id !== node.id ? root.sinh : ''
  return `<div class="title">
  ${t1 ? `<div class="t1">${esc(t1)}</div>\n  ` : ''}<div class="t2">${esc(node.sinh || node.pali)}</div>
  <div class="t3">${esc(node.pali)}</div>
</div>
${body}`
}

async function main() {
  const { keys, opts } = parseArgs(process.argv.slice(2))
  const db = new Database(opts.db, { readonly: true })
  const fontDir = path.join(import.meta.dirname, '..', 'web', 'src', 'assets', 'fonts')
  const regular = fs.readFileSync(path.join(fontDir, 'AbhayaUni-Regular.woff2')).toString('base64')
  const bold = fs.readFileSync(path.join(fontDir, 'AbhayaUni-Bold.woff2')).toString('base64')
  const css = CSS(regular, bold)

  const getNode = db.prepare('SELECT id, parent_id, key, pali, sinh FROM node WHERE key = ?')
  const getRoot = db.prepare(`WITH RECURSIVE t(id, parent_id, key, pali, sinh) AS (
    SELECT id, parent_id, key, pali, sinh FROM node WHERE id = ?
    UNION ALL
    SELECT n.id, n.parent_id, n.key, n.pali, n.sinh FROM node n JOIN t ON n.id = t.parent_id
  ) SELECT * FROM t ORDER BY id LIMIT 1`)

  const browser = await chromium.launch()
  try {
    for (const key of keys) {
      const node = getNode.get(key) as NodeRow | undefined
      if (!node) throw new Error(`no node with key '${key}' in ${opts.db}`)
      const root = getRoot.get(node.id) as NodeRow
      const body = itemHtml(db, node, root, opts.text, opts.lang)
      const title = opts.title ?? toRoman(node.pali)
      const html = `<!doctype html>
<html lang="si"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head>
<body>${body}</body></html>`

      let out = opts.out
      if (!out) out = keys.length === 1 ? `${key}.pdf` : '.'
      const isDir = !out.toLowerCase().endsWith('.pdf')
      if (isDir) {
        fs.mkdirSync(out, { recursive: true })
        out = path.join(out, `${key}.pdf`)
      } else if (keys.length > 1) {
        throw new Error(`--out ${out}: one file name can not take ${keys.length} keys (give a directory)`)
      }

      const page = await browser.newPage()
      await page.setContent(html, { waitUntil: 'load' })
      await page.pdf({
        path: out, format: 'Letter', landscape: true, printBackground: true, preferCSSPageSize: true,
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate: `<div style="width:100%;font-family:Georgia,serif;font-size:7pt;color:#888;text-align:center">${esc(title)} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
        margin: { top: '0.25in', bottom: '0.25in', left: '0.25in', right: '0.25in' },
      })
      await page.close()
      console.log(`${key} -> ${out} (${title})`)
    }
  } finally {
    await browser.close()
    db.close()
  }
}

main().catch(e => { console.error(e.message || e); process.exit(1) })
