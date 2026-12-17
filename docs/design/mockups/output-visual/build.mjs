// Visual output chooser: three designs, five states each (plus extras), dark and light, rendered with Playwright WebKit.
// Run from Ting/: node docs/design/mockups/output-visual/build.mjs <dir containing node_modules/playwright>
// Colours and sizes come from src/theme/tokens.ts (light values pinned as in ../build.mjs). Symbols are Apple's SF Symbols,
// exported into sf/ by ../sf-export.swift, painted with the ink colour as a mask.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { theme } from '../../../../src/theme/tokens.ts'

const here = dirname(fileURLToPath(import.meta.url))
const { en, size, radius } = theme
const LIGHT_COLOR = {
  page: 0xffffffff, raised: 0xefefefff, raisedHigh: 0xe9e9e9ff, scrim: 0xffffff99, ink: 0x000000ff, inkSecondary: 0x474747ff,
  inkTranslation: 0x5a5a5aff, inkTertiary: 0x666666ff, inkQuiet: 0x737373ff, inkDisabled: 0x8b8b8bff, outline: 0x737373ff,
  track: 0xd6d6d6ff, onPrimary: 0xffffffff, primary: 0x000000ff, accent: 0x9d5d03ff, error: 0xc5372fff,
  pressedOnPage: 0x0000001a, pressedOnPrimary: 0xffffff1a,
}
const css = (n) => {
  const h = n.toString(16).padStart(8, '0'), a = parseInt(h.slice(6), 16) / 255
  return a === 1 ? `#${h.slice(0, 6)}` : `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a.toFixed(3)})`
}
const W = { regular: 400, medium: 500, semibold: 600, bold: 700 }
const ts = (s) => `font-size:${s.size}px;line-height:${s.lineHeight}px;font-weight:${W[s.weight]};letter-spacing:${s.tracking}px;`
const SAFE_TOP = 47, SAFE_BOTTOM = 34, M = 20

// ---------- symbols ----------
const sfFile = (n) => readFileSync(join(here, 'sf', `${n}.png`))
const pngSize = (b) => [b.readUInt32BE(16), b.readUInt32BE(20)]
const icon = (name, pt, extra = '') => {
  const buf = sfFile(name), [w, h] = pngSize(buf).map((v) => (v * pt) / 96)
  return `<span class="sym" style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;-webkit-mask:url(data:image/png;base64,${buf.toString('base64')}) center/contain no-repeat;${extra}"></span>`
}
const SYM = { budL: 'airpod.gen3.left', budR: 'airpod.gen3.right', buds: 'airpods.gen4', phone: 'iphone', none: 'speaker.slash' }
const PLACE_NAME = { budL: 'Your AirPod', budR: 'Other AirPod', buds: 'AirPods', phone: 'iPhone', none: 'No sound' }
const LANG = { en: 'English', zh: '中文' }

// A small live level: five bars that follow the sound where a language is playing, still dots where it is quiet.
const level = (on, ink = 'var(--ink)') => `<span class="lvl" style="color:${ink}">${(on ? [5, 10, 13, 8, 4] : [2, 2, 2, 2, 2]).map((h) => `<i style="height:${h}px"></i>`).join('')}</span>`

const styles = (color) => `
:root{${Object.entries(color).map(([k, v]) => `--${k}:${css(v)};`).join('')}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#202020}
.screen{width:390px;height:844px;background:var(--page);position:relative;overflow:hidden;color:var(--ink);
  font-family:-apple-system,"SF Pro Text","PingFang SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.status{position:absolute;top:0;left:0;right:0;height:${SAFE_TOP}px;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0 46px;font:600 17px/22px -apple-system;z-index:20}
.home{position:absolute;bottom:8px;left:50%;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--ink);z-index:30}
.sym{display:block;flex:none;background:currentColor}
.en-title{${ts(en.title)}} .en-body{${ts(en.body)}} .en-button{${ts(en.button)}} .en-sec{${ts(en.secondary)}} .en-meta{${ts(en.meta)}}
.lead{font-size:28px;line-height:35px;font-weight:600} .said{font-size:24px;line-height:34px;color:var(--inkSecondary)}
.ear{position:absolute;top:${SAFE_TOP}px;left:${M}px;right:${M}px;height:32px;display:flex;align-items:center;justify-content:space-between}
.ear span{display:flex;align-items:center;gap:6px}
.scrim{position:absolute;inset:0;background:var(--scrim);z-index:10}
.sheet{position:absolute;left:0;right:0;bottom:0;background:var(--raised);border-radius:${radius.extraLarge}px ${radius.extraLarge}px 0 0;z-index:11;padding:0 24px ${SAFE_BOTTOM + 16}px}
.handle{height:48px;display:flex;align-items:center;justify-content:center} .handle i{width:32px;height:4px;border-radius:2px;background:var(--inkQuiet)}
.trow{display:flex;align-items:center;justify-content:space-between;height:48px}
.tbtn{height:48px;display:flex;align-items:center;gap:6px;color:var(--ink);white-space:nowrap}
.lvl{display:inline-flex;align-items:center;gap:2px;height:14px} .lvl i{display:block;width:2.5px;border-radius:1.25px;background:currentColor}
.input{display:flex;align-items:center;gap:20px;height:48px;margin-top:20px}
.input .o{display:flex;align-items:center;gap:7px;color:var(--inkQuiet)} .input .o.sel{color:var(--ink);font-weight:500}
.why{color:var(--inkTertiary);margin-top:2px}
.menu{position:absolute;width:232px;background:var(--raisedHigh);border-radius:20px;padding:8px;z-index:14}
.menu .row{height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 12px}
.header{position:absolute;top:${SAFE_TOP}px;left:6px;right:6px;height:${size.headerHeight}px;display:flex;align-items:center;gap:2px}
.ib{width:48px;height:48px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:var(--raisedHigh)}
`
const statusBar = (light) => {
  const f = light ? '#000' : '#fff'
  return `<div class="status"><span>9:41</span><span style="display:flex;gap:6px;align-items:center"><svg width="18" height="12"><rect x="0" y="8" width="3" height="4" rx="1" fill="${f}"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="${f}"/><rect x="10" y="3" width="3" height="9" rx="1" fill="${f}"/><rect x="15" y="0" width="3" height="12" rx="1" fill="${f}"/></svg><svg width="27" height="13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" stroke="${f}" stroke-opacity=".4" fill="none"/><rect x="2" y="2" width="17" height="9" rx="2" fill="${f}"/></svg></span></div>`
}
const page = (inner, title, light) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=390"><title>${title}</title><style>${styles(light ? { ...theme.color, ...LIGHT_COLOR } : theme.color)}</style></head><body><div class="screen">${statusBar(light)}${inner}<div class="home"></div></div></body></html>`

// ---------- the states ----------
// places: the outputs that exist right now, plus "No sound". at: where each language plays. playing: the language
// whose audio is coming out right now. auto: Automatic chose this (guess: it cannot know the AirPod count).
// input: the microphone listening; inputs: the microphones that exist right now (one means nothing to choose).
const STATES = [
  { id: '01-one-airpod-auto', label: 'One AirPod in · Automatic (a guess)', places: ['budL', 'budR?', 'phone', 'none'], at: { en: ['budL'], zh: ['phone'] }, playing: 'en', auto: true, guess: true, inputs: ['phone', 'bud'], input: 'phone', setup: 'AirPod and iPhone', setups: 5 },
  { id: '02-two-airpods-corrected', label: 'Two AirPods in · after a correction', places: ['budL', 'budR', 'phone', 'none'], at: { en: ['budL'], zh: ['budR'] }, playing: 'zh', auto: false, inputs: ['phone', 'buds'], input: 'phone', setup: 'One AirPod each', setups: 5, step: 1 },
  { id: '03-no-airpods', label: 'No AirPods · Automatic', places: ['phone', 'none'], at: { en: ['phone'], zh: ['phone'] }, playing: 'zh', auto: true, turns: true, inputs: ['phone'], input: 'phone', setup: 'iPhone, in turn', setups: 3 },
  { id: '04-chinese-silent', label: 'One AirPod · 中文 set to no sound', places: ['budL', 'budR?', 'phone', 'none'], at: { en: ['budL'], zh: ['none'] }, playing: 'en', auto: false, inputs: ['phone', 'bud'], input: 'phone', setup: 'English only', setups: 5, step: 3 },
  { id: '05-airpod-mic', label: 'One AirPod · listening with the AirPod', places: ['buds1', 'none'], at: { en: ['buds1'], zh: ['none'] }, playing: 'en', auto: false, inputs: ['phone', 'bud'], input: 'bud', callMode: true, setup: 'English only', setups: 3 },
]
// 'budR?' is the second AirPod Automatic cannot see: an empty place, tapping it says it is in. 'buds1' is the one AirPod
// in call mode (one sound for both ears).
const placeSym = (p) => (p === 'budR?' ? SYM.budR : p === 'buds1' ? SYM.budL : SYM[p])
const langsAt = (s, p) => Object.keys(s.at).filter((l) => s.at[l].includes(p))

const titleRow = (s, title = 'Audio') => `<div class="trow"><span class="en-title">${title}</span>${s.auto
  ? `<span class="en-body" style="color:var(--inkTertiary)">Automatic</span>`
  : `<span class="tbtn en-button">${icon('arrow.counterclockwise', 18)}Automatic</span>`}</div>`

// Where listening comes from: only when there is more than one microphone. Choosing the AirPod puts it in call mode.
const inputRow = (s) => s.inputs.length < 2 ? '' : `<div class="input en-body"><span style="color:var(--inkTertiary)">${icon('mic', 20)}</span>${s.inputs.map((i) =>
  `<span class="o ${s.input === i ? 'sel' : ''}">${icon(i === 'phone' ? 'iphone' : i === 'buds' ? 'airpods.gen4' : 'airpod.gen3.left', 18)}${i === 'phone' ? 'iPhone' : i === 'buds' ? 'AirPods' : 'AirPod'}${s.input === i ? icon('checkmark', 14, 'margin-left:2px') : ''}</span>`).join('')}</div>${s.callMode ? `<div class="why en-sec">Call mode: AirPod only, one sound in both ears</div>` : ''}`

// ---------- design A: the outputs as objects; tap one to choose what it plays ----------
// The tapped place's menu: only what that place can play now, the current one checked. It opens above the place, end-aligned.
const MENU = `<div class="menu en-body" style="bottom:calc(100% + 8px);right:-24px"><div class="row"><span>中文</span>${icon('checkmark', 18)}</div><div class="row"><span>English and 中文</span></div><div class="row"><span>Nothing</span></div></div>`
const A = (s, { menu = false } = {}) => {
  const cols = s.places.map((p) => {
    const ls = langsAt(s, p), empty = ls.length === 0, none = p === 'none'
    const ink = empty || none ? 'var(--inkQuiet)' : 'var(--ink)'
    const labels = ls.map((l) => `<span class="${l === 'zh' ? '' : ''}" style="font-size:20px;line-height:26px;font-weight:600;color:${none ? 'var(--inkSecondary)' : 'var(--ink)'}">${LANG[l]}</span>`).join('')
    const meter = !empty && !none ? `<span style="margin-top:6px">${level(s.playing && ls.includes(s.playing))}</span>` : ''
    const sub = s.turns && p === 'phone' ? `<span class="en-sec" style="color:var(--inkTertiary)">in turn</span>` : ''
    return `<div style="width:76px;display:flex;flex-direction:column;align-items:center;gap:0" data-place="${p}">
      <div style="height:76px;position:relative;display:flex;align-items:center;justify-content:center;color:${ink}">${icon(placeSym(p), p === 'phone' ? 50 : p === 'none' ? 40 : 54)}${menu && p === 'phone' ? MENU : ''}</div>
      <div style="min-height:78px;display:flex;flex-direction:column;align-items:center;padding-top:6px">${labels}${sub}${meter}</div></div>`
  }).join('')
  const spread = s.places.length > 2 ? 'justify-content:space-between;margin:12px -4px 0' : 'justify-content:center;gap:64px;margin:12px 0 0'
  return `<div style="display:flex;${spread}">${cols}</div>${inputRow(s)}`
}

// ---------- design B: each language picks its place, in one row ----------
const B = (s) => {
  const row = (l) => {
    const places = s.places.includes('budR') ? ['budL', 'budR', 'buds', ...s.places.slice(2)] : s.places
    const opts = places.map((p) => {
      const sel = s.at[l].includes(p)
      // English never goes to the roommate's bud and 中文 never to the owner's; the unseen second bud is 中文's place.
      if (l === 'en' && (p === 'budR?' || p === 'budR')) return ''
      if (l === 'zh' && (p === 'budL' || p === 'buds1')) return ''
      return `<div style="width:56px;height:64px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;color:${sel ? 'var(--ink)' : 'var(--inkQuiet)'}">
        <div style="height:34px;display:flex;align-items:center">${icon(placeSym(p), p === 'none' ? 26 : p === 'buds' ? 30 : 32)}</div><i style="display:block;width:16px;height:2px;border-radius:1px;background:${sel ? 'var(--ink)' : 'transparent'}"></i></div>`
    }).join('')
    const silent = s.at[l].includes('none')
    return `<div style="display:flex;align-items:center;justify-content:space-between;height:76px">
      <div style="display:flex;align-items:center;gap:10px"><span style="font-size:28px;line-height:35px;font-weight:600;color:${silent ? 'var(--inkSecondary)' : 'var(--ink)'}">${LANG[l]}</span>${silent ? '' : level(s.playing === l)}</div>
      <div style="display:flex;margin-right:-6px">${opts}</div></div>`
  }
  const turns = s.turns ? `<div class="en-sec" style="color:var(--inkTertiary);margin-top:-2px">In turn, after each speaker</div>` : ''
  return `<div style="margin-top:8px">${row('en')}${row('zh')}${turns}</div>${inputRow(s)}`
}

// ---------- design C: one picture of the setup; tap it for the next setup that can play now ----------
const C = (s) => {
  const col = (l) => {
    const p = s.at[l][0], none = p === 'none'
    return `<div style="flex:1;display:flex;flex-direction:column;align-items:center">
      <span style="font-size:28px;line-height:35px;font-weight:600;color:${none ? 'var(--inkSecondary)' : 'var(--ink)'}">${LANG[l]}</span>
      <div style="height:96px;display:flex;align-items:center;color:${none ? 'var(--inkQuiet)' : 'var(--ink)'}">${icon(placeSym(p), none ? 46 : p === 'phone' ? 58 : 64)}</div>
      <div style="height:16px">${none ? '' : level(s.playing === l)}</div></div>`
  }
  const dots = Array.from({ length: s.setups }, (_, i) => `<i style="display:block;width:6px;height:6px;border-radius:3px;background:${i === (s.step ?? 0) ? 'var(--ink)' : 'var(--inkQuiet)'};opacity:${i === (s.step ?? 0) ? 1 : 0.6}"></i>`).join('')
  return `<div style="display:flex;margin-top:16px">${col('en')}${col('zh')}</div>
    <div style="display:flex;flex-direction:column;align-items:center;gap:12px;margin-top:14px">${s.turns ? `<span class="en-body" style="color:var(--inkSecondary)">In turn, after each speaker</span>` : ''}<div style="display:flex;gap:8px">${dots}</div></div>${inputRow(s)}`
}

// ---------- Live behind the sheet ----------
const earRow = (s) => {
  const enPlace = s.at.en[0], zhPlace = s.at.zh[0]
  const sym = (p, side) => icon(p === 'phone' ? 'iphone' : p === 'none' ? 'speaker.slash' : side === 'l' ? SYM.budL : SYM.budR, 16)
  return `<div class="ear en-sec"><span style="color:${s.playing === 'en' ? 'var(--ink)' : 'var(--inkQuiet)'}">${sym(enPlace, 'l')}English</span><span style="color:${s.playing === 'zh' ? 'var(--ink)' : 'var(--inkQuiet)'}">中文${sym(zhPlace, 'r')}</span></div>`
}
const live = (s) => `${earRow(s)}<div style="position:absolute;top:${SAFE_TOP + 32 + 64}px;left:${M}px;right:${M}px">
  <div class="en-meta" style="color:var(--inkTertiary);margin-bottom:6px">Lin</div>
  <div class="lead">Are you eating at home tonight?</div><div class="said">你今天晚上在家吃饭吗？</div>
  <div style="height:40px"></div><div style="font-size:34px;line-height:46px;font-weight:600">好啊，我想吃一点。</div><div style="font-size:20px;line-height:26px;color:var(--inkSecondary)">Sure, I’d love some.</div></div>`
const sheet = (body, s) => `${live(s)}<div class="scrim"></div><div class="sheet"><div class="handle"><i></i></div>${titleRow(s)}${body}</div>`

// Settings › Output as a page, for the recommended design.
const settingsPage = (body, s) => `<div class="header"><div class="ib">${icon('chevron.left', 22)}</div><div class="en-title" style="margin-left:10px;flex:1">Audio</div>${s.auto ? `<span class="en-body" style="color:var(--inkTertiary);margin-right:14px">Automatic</span>` : `<span class="tbtn en-button" style="margin-right:14px">${icon('arrow.counterclockwise', 18)}Automatic</span>`}</div>
  <div style="position:absolute;top:${SAFE_TOP + size.headerHeight + 24}px;left:${M}px;right:${M}px">${body}</div>`

const DESIGNS = {
  'a-objects': { name: 'A · Objects', draw: A, extra: [{ id: '06-place-menu', label: 'Tapping the iPhone opens what it can play', state: STATES[0], opts: { menu: true } }] },
  'b-language-rows': { name: 'B · Language rows', draw: B, extra: [{ id: '06-settings-page', label: 'The same rows as Settings › Audio', state: STATES[0], settings: true }] },
  'c-setup-picture': { name: 'C · Setup picture', draw: C, extra: [] },
}

const jobs = []
for (const [key, d] of Object.entries(DESIGNS)) {
  const dir = join(here, key)
  mkdirSync(dir, { recursive: true })
  const list = [...STATES.map((s) => ({ id: s.id, label: s.label, state: s })), ...d.extra]
  for (const it of list) for (const light of [false, true]) {
    const body = d.draw(it.state, it.opts ?? {})
    const inner = it.settings ? settingsPage(body, it.state) : sheet(body, it.state)
    const file = join(dir, `${it.id}${light ? '-light' : ''}.html`)
    writeFileSync(file, page(inner, `${d.name}: ${it.label}`, light))
    jobs.push({ key, id: it.id, label: it.label, light, file, png: file.replace(/\.html$/, '.png') })
  }
}

// ---------- render, then the sheets ----------
const pwDir = process.argv[2]
if (!pwDir) { console.log(`${jobs.length} pages written`); process.exit(0) }
const { webkit } = createRequire(pathToFileURL(join(pwDir, 'x.js')))('playwright')
const browser = await webkit.launch()
const pg = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
for (const j of jobs) { await pg.goto(pathToFileURL(j.file).href); await pg.screenshot({ path: j.png, clip: { x: 0, y: 0, width: 390, height: 844 } }) }

const img = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`
const tile = (j, scale) => `<figure style="margin:0;display:flex;flex-direction:column;gap:8px;width:${390 * scale}px"><img src="${img(j.png)}" style="width:${390 * scale}px;height:${844 * scale}px;border-radius:16px;display:block"><figcaption style="font:500 13px/17px -apple-system;color:#bbb">${j.id.slice(3).replaceAll('-', ' ')}${j.light ? ' · light' : ''}</figcaption></figure>`
const board = (title, rows, scale) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;background:#111;padding:28px;display:inline-block">
  <div style="font:600 22px/28px -apple-system;color:#fff;margin-bottom:20px">${title}</div>
  ${rows.map((r) => `<div style="display:flex;gap:18px;margin-bottom:22px">${r.head ? `<div style="width:120px;font:600 17px/22px -apple-system;color:#fff;padding-top:8px">${r.head}</div>` : ''}${r.items.map((j) => tile(j, scale)).join('')}</div>`).join('')}</body></html>`
const shoot = async (html, out) => {
  const p = await browser.newPage({ deviceScaleFactor: 1 })
  await p.setContent(html)
  const box = await p.evaluate(() => { const b = document.body.getBoundingClientRect(); return { w: Math.ceil(b.width), h: Math.ceil(b.height) } })
  await p.setViewportSize({ width: box.w, height: box.h })
  await p.screenshot({ path: out, fullPage: true })
  await p.close()
}
for (const [key, d] of Object.entries(DESIGNS)) {
  const mine = jobs.filter((j) => j.key === key)
  await shoot(board(d.name, [{ items: mine.filter((j) => !j.light) }, { items: mine.filter((j) => j.light) }], 0.5), join(here, `${key}-sheet.png`))
}
const ids = STATES.map((s) => s.id)
await shoot(board('Three ways to choose where each language plays · dark', Object.entries(DESIGNS).map(([key, d]) => ({ head: d.name, items: ids.map((id) => jobs.find((j) => j.key === key && j.id === id && !j.light)) })), 0.5), join(here, 'compare-dark.png'))
await browser.close()
console.log(`${jobs.length} mockups rendered, ${Object.keys(DESIGNS).length + 1} sheets`)
