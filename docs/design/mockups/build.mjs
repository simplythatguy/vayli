import { readFileSync } from 'node:fs'
// Builds every Ting mockup from src/theme/tokens.ts, then renders each to PNG with Playwright WebKit.
// Run from Ting/: node docs/design/mockups/build.mjs [playwright module dir]
// Every colour, size and radius here comes from the token file. One function per component.
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { theme } from '../../../src/theme/tokens.ts'
import { respellSyllable, MANDARIN_SYLLABLES } from '../../../src/core/respell.ts'

const { color, zh, readingAid: aid, en, space, radius, size, dottedUnderline } = theme
const here = dirname(fileURLToPath(import.meta.url))
const css = (n) => {
  const h = n.toString(16).padStart(8, '0')
  const a = parseInt(h.slice(6), 16) / 255
  return a === 1 ? `#${h.slice(0, 6)}` : `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a.toFixed(3)})`
}
const W = { regular: 400, medium: 500, semibold: 600, bold: 700 }
const ts = (s) => `font-size:${s.size}px;line-height:${s.lineHeight}px;font-weight:${W[s.weight]};letter-spacing:${s.tracking}px;`

// ---------- device frame (iPhone 14, 390 x 844, safe area 47 / 34) ----------
const SAFE_TOP = 47
const SAFE_BOTTOM = 34
const M = space.margin
const BAR_BOTTOM = SAFE_BOTTOM + size.bottomBarLift
const CONTENT_BOTTOM = BAR_BOTTOM + size.bottomBarHeight + space.s16
// Centred compositions (DESIGN-SYSTEM section 7, "One statement sits in the centre"): the free space runs from the
// bottom of the top area to the top of the bottom action. Tops are y from the screen top, bottoms are distances from the screen bottom.
const FREE_TOP = { plain: SAFE_TOP, ear: SAFE_TOP + size.earStatusHeight, header: SAFE_TOP + size.headerHeight }
const FREE_BOTTOM = { bar: BAR_BOTTOM + size.bottomBarHeight, none: SAFE_BOTTOM }
// Drawn pitch lines over respelled syllables, and the transcript bands that make room for them (DESIGN-SYSTEM section 6).
const PITCH = { small: { w: 10, h: 5, gap: 2, stroke: 1.5 }, large: { w: 16, h: 8, gap: 2, stroke: 2 } }
const BAND = { soundItOut: aid.band.soundItOut, both: aid.band.both } // the token bands already include the pitch line

const styles = `
:root{${Object.entries(color).map(([k, v]) => `--${k}:${css(v)};`).join('')}}
*{box-sizing:border-box;margin:0;padding:0}
body{background:#202020;}
.screen{width:390px;height:844px;background:var(--page);position:relative;overflow:hidden;color:var(--ink);
  font-family:-apple-system,"SF Pro Text","PingFang SC",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.status{position:absolute;top:0;left:0;right:0;height:${SAFE_TOP}px;display:flex;align-items:center;justify-content:space-between;padding:6px 30px 0 46px;font:600 17px/22px -apple-system;z-index:20}
.status .r{display:flex;gap:6px;align-items:center}
.home{position:absolute;bottom:8px;left:50%;width:134px;height:5px;margin-left:-67px;border-radius:3px;background:var(--ink);z-index:30}
svg.i{display:block;flex:none}
.sym{display:block;flex:none;background:currentColor}
.zh-live{${ts(zh.live)}} .zh-word{${ts(zh.word)}} .zh-card{${ts(zh.card)}} .zh-sug{${ts(zh.suggestion)}} .zh-row{${ts(zh.row)}} .zh-wall{${ts(zh.wall)}}
.py-ruby{${ts(aid.ruby)}} .py-inline{${ts(aid.inline)}} .py-inline2{${ts(aid.inlineSecond)}} .py-syl{${ts(aid.syllable)}} .py-row{${ts(aid.row)}}
.en-display{${ts(en.display)};font-variant-numeric:tabular-nums} .en-title{${ts(en.title)}} .en-tr{${ts(en.translation)}} .en-meaning{${ts(en.meaning)}}
.en-body{${ts(en.body)}} .en-button{${ts(en.button)}} .en-sec{${ts(en.secondary)}} .en-meta{${ts(en.meta)}} .en-badge{${ts(en.badge)}}
.tab{font-variant-numeric:tabular-nums}
/* transcript */
.flow{display:flex;flex-wrap:wrap;column-gap:${size.wordGap}px;align-items:flex-end}
.w{display:inline-flex;flex-direction:column;align-items:flex-start}
.aid{display:inline-flex;align-items:flex-end;white-space:nowrap}
.aid .syl{display:inline-flex;flex-direction:column;align-items:center;gap:var(--pg)}
.aid .sp{width:.3em}
.w .py{${ts(aid.ruby)};height:${BAND.soundItOut}px;color:var(--accent);white-space:nowrap;display:flex;flex-direction:column;align-items:flex-start;align-self:center}
.flow.both .w .py{height:${BAND.both}px}
.w .py .second{${ts(aid.rubySecond)};color:var(--inkTertiary)}
.w .g{white-space:nowrap;display:flex}
.w .h{position:relative}
.w.new .h,.w.heard .h{color:var(--accent)}
.w.partial .h,.w.partial .p{color:var(--inkTertiary)}
.w.practising .h::after{content:"";position:absolute;left:0;right:0;bottom:0;height:${dottedUnderline.dot}px;
  background-image:radial-gradient(circle at ${dottedUnderline.dot / 2}px ${dottedUnderline.dot / 2}px,${css(dottedUnderline.color)} ${dottedUnderline.dot / 2}px,transparent ${dottedUnderline.dot / 2 + 0.2}px);
  background-size:${dottedUnderline.pitch}px ${dottedUnderline.dot}px;background-repeat:repeat-x}
.w.match .h{color:var(--ink)} .w.match .h::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--ink)}
.w.dim .h,.w.dim .p{color:var(--inkSecondary)}
.turn{margin-bottom:${size.turnGap}px}
.speaker{color:var(--inkTertiary);margin-bottom:4px;display:flex;align-items:center;gap:6px}
.trans{color:var(--inkTranslation);margin-top:${size.translationGap}px}
.trans .pt{color:var(--inkQuiet)}
.feed{position:absolute;left:${M}px;right:${M}px;display:flex;flex-direction:column;justify-content:flex-end;overflow:hidden}
/* controls */
.bar{position:absolute;left:${M}px;right:${M}px;bottom:${BAR_BOTTOM}px;height:${size.bottomBarHeight}px;display:flex;align-items:center;gap:${size.bottomBarGap}px;z-index:5}
.ib{width:${size.iconButton}px;height:${size.iconButton}px;display:flex;align-items:center;justify-content:center;position:relative;color:var(--ink);flex:none}
.ib.pressed{background:var(--pressedOnPage);border-radius:50%;transform:scale(0.96)}
.badge{position:absolute;top:8px;right:6px;min-width:${size.badge.minWidth}px;height:${size.badge.height}px;border-radius:${size.badge.height / 2}px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center;padding:0 5px}
.listen{flex:1;height:${size.listenControl}px;border-radius:${size.listenControl / 2}px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center;gap:10px}
.listen.off{background:transparent;border:1.5px solid var(--outline);color:var(--ink);border-radius:${radius.largeIncreased}px}
.meter{display:flex;align-items:center;gap:${size.meter.gap}px;height:${size.meter.max}px}
.meter i{display:block;width:${size.meter.width}px;border-radius:${size.meter.width / 2}px;background:currentColor}
.pill{height:${size.pill}px;border-radius:${size.pill / 2}px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center;gap:8px;padding:0 ${size.pillPadding}px;white-space:nowrap}
.pill.flex{flex:1}
.pill.outline{background:transparent;color:var(--ink);border:1.5px solid var(--outline);border-radius:${radius.large}px}
.tbtn{height:${size.minTarget}px;display:flex;align-items:center;gap:6px;color:var(--ink);padding:0 4px;white-space:nowrap}
.spin{width:20px;height:20px;border-radius:50%;border:2.5px solid currentColor;border-right-color:transparent}
/* header */
.header{position:absolute;top:${SAFE_TOP}px;left:${M - 14}px;right:${M - 14}px;height:${size.headerHeight}px;display:flex;align-items:center;gap:2px;z-index:6;background:var(--page)}
.header .title{flex:1}
.body{position:absolute;top:${SAFE_TOP + size.headerHeight}px;left:${M}px;right:${M}px;bottom:${SAFE_BOTTOM}px;overflow:hidden}
.ear{position:absolute;top:${SAFE_TOP}px;left:${M}px;right:${M}px;height:${size.earStatusHeight}px;display:flex;align-items:center;justify-content:space-between;z-index:6}
.ear span{display:flex;align-items:center;gap:6px;color:var(--inkQuiet)}
.ear span.on{color:var(--ink)}
.ear span:not(.on) .sf{opacity:.45}
/* surfaces */
.scrim{position:absolute;inset:0;background:var(--scrim);z-index:10}
.sheet{position:absolute;left:0;right:0;bottom:0;background:var(--raised);border-radius:${radius.extraLarge}px ${radius.extraLarge}px 0 0;z-index:11;padding:0 ${size.sheetPadding}px ${SAFE_BOTTOM + space.s16}px}
.handle{height:${size.sheetHandle.zone}px;display:flex;align-items:center;justify-content:center}
.handle i{width:${size.sheetHandle.width}px;height:${size.sheetHandle.height}px;border-radius:2px;background:var(--inkQuiet)}
.menu{position:absolute;width:${size.menuWidth}px;background:var(--raised);border-radius:${radius.largeIncreased}px;padding:${size.menuInset}px;z-index:11}
.menu .row{height:${size.menuRow}px;display:flex;align-items:center;gap:14px;padding:0 12px;border-radius:${radius.largeIncreased - size.menuInset}px}
.snack{position:absolute;left:${M}px;right:${M}px;bottom:${BAR_BOTTOM + space.s8}px;min-height:${size.snackbar.minHeight}px;background:var(--raisedHigh);border-radius:${radius.large}px;display:flex;align-items:center;justify-content:space-between;padding:0 8px 0 ${size.snackbar.padding}px;z-index:12;color:var(--inkSecondary)}
/* lists */
.row{display:flex;align-items:center;min-height:${size.rowOne}px;gap:12px}
.row .lbl{flex:1}
.val{color:var(--inkSecondary);display:flex;align-items:center;gap:6px}
.group{margin-bottom:${size.groupGap}px}
.day{color:var(--inkTertiary);margin:0 0 4px}
.sw{width:${size.switchTrack.width}px;height:${size.switchTrack.height}px;border-radius:${size.switchTrack.height / 2}px;border:${size.switchTrack.outline}px solid var(--outline);position:relative;flex:none}
.sw i{position:absolute;top:50%;border-radius:50%;background:var(--outline)}
.sw.off i{width:${size.switchHandle.off}px;height:${size.switchHandle.off}px;left:${(size.switchTrack.height - size.switchHandle.off) / 2 - size.switchTrack.outline}px;margin-top:-${size.switchHandle.off / 2}px}
.sw.on{background:var(--primary);border-color:var(--primary)}
.sw.on i{width:${size.switchHandle.on}px;height:${size.switchHandle.on}px;right:${(size.switchTrack.height - size.switchHandle.on) / 2 - size.switchTrack.outline}px;margin-top:-${size.switchHandle.on / 2}px;background:var(--onPrimary);display:flex;align-items:center;justify-content:center;color:var(--primary)}
.seg{display:flex;gap:20px}
.seg span{height:${size.minTarget}px;display:flex;align-items:center;gap:6px;color:var(--inkQuiet)}
.seg span.sel{color:var(--ink);font-weight:500}
.field{height:${size.field.height}px;display:flex;align-items:center;gap:8px;border-bottom:${size.field.hairline}px solid var(--outline)}
.field.focus{border-bottom:${size.field.focusedHairline}px solid var(--ink)}
.field.err{border-bottom:${size.field.focusedHairline}px solid var(--error)}
.progress{flex:1;height:${size.progress.thickness}px;display:flex;gap:${size.progress.gap}px;align-items:center;position:relative}
.progress b{height:${size.progress.thickness}px;border-radius:2px;background:var(--primary)}
.progress u{flex:1;height:${size.progress.thickness}px;border-radius:2px;background:var(--track)}
.progress s{position:absolute;right:0;width:${size.progress.stop}px;height:${size.progress.stop}px;border-radius:50%;background:var(--primary)}
.center{position:absolute;left:${M}px;right:${M}px;display:flex;flex-direction:column}
.mid{position:absolute;left:${M}px;right:${M}px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.blk{display:flex;flex-direction:column;align-items:center;width:100%}
.field.mid-f{justify-content:center}
.caret{display:inline-block;width:2px;height:22px;background:var(--ink);vertical-align:-5px;margin-left:1px}
`

// ---------- icons: real SF Symbols ----------
// sf/<name>.png are Apple's symbols exported by sf-export.swift at a 96 pt point size (monochrome; only the alpha is used).
// Each is scaled by its point size and painted with the current ink colour as a mask, so it takes token colours.
// The earbuds are hierarchical exports (white body, grey tip) drawn as images at the given height.
const EARBUDS = { 'airpod.left': 'airpodpro.left', 'airpod.right': 'airpodpro.right', airpods: 'airpodspro' }
const sfFile = (name) => readFileSync(new URL(`./sf/${name}.png`, import.meta.url))
const sfData = (name) => 'data:image/png;base64,' + sfFile(name).toString('base64')
const pngSize = (buf) => [buf.readUInt32BE(16), buf.readUInt32BE(20)]
const SF_POINT = 96
const icon = (name, px = size.icon) => {
  if (EARBUDS[name]) return `<img class="i sf" alt="" src="${sfData(EARBUDS[name])}" style="height:${px}px;width:auto">`
  const [w, h] = pngSize(sfFile(name)).map((v) => (v * px) / SF_POINT)
  return `<span class="i sym" style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;-webkit-mask:url(${sfData(name)}) center/contain no-repeat"></span>`
}

const statusBar = () =>
  `<div class="status"><span>9:41</span><span class="r"><svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#fff"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="#fff"/><rect x="10" y="3" width="3" height="9" rx="1" fill="#fff"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#fff"/></svg><svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.4 6.8a6.5 6.5 0 0 1 9.2 0L11.2 8.2a4.5 4.5 0 0 0-6.4 0zM1 4.4a9.9 9.9 0 0 1 14 0l-1.4 1.4a7.9 7.9 0 0 0-11.2 0z" fill="#fff"/></svg><svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" stroke="#fff" stroke-opacity=".4" fill="none"/><rect x="2" y="2" width="17" height="9" rx="2" fill="#fff"/><rect x="24.5" y="4.5" width="1.6" height="4" rx=".8" fill="#fff" fill-opacity=".4"/></svg></span></div>`
const screen = (inner, title) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=390"><title>${title}</title><style>${styles}</style></head><body><div class="screen">${statusBar()}${inner}<div class="home"></div></div></body></html>`

// ---------- transcript ----------
const w = (h, p, s = 'known', punct = '') => ({ h, p, s, punct })
// ---------- reading aid: accent-free respelling with a drawn pitch line over each syllable ----------
// Respellings come from the learning core (src/core/respell.ts), so the mockups show what the app will show.
// Pitch lines and the bands that hold them follow DESIGN-SYSTEM section 6 (the owner's 2026-12-07 decision).
// tokens.ts does not have them yet (its band is still 18), so they are defined here until it does.
// PITCH and BAND are defined with the frame constants above.
// On a 10 x 5 grid: high flat, rising, dipping then rising, falling. Neutral tone has no line.
const TONE_LINE = { 1: 'M1 1H9', 2: 'M1 4.3L9 .7', 3: 'M1 1.6Q4.6 6.4 9 .8', 4: 'M1 .7L9 4.3' }
const MARKS = { ā: ['a', 1], á: ['a', 2], ǎ: ['a', 3], à: ['a', 4], ē: ['e', 1], é: ['e', 2], ě: ['e', 3], è: ['e', 4], ī: ['i', 1], í: ['i', 2], ǐ: ['i', 3], ì: ['i', 4], ō: ['o', 1], ó: ['o', 2], ǒ: ['o', 3], ò: ['o', 4], ū: ['u', 1], ú: ['u', 2], ǔ: ['u', 3], ù: ['u', 4], ǖ: ['ü', 1], ǘ: ['ü', 2], ǚ: ['ü', 3], ǜ: ['ü', 4] }
const SYLLABLE = new Set(MANDARIN_SYLLABLES)
// "chōngdiànqì zài nǎli" -> [[{ base: 'chong', tone: 1 }, ...], [{ base: 'zai', tone: 4 }], ...]: words split on spaces, syllables by the pinyin table.
const pinyinWords = (pinyin) => pinyin.trim().split(/\s+/).map((word) => {
  const letters = [], tones = []
  for (const ch of word.toLowerCase().replace(/['’]/g, '')) { const m = MARKS[ch]; letters.push(m ? m[0] : ch); tones.push(m ? m[1] : 0) }
  const split = (i) => {
    if (i === letters.length) return []
    for (let len = Math.min(6, letters.length - i); len > 0; len--) {
      const base = letters.slice(i, i + len).join('')
      if (!SYLLABLE.has(base)) continue
      const rest = split(i + len)
      if (rest) return [{ base, tone: Math.max(...tones.slice(i, i + len)) || 5 }, ...rest]
    }
    return null
  }
  const out = split(0)
  if (!out) throw new Error(`not pinyin: ${word}`)
  return out
})
const pitchLine = (tone, P) => `<svg width="${P.w}" height="${P.h}" viewBox="0 0 10 5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" style="display:block;overflow:visible">${TONE_LINE[tone] ? `<path d="${TONE_LINE[tone]}" stroke-width="${P.stroke}" vector-effect="non-scaling-stroke"/>` : ''}</svg>`
// The respelling of a word or phrase, each syllable under its pitch line, syllables joined with "-", words with a space.
const aidHtml = (pinyin, P = PITCH.small) => `<span class="aid" style="--pg:${P.gap}px">${pinyinWords(pinyin).map((word) => word.map((x, i) => `${i ? '<span class="hy">-</span>' : ''}<span class="syl">${pitchLine(x.tone, P)}<span>${respellSyllable(x.base)}</span></span>`).join('')).join('<span class="sp"> </span>')}</span>`
const respellText = (pinyin) => pinyinWords(pinyin).map((word) => word.map((x) => respellSyllable(x.base)).join('-')).join(' ')
let AID = 'soundItOut'
const sayIt = (p, P) => (AID === 'pinyin' ? p : aidHtml(p, P))
const aidOf = (x) => x.s !== 'new' ? '' : AID === 'both' ? `${aidHtml(x.p)}<span class="second">${x.p}</span>` : AID === 'none' ? '' : sayIt(x.p)
const words = (list) =>
  `<div class="flow ${AID === 'both' ? 'both' : ''}">${list.map((x) => `<span class="w ${x.s}"><span class="py">${aidOf(x)}</span><span class="g zh-live"><span class="h">${x.h}</span>${x.punct ? `<span class="p">${x.punct}</span>` : ''}</span></span>`).join('')}</div>`
const turn = ({ speaker, zhWords, enText, enPartial = '', ownerFirst = false }) => {
  const head = speaker ? `<div class="speaker en-meta">${speaker}</div>` : ''
  const english = enText !== undefined ? `<div class="trans en-tr">${enText}${enPartial ? ` <span class="pt">${enPartial}</span>` : ''}</div>` : ''
  const chinese = zhWords ? words(zhWords) : ''
  return `<div class="turn">${head}${ownerFirst ? english.replace('trans en-tr', 'en-tr" style="color:var(--inkTranslation);margin-bottom:2px') + chinese : chinese + english}</div>`
}
const T0 = () => ({
  dinner: turn({ speaker: 'Lin', zhWords: [w('你', 'nǐ'), w('今天', 'jīntiān'), w('晚上', 'wǎnshang', 'heard'), w('在家', 'zàijiā', 'practising'), w('吃饭', 'chīfàn'), w('吗', 'ma', 'known', '？')], enText: 'Are you eating at home tonight?' }),
  pork: turn({ zhWords: [w('我', 'wǒ'), w('做了', 'zuòle', 'heard'), w('红烧肉', 'hóngshāoròu', 'new', '，'), w('做', 'zuò', 'heard'), w('多了', 'duōle', 'known', '。')], enText: 'I made braised pork, and made too much.' }),
  porkSaved: turn({ zhWords: [w('我', 'wǒ'), w('做了', 'zuòle', 'heard'), w('红烧肉', 'hóngshāoròu', 'practising', '，'), w('做', 'zuò', 'heard'), w('多了', 'duōle', 'known', '。')], enText: 'I made braised pork, and made too much.' }),
  you: turn({ speaker: 'You', ownerFirst: true, enText: 'Sure, I’d love some. Thank you!', zhWords: [w('好啊', 'hǎoa', 'known', '，'), w('我', 'wǒ'), w('想', 'xiǎng'), w('吃', 'chī'), w('一点', 'yìdiǎn', 'practising', '。'), w('谢谢', 'xièxie', 'known', '！')] }),
  milk: turn({ speaker: 'Speaker 2', zhWords: [w('冰箱', 'bīngxiāng', 'new'), w('里', 'lǐ'), w('的', 'de'), w('牛奶', 'niúnǎi', 'heard'), w('是', 'shì'), w('谁', 'shéi', 'practising'), w('的', 'de', 'known', '？'), w('快', 'kuài', 'practising'), w('过期', 'guòqī', 'new'), w('了', 'le', 'known', '。')], enText: 'Whose milk is in the fridge? It’s about to expire.' }),
  partial: turn({ speaker: 'Lin', zhWords: [w('周末', 'zhōumò', 'heard'), w('我们', 'wǒmen'), w('一起', 'yìqǐ', 'practising'), w('打扫', 'dǎsǎo', 'new'), w('一下', 'yíxià', 'partial'), w('厨房', 'chúfáng', 'partial'), w('吧', 'ba', 'partial')], enText: 'This weekend let’s', enPartial: 'clean the kitchen' }),
})
const T = T0()
const feed = (html, top = SAFE_TOP + size.earStatusHeight + space.s8, bottom = CONTENT_BOTTOM) =>
  `<div class="feed" style="top:${top}px;bottom:${bottom}px">${html}</div>`
// ---------- calm transcript (owner, 2026-12-07; docs/design/calm-transcript.md) ----------
// "we can have as many features as we want, but the app is smart enough to only show you what you need when you need it".
// Chinese is plain running text: no gaps between words, no reading aid inside the line, one ordinary line height.
// Marigold marks only the turn's spotlight (the one word most worth learning now); dots mark words the owner is practising.
// At a pause the spotlight's gloss (word, respelling, meaning) arrives under the English. Holding a word opens a band over
// that one line with its respelling and meaning. Sizes are not in tokens.ts yet; calm-transcript.md lists the token changes.
const CALM = {
  old: { zh: [32, 42], en: [20, 26], enStep: [18, 24], turn: 28, gloss: [17, 15] }, // the old size, calm treatment: separates size from annotation
  large: { zh: [28, 38], en: [20, 27], enStep: [18, 24], turn: 28, gloss: [17, 15] },
  hand: { zh: [24, 34], en: [19, 26], enStep: [17, 23], turn: 24, gloss: [17, 15] },
  small: { zh: [21, 30], en: [17, 23], enStep: [16, 21], turn: 20, gloss: [17, 15] },
  table: { zh: [34, 46], en: [26, 33], enStep: [24, 31], turn: 32, gloss: [24, 20] },
}
const PEEK_BAND = aid.peekBand // one row in every mode: respelling (with pitch lines), pinyin in Both, meaning
const dots = `background-image:radial-gradient(circle at ${dottedUnderline.dot / 2}px ${dottedUnderline.dot / 2}px,${css(dottedUnderline.color)} ${dottedUnderline.dot / 2}px,transparent ${dottedUnderline.dot / 2 + 0.2}px);background-size:${dottedUnderline.pitch}px ${dottedUnderline.dot}px;background-repeat:repeat-x`
const calmStyle = `<style>
.cz{display:flex;flex-wrap:wrap;align-items:flex-end}
.cw{position:relative;white-space:nowrap;display:inline-flex;flex-direction:column;align-items:flex-start}
.cw .hg{position:relative}
.cw.spot .hg,.cw.c-new .hg,.cw.c-heard .hg{color:var(--accent)}
.cw.partial{color:var(--inkTertiary)}
.cw.dots .hg::after{content:"";position:absolute;left:0;right:0;bottom:1px;height:${dottedUnderline.dot}px;${dots}}
.cw.dots.s .hg::after{left:2px} .cw.dots.e .hg::after{right:2px}
.cw.held .hg::after{content:"";position:absolute;left:0;right:0;bottom:1px;height:2px;background:var(--ink)}
.cw .peek{position:absolute;left:0;top:0;display:flex;align-items:flex-end;gap:8px;white-space:nowrap}
.cw .peek.end{left:auto;right:0}
.cw .rb{${ts(aid.ruby)};height:${BAND.soundItOut}px;color:var(--accent);display:flex;align-items:flex-end;white-space:nowrap}
.gl{display:flex;align-items:flex-end;flex-wrap:wrap;column-gap:10px;margin-top:8px}
.sline{display:flex;flex-wrap:wrap;column-gap:8px;row-gap:2px;align-items:flex-end;color:var(--inkTertiary);margin-top:4px}
</style>`
// One word: glyphs, pinyin, its state for a beginner and for an intermediate learner, trailing punctuation, meaning here.
const cw = (h, p, beg, mid = beg, punct = '', mean = '') => ({ h, p, beg, mid, punct, mean })
// Classes by direction. spot (chosen): the spotlight and practising dots only. plain: nothing. marks: every state coloured.
const wordClass = (x, st, o, isSpot) => {
  if (o.mode === 'plain') return ''
  if (o.mode === 'spot') {
    if (isSpot) return 'spot'
    if ((o.practise ?? []).includes(x.h)) return 'dots'
    if (st !== 'practising' || o.seen?.has(x.h)) return ''
    o.seen?.add(x.h)
    return 'dots'
  }
  return st === 'new' || st === 'heard' ? `c-${st}` : st === 'practising' ? 'dots' : ''
}
// from / to: the words of one chunk (indices into the whole turn, so partialFrom and the spotlight still apply).
const calmWords = (t, o, from = 0, to = t.words.length) => {
  const s = CALM[o.scale ?? 'hand']
  const spot = o.mode === 'spot' ? spotOf(t, o) : null
  const ruby = o.ruby && t.who === 'roommate' || o.ruby === 'all'
  return `<div class="cz" style="font-size:${s.zh[0]}px;line-height:${s.zh[1]}px;${ruby ? `column-gap:${size.wordGap}px;` : ''}${o.zhInk ? `color:var(--${o.zhInk});` : ''}${o.zhWeight ? `font-weight:${o.zhWeight};` : ''}${o.side === 'end' && t.who === 'owner' ? 'justify-content:flex-end;' : ''}">${t.words.slice(from, to).map((x, j) => {
    const i = from + j
    const partial = o.partialFrom !== undefined && i >= o.partialFrom
    const st = x[o.level ?? 'beg']
    const held = o.held === x.h
    const cls = partial ? 'partial' : `${wordClass(x, st, o, spot === x)}${held ? ' held' : ''}`
    const band = held ? PEEK_BAND : 0
    // The peek: how the word sounds (pitch lines over the respelling; pinyin beside it in Both mode) and what it means here.
    const peek = held ? `<span class="peek ${o.peekEnd ? 'end' : ''}"><span class="py-ruby" style="color:var(--accent)">${aidHtml(x.p)}</span>${o.aid === 'both' ? `<span class="py-ruby" style="color:var(--inkTertiary)">${x.p}</span>` : ''}<span class="en-sec" style="color:var(--inkSecondary)">${x.mean}</span></span>` : ''
    if (ruby) {
      const rb = `<span class="rb">${!partial && st === 'new' ? aidHtml(x.p) : ''}</span>`
      return `<span class="cw ${cls}">${rb}<span><span class="hg">${x.h}</span>${x.punct}</span></span>`
    }
    // Running text: one box per character, so a line breaks between any two characters as Chinese does (never before
    // punctuation, which rides on the character before it). Marks span the word's characters; the peek rides on the word
    // (here on its first character; at a line end it is pulled back to end at the word's last character).
    const chars = [...x.h]
    return chars.map((ch, j) => {
      const first = j === 0, lastC = j === chars.length - 1
      const pad = band && (o.peekEnd ? lastC : first) ? `padding-top:${band}px` : band ? `padding-top:${band}px` : ''
      // A chunk's closing punctuation hangs into the right margin, so it never wraps alone or pulls its character down.
      const punct = !lastC ? '' : i === to - 1 && o.layout !== 'para' && o.side !== 'end' && x.punct ? `<span style="position:absolute;left:100%;bottom:0">${x.punct}</span>` : x.punct
      return `<span class="cw ${cls} ${first ? 's' : ''} ${lastC ? 'e' : ''}" style="${pad}">${(o.peekEnd ? lastC : first) ? peek : ''}<span><span class="hg">${ch}</span>${punct}</span></span>`
    }).join('')
  }).join('')}</div>`
}
// The spotlight: at most one word per roommate turn, decided when its first sentence ends (the learning core picks it).
const spotOf = (t, o) => (t.who !== 'roommate' ? null : t.words.find((x) => x.h === (o.spotOverride ?? t.spot?.[o.level ?? 'beg'])) ?? null)
const gloss = (x, [zs, as] = CALM.hand.gloss) => `<div class="gl"><span style="font-size:${zs}px;line-height:${zs + 5}px;color:var(--ink)">${x.h}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--inkSecondary)">${aidHtml(x.p)}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--inkTertiary)">${x.mean}</span></div>`
const soundLine = (t) => `<div class="sline py-row">${t.words.map((x) => `<span>${aidHtml(x.p)}</span>`).join('')}</div>`
const calmTurn = (t, o = {}) => {
  if (o.layout !== 'para') return chunkTurn(t, o)
  const s = CALM[o.scale ?? 'hand']
  const step = (o.level ?? 'beg') === 'mid' && t.who === 'roommate'
  const [es, el] = step ? s.enStep : s.en
  const enInk = t.who === 'owner' ? 'inkTertiary' : step ? 'inkTranslation' : 'inkSecondary'
  const head = t.name && o.names !== false ? `<div class="speaker en-meta">${t.name}</div>` : ''
  const english = `<div style="font-size:${es}px;line-height:${el}px;color:var(--${enInk})">${o.enPartial !== undefined ? `${o.enPartial[0]} <span style="color:var(--inkQuiet)">${o.enPartial[1]}</span>` : t.en}</div>`
  const chinese = calmWords(t, o) + (o.mode === 'sound' ? soundLine(t) : '')
  const spot = o.mode === 'spot' && o.gloss ? spotOf(t, o) : null
  const body = t.who === 'owner' ? english + `<div style="height:2px"></div>` + chinese : chinese + `<div style="height:4px"></div>` + english + (spot ? gloss(spot, s.gloss) : '')
  return `<div class="turn" data-turn style="margin-bottom:${o.last ? 0 : o.turnGap ?? s.turn}px;${o.inset && t.who === 'owner' ? `padding-left:${o.inset}px` : ''}">${head}${body}</div>`
}
// turns: [turn, options-for-that-turn] pairs merged over the shared options.
// Chunk layout: `recede` turns on the focus transcript; `focus` is 'chunk' (the newest chunk: someone is speaking),
// 'turn' (a pause: the last roommate turn and anything after it) or 'all' (the owner is scrolling). Distances count
// chunks across turns.
const calmFeed = (turns, o = {}) => {
  const seen = new Set() // practising words already dotted in this conversation
  const count = (t) => (o.layout === 'para' ? 1 : t.ch.length)
  const n = turns.reduce((a, [t]) => a + count(t), 0)
  // At a pause the focus is the last roommate turn and everything after it (the owner's reply reads with the question).
  const lastRoommate = Math.max(0, turns.findLastIndex(([t]) => t.who === 'roommate'))
  const turnStart = turns.slice(0, lastRoommate).reduce((a, [t]) => a + count(t), 0)
  const focusFrom = !o.recede || o.focus === 'all' ? 0 : o.focus === 'turn' ? turnStart : n - 1
  let g = 0
  return calmStyle + turns.map(([t, own = {}], i) => {
    const g0 = g
    g += count(t)
    return calmTurn(t, { ...o, ...own, seen, g0, n, focusFrom, last: i === turns.length - 1 && !o.tail })
  }).join('') + (o.tail ?? '')
}

// ---------- chunks (owner, 2026-12-07: "theres like no seperation, I think it would be easier to seperate small chunks rather than on big blob of text") ----------
// A turn is a run of short chunks: one sentence, or one clause of a long sentence, each with its English directly under
// its Chinese. Three distances, each clearly larger than the last: inside a chunk, between chunks of one speaker, between
// speakers. The owner's turns sit on an inset in quieter ink. docs/design/calm-transcript.md section 10.
// Owner, 2026-12-07, on two calm reference screens: "do you see how minimalist spotify is?". Each chunk is a tight pair:
// the Chinese carries the weight (semibold), the English sits 2 under it, smaller and lighter; pairs are 20 apart and
// turns 40. Two tones: what is being said now, and what has been said (`said`: ladder steps for every earlier chunk).
const CHUNK = {
  hand: { cpl: 14, inner: 2, chunk: 20, turn: 40, rest: 232, edgeTop: 56, edgeBottom: 40, said: 1, zhWeight: 600, en: [17, 23] },
  table: { cpl: 10, inner: 2, chunk: 28, turn: 56, rest: 272, edgeTop: 72, edgeBottom: 48, said: 1, zhWeight: 600, en: [24, 31] },
}
const OWNER_INSET = 32
const CHUNK_MIN = 4 // characters (punctuation excluded): a shorter sentence does not end a chunk, except at the turn's end
const CLAUSE_MIN = 8 // a clause mark ends a chunk once the chunk holds this many characters
const SENTENCE_MARK = /[。？！；…?!;]$/
const CLAUSE_MARK = /[，、：,:]$/
// The rule on final text that carries punctuation. The pause and length fallbacks (missing punctuation) are in the doc.
const chunkStarts = (words, cpl) => {
  const starts = [0]
  let n = 0
  words.forEach((x, i) => {
    n += [...x.h].length
    const next = words[i + 1]
    if (!next) return
    if ((SENTENCE_MARK.test(x.punct) && n >= CHUNK_MIN) || (CLAUSE_MARK.test(x.punct) && n >= CLAUSE_MIN) || n + [...next.h].length > 2 * cpl) {
      starts.push(i + 1)
      n = 0
    }
  })
  return starts
}
// Ink steps down a ladder as a chunk recedes from the focus: one step per chunk of distance, at most two (one at table).
const LADDER = ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary', 'inkQuiet']
const ink = (base, d) => LADDER[Math.min(base + d, LADDER.length - 1)]
// The gloss belongs to its chunk: 4 under the English (not 8), so it reads with its chunk and not the next one.
const chunkGloss = (x, [zs, as], d) => `<div class="gl" style="margin-top:4px"><span style="font-size:${zs}px;line-height:${zs + 5}px;color:var(--${ink(0, d)})">${x.h}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--${ink(1, d)})">${aidHtml(x.p)}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--${ink(3, d)})">${x.mean}</span></div>`
// Per-turn options: en { [chunk]: [final, tail] | [''] (closed, English not arrived: one line reserved) | null (open, none yet) },
// upto (words shown so far), partialFrom, gloss, held.
const chunkTurn = (t, o) => {
  const scale = o.scale ?? 'hand'
  const s = CALM[scale]
  const g = { ...CHUNK[scale === 'table' ? 'table' : 'hand'], ...o.gaps }
  const owner = t.who === 'owner'
  const step = (o.level ?? 'beg') === 'mid' && !owner
  const [es, el] = o.enSize ?? g.en
  if (!owner) {
    const want = chunkStarts(t.words, g.cpl).join()
    const got = t.ch.map(([k]) => k).join()
    if (want !== got) throw new Error(`chunk rule gives ${want}, data has ${got}: ${t.en}`)
  }
  const spot = o.mode === 'spot' ? spotOf(t, o) : null
  const spotAt = spot ? t.words.indexOf(spot) : -1
  // The speaker line: the name when the speaker changes; the 12-hour time only where a conversation starts.
  const head = t.name && o.names !== false ? `<div class="speaker en-meta">${t.name}${t.time ? ` · ${t.time}` : ''}</div>` : ''
  const end = o.side === 'end' && owner
  const chunks = t.ch.map(([from, en], k) => {
    const gi = (o.g0 ?? 0) + k
    const d = gi < (o.focusFrom ?? 0) ? o.saidStep ?? g.said : 0
    const to = Math.min(t.ch[k + 1]?.[0] ?? t.words.length, o.upto ?? Infinity)
    if (to <= from) return ''
    const zhInk = ink(owner ? 1 : 0, d)
    const enInk = ink(owner ? 3 : step ? 2 : 1, d)
    const live = o.en && k in o.en ? o.en[k] : [en]
    const english = live === null ? '' : `<div style="font-size:${es}px;line-height:${el}px;min-height:${el}px;color:var(--${enInk})">${live[0]}${live[1] ? ` <span style="color:var(--inkQuiet)">${live[1]}</span>` : ''}</div>`
    const chinese = calmWords(t, { ...o, zhInk, zhWeight: o.zhWeight ?? g.zhWeight }, from, to)
    const glossHere = o.gloss && spotAt >= from && spotAt < to ? chunkGloss(spot, s.gloss, d) : ''
    const gap = english ? `<div style="height:${g.inner}px"></div>` : ''
    const body = owner ? english + gap + chinese : chinese + gap + english + glossHere
    const pin = gi === o.n - 1 ? ' data-pin' : ''
    return `<div data-chunk${pin}${o.anchor === k ? ' data-anchor' : ''} style="margin-top:${k ? g.chunk : 0}px;${end ? 'text-align:right;' : ''}">${body}</div>`
  })
  const inset = owner && o.side !== 'end' && o.side !== 'none' ? `padding-left:${OWNER_INSET}px;` : ''
  const sideEnd = end ? 'padding-left:48px;' : ''
  return `<div class="turn" data-turn style="margin-bottom:${o.last ? 0 : g.turn}px;${inset}${sideEnd}">${head}${chunks.join('')}</div>`
}

// ---------- soft edges (owner, 2026-12-07: "i want it to blur/fade on the top and bottom where text overflows") ----------
// One component for every scrolling area. An edge exists only where content runs past it. In the band, content goes out
// of focus and into the black together: a real blur ramp (stacked backdrop blurs, strongest at the edge) under a black
// fade on a smoothstep curve. The overlay sits inside the scrolling area, so nothing outside it (bars, controls) is touched.
const EDGE_BLUR = 8 // pt of blur at the very edge
const EDGE_LAYERS = 6
const SMOOTH = [0, 0.25, 0.5, 0.75, 1].map((t) => [t, 1 - t * t * (3 - 2 * t)]) // black alpha by distance into the band
const edge = (side, band) => {
  const dir = side === 'top' ? 'to bottom' : 'to top'
  const layers = Array.from({ length: EDGE_LAYERS }, (_, j) => {
    const i = j + 1
    const blur = (EDGE_BLUR * (i / EDGE_LAYERS) ** 2).toFixed(2)
    // Layer i is solid from the edge to a and clear from b: the strongest blur covers only the part nearest the edge.
    const a = ((1 - i / EDGE_LAYERS) * 100).toFixed(1)
    const b = ((1 - (i - 1) / EDGE_LAYERS) * 100).toFixed(1)
    const mask = `linear-gradient(${dir},#000 0%,#000 ${a}%,transparent ${b}%)`
    return `<i style="-webkit-backdrop-filter:blur(${blur}px);backdrop-filter:blur(${blur}px);-webkit-mask-image:${mask};mask-image:${mask}"></i>`
  }).join('')
  const fade = `linear-gradient(${dir},${SMOOTH.map(([t, a]) => `rgba(0,0,0,${a.toFixed(3)}) ${t * 100}%`).join(',')})`
  return `<div class="edge ${side}" style="height:${band}px">${layers}<b style="background:${fade}"></b></div>`
}
const softStyle = `<style>
.soft{position:absolute;overflow:hidden}
.soft>.col{position:absolute;left:0;right:0;top:0}
.edge{position:absolute;left:0;right:0;pointer-events:none;z-index:3;opacity:0}
.edge.top{top:0}.edge.bottom{bottom:0}
.edge i,.edge b{position:absolute;inset:0;display:block}
</style>`
// mode: rest (Live: the newest chunk's top held on the rest line once the conversation reaches it; a short one starts at
// the top), top (lists and History: from the top), anchor (scrolled back: the [data-anchor] chunk's top at y).
const PLACE = `<script>(()=>{const run=()=>{for(const f of document.querySelectorAll('[data-soft]')){
const col=f.querySelector('.col'),H=f.clientHeight,h=col.offsetHeight,m=f.dataset.soft;let top=0;
if(m==='rest'){const pin=col.querySelector('[data-pin]');const restY=Math.max(H-+f.dataset.rest,H/2);if(pin){const pt=pin.offsetTop,pb=pt+pin.offsetHeight;top=pt>restY?restY-pt:0;if(top+pb>H-8)top=H-8-pb}if(top+h>H)top=H-h}
if(m==='anchor'){top=+f.dataset.y-col.querySelector('[data-anchor]').offsetTop}
if(m==='bottom'){top=Math.min(0,H-h)}
col.style.transform='translateY('+top+'px)';
const s=(v,b)=>Math.max(0,Math.min(1,v/b));
f.querySelector('.edge.top').style.opacity=s(-top,+f.dataset.et);f.querySelector('.edge.bottom').style.opacity=s(top+h-H,+f.dataset.eb);
f.dataset.top=top;f.dataset.h=h}};run();addEventListener('load',run)})()</script>`
const soft = (html, { top = SAFE_TOP + size.earStatusHeight + space.s8, bottom = CONTENT_BOTTOM, left = M, right = M, mode = 'rest', y = 0, scale = 'hand' } = {}) => {
  const g = CHUNK[scale === 'table' ? 'table' : 'hand']
  return `${softStyle}<div class="soft" data-soft="${mode}" data-y="${y}" data-rest="${g.rest}" data-et="${g.edgeTop}" data-eb="${g.edgeBottom}" style="top:${top}px;bottom:${bottom}px;left:${left}px;right:${right}px"><div class="col">${html}</div>${edge('top', g.edgeTop)}${edge('bottom', g.edgeBottom)}</div>${PLACE}`
}

const CONVO = {
  dinner: { who: 'roommate', name: 'Lin', time: '9:40 PM', ch: [[0, 'Are you eating at home tonight?']], en: 'Are you eating at home tonight?', spot: { beg: '在家', mid: null }, words: [cw('你', 'nǐ', 'known'), cw('今天', 'jīntiān', 'heard', 'known'), cw('晚上', 'wǎnshang', 'new', 'practising'), cw('在家', 'zàijiā', 'new', 'known', '', 'at home'), cw('吃饭', 'chīfàn', 'heard', 'known'), cw('吗', 'ma', null, null, '？')] },
  yes: { who: 'owner', ch: [[0, 'Yes, I am.']], en: 'Yes, I am.', words: [cw('对', 'duì', 'heard', 'known', '，'), cw('我', 'wǒ', 'known'), cw('在家', 'zàijiā', 'new', 'known', '。')] },
  pork: { who: 'roommate', name: 'Lin', ch: [[0, 'I made braised pork and made too much.'], [5, 'Do you want some?']], en: 'I made braised pork and made too much. Do you want some?', spot: { beg: '一点', mid: '红烧肉' }, words: [cw('我', 'wǒ', 'known'), cw('做了', 'zuòle', 'new', 'known'), cw('红烧肉', 'hóngshāoròu', 'new', 'new', '，', 'braised pork'), cw('做', 'zuò', 'new', 'known'), cw('多了', 'duōle', 'new', 'known', '，'), cw('你', 'nǐ', 'known'), cw('要不要', 'yàobuyào', 'new', 'practising'), cw('吃', 'chī', 'heard', 'known'), cw('一点', 'yìdiǎn', 'new', 'practising', '？', 'a little')] },
  you: { who: 'owner', ch: [[0, 'Sure, I’d love some.'], [5, 'Thank you!']], en: 'Sure, I’d love some. Thank you!', words: [cw('好啊', 'hǎoa', 'heard', 'known', '，'), cw('我', 'wǒ', 'known'), cw('想', 'xiǎng', 'new', 'known'), cw('吃', 'chī', 'heard', 'known'), cw('一点', 'yìdiǎn', 'new', 'practising', '。'), cw('谢谢', 'xièxie', 'practising', 'known', '！')] },
  milk: { who: 'roommate', ch: [[0, 'Whose milk is in the fridge?'], [7, 'It’s about to expire.'], [10, 'If nobody wants it, I’ll throw it out tomorrow.'], [17, 'If it’s yours, finish it tonight.']], en: 'Whose milk is in the fridge? It’s about to expire. If nobody wants it, I’ll throw it out tomorrow. If it’s yours, finish it tonight.', spot: { beg: '牛奶', mid: '过期' }, words: [
    cw('冰箱', 'bīngxiāng', 'new', 'practising', '', 'fridge'), cw('里', 'lǐ', 'new', 'known', '', 'in'), cw('的', 'de', null), cw('牛奶', 'niúnǎi', 'heard', 'known', '', 'milk'), cw('是', 'shì', 'heard', 'known'), cw('谁', 'shéi', 'new', 'known', '', 'who'), cw('的', 'de', null, null, '？'),
    cw('快', 'kuài', 'new', 'practising', '', 'about to'), cw('过期', 'guòqī', 'new', 'new', '', 'expire'), cw('了', 'le', null, null, '。'),
    cw('如果', 'rúguǒ', 'new', 'known', '', 'if'), cw('没人', 'méirén', 'new', 'heard', '', 'nobody'), cw('要', 'yào', 'new', 'known', '，', 'wants'), cw('我', 'wǒ', 'known'), cw('明天', 'míngtiān', 'new', 'known', '', 'tomorrow'), cw('就', 'jiù', 'new', 'known'), cw('扔了', 'rēngle', 'new', 'new', '。', 'throw out'),
    cw('你', 'nǐ', 'known'), cw('要是', 'yàoshi', 'new', 'heard', '', 'if'), cw('喝', 'hē', 'heard', 'known', '', 'drink'), cw('的话', 'dehuà', 'new', 'practising', '，'), cw('今天', 'jīntiān', 'heard', 'known'), cw('晚上', 'wǎnshang', 'new', 'practising', '', 'evening'), cw('喝完', 'hēwán', 'new', 'known', '', 'finish drinking'), cw('吧', 'ba', null, null, '。')] },
}
// A quick back-and-forth of short turns (one roommate, so the name shows on the first turn only), and the next turn.
const BACK = [
  { who: 'roommate', name: 'Lin', ch: [[0, 'Have you eaten?']], spot: { beg: '吃饭', mid: null }, words: [cw('你', 'nǐ', 'known'), cw('吃饭', 'chīfàn', 'heard', 'known', '', 'eat, have a meal'), cw('了', 'le', null), cw('吗', 'ma', null, null, '？')] },
  { who: 'owner', ch: [[0, 'Not yet.']], words: [cw('还没', 'háiméi', 'new', 'known', '。')] },
  { who: 'roommate', ch: [[0, 'Then let’s eat together!']], words: [cw('那', 'nà', 'known'), cw('一起', 'yìqǐ', 'practising', 'known'), cw('吃', 'chī', 'known'), cw('吧', 'ba', null, null, '！')] },
  { who: 'owner', ch: [[0, 'Sure. What are we having?']], words: [cw('好', 'hǎo', 'known', 'known', '。'), cw('我们', 'wǒmen', 'known'), cw('吃', 'chī', 'known'), cw('什么', 'shénme', 'heard', 'known', '？')] },
  { who: 'roommate', ch: [[0, 'Dumplings, I made them myself.']], spot: { beg: '饺子', mid: '饺子' }, words: [cw('饺子', 'jiǎozi', 'new', 'new', '，', 'dumplings'), cw('我', 'wǒ', 'known'), cw('自己', 'zìjǐ', 'heard', 'known'), cw('包', 'bāo', 'new', 'heard', '', 'wrap'), cw('的', 'de', null, null, '。')] },
  { who: 'owner', ch: [[0, 'Wow, thank you!']], words: [cw('哇', 'wa', 'known', 'known', '，'), cw('谢谢', 'xièxie', 'known'), cw('你', 'nǐ', 'known', 'known', '！')] },
  { who: 'roommate', ch: [[0, 'You’re welcome. Come and eat!']], words: [cw('不', 'bù', 'known'), cw('客气', 'kèqi', 'known', 'known', '。'), cw('快', 'kuài', 'known'), cw('来', 'lái', 'known', 'known', '！')] },
]
const NEXT = { who: 'roommate', ch: [[0, 'Let’s clean the kitchen together this weekend.']], words: [cw('周末', 'zhōumò', 'heard', 'known'), cw('我们', 'wǒmen', 'known'), cw('一起', 'yìqǐ', 'practising', 'known'), cw('打扫', 'dǎsǎo', 'new', 'new'), cw('一下', 'yíxià', 'known'), cw('厨房', 'chúfáng', 'new', 'heard'), cw('吧', 'ba', null, null, '。')] }
// Live is the focus transcript: chunks recede from the newest; the soft edges show where there is more.
const LIVE = { mode: 'spot', recede: true }
const LONG = [[CONVO.dinner, { gloss: true }], [CONVO.yes], [CONVO.pork, { gloss: true, names: false }], [CONVO.you]]
// The conversation the owner rejected (2026-12-07), at a pause just after the paragraph, and while it is being spoken.
const CALM_PAUSE = (o = {}) => calmFeed([...LONG, [CONVO.milk, { gloss: true }]], { ...LIVE, focus: 'turn', ...o })
const SPEAKING_MILK = [CONVO.milk, { upto: 23, partialFrom: 20, en: { 2: ['If nobody wants it, I’ll throw it out', 'tomorrow.'], 3: null } }]
const CALM_SPEAKING = (o = {}) => calmFeed([...LONG, SPEAKING_MILK], { ...LIVE, focus: 'chunk', ...o })
const SCROLLED = (o = {}) => calmFeed([[CONVO.dinner, { gloss: true }], [CONVO.yes], [CONVO.pork, { gloss: true, anchor: 0 }], [CONVO.you], [CONVO.milk, { gloss: true }], [NEXT, { upto: 4, partialFrom: 3, en: { 0: ['This weekend', 'let’s'] } }]], { ...LIVE, focus: 'all', ...o })
const RETURNED = (o = {}) => calmFeed([...LONG.slice(2), [CONVO.milk, { gloss: true }], [NEXT, { upto: 6, partialFrom: 4, en: { 0: ['This weekend let’s', 'clean'] } }]], { ...LIVE, focus: 'chunk', ...o })
const LATEST = `<div style="position:absolute;left:0;right:0;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px;display:flex;justify-content:center;z-index:6"><span class="tbtn en-button">${icon('arrow.down', 18, 2)}Latest</span></div>`

// The reply suggestion: the lightbulb and the sound pair share one row; the Chinese is plain and quieter than the transcript;
// how to say it is one respelled line under it (no per-word ruby, so the characters keep even spacing); then the English.
const SUGGEST = [['是', 'shì'], ['我的', 'wǒde', '，'], ['我', 'wǒ'], ['今天', 'jīntiān'], ['晚上', 'wǎnshang'], ['喝完', 'hēwán', '。']]
const suggestion = () => `<div class="turn" style="margin-bottom:0">
  <div style="display:flex;align-items:center;justify-content:space-between;height:${size.minTarget}px;margin:-12px 0 -8px"><span style="color:var(--inkTertiary)">${icon('lightbulb', 15)}</span>${soundPair({ color: 'var(--inkSecondary)', edge: 'end' })}</div>
  <div style="font-size:20px;line-height:28px;color:var(--inkSecondary)">${SUGGEST.map(([h, , pu = '']) => h + pu).join('')}</div>
  <div class="sline py-row" style="margin-top:2px">${SUGGEST.map(([, p]) => `<span>${aidHtml(p)}</span>`).join('')}</div>
  <div class="en-sec" style="color:var(--inkTertiary);margin-top:4px">It’s mine, I’ll finish it tonight.</div></div>`

// ---------- Live controls ----------
const meter = (hs) => `<span class="meter">${hs.map((h) => `<i style="height:${h}px"></i>`).join('')}</span>`
const IDLE = Array(size.meter.bars).fill(size.meter.min)
const listen = (state) => {
  switch (state) {
    case 'idle': return `<div class="listen">${meter(IDLE)}</div>`
    case 'speaking': return `<div class="listen">${meter([10, 22, 28, 16, 8])}</div>`
    case 'connecting': return `<div class="listen"><span class="spin"></span><span class="en-button">Connecting</span></div>`
    case 'reconnecting': return `<div class="listen"><span class="spin"></span><span class="en-button">Reconnecting</span></div>`
    case 'paused': return `<div class="listen off">${icon('mic.slash')}<span class="en-button">Paused</span></div>`
    case 'allow': return `<div class="listen">${icon('mic')}<span class="en-button">Allow microphone</span></div>`
    case 'key': return `<div class="listen">${icon('key')}<span class="en-button">Add your key</span></div>`
  }
}
const liveBar = (state, { badge = '12', pressed = '' } = {}) =>
  `<div class="bar"><div class="ib ${pressed === 'learn' ? 'pressed' : ''}">${icon('book')}${badge ? `<span class="badge en-badge tab">${badge}</span>` : ''}</div>${listen(state)}<div class="ib ${pressed === 'more' ? 'pressed' : ''}">${icon('ellipsis')}</div></div>`
const ear = (left, right) =>
  `<div class="ear en-sec"><span class="${left ? 'on' : ''}">${icon('airpod.left', 16, 1.8)}English</span><span class="${right ? 'on' : ''}">中文${icon('airpod.right', 16, 1.8)}</span></div>`
// A problem on a running screen: one centred block docked 8 above the bar (on the listen control's axis), message then fix.
const ERROR_DOCK = space.s8 + en.secondary.lineHeight + size.minTarget
const errorLine = (text, action) =>
  `<div data-block style="position:absolute;left:${M}px;right:${M}px;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px;display:flex;flex-direction:column;align-items:center;text-align:center;z-index:6">
   <div style="display:flex;align-items:flex-start;justify-content:center;gap:6px"><span style="color:var(--error);margin-top:1px">${icon('exclamationmark.triangle', 18, 2)}</span><span class="en-sec" style="color:var(--ink)">${text}</span></div>${action ? `<span class="tbtn en-button">${action}</span>` : ''}</div>`

// ---------- shared chrome ----------
// Play and play slowly: one look everywhere a word or phrase plays. Two bare SF Symbols on one centre line, each with a
// full hit area (52 x 48; 72 x 72 on the listening card's front). No fill, no outline. `edge` pulls the pair out by the
// hit area's spare width so the glyph, not the hit area, lines up with the text edge.
const PAIR = { regular: { w: 52, h: size.minTarget, glyph: size.icon }, large: { w: 72, h: 72, glyph: 32 } }
// centred: the pair is the visible block of a centred composition, so its hit slack hangs past the block (top and bottom)
// and it shifts by a quarter of the glyph-width difference so the two glyphs' ink, not their hit areas, is centred.
const soundPair = ({ large = false, color: c = 'var(--ink)', disabled = false, edge = '', centred = false } = {}) => {
  const P = large ? PAIR.large : PAIR.regular
  const [sw] = pngSize(sfFile('speaker.wave.2')).map((v) => (v * P.glyph) / SF_POINT)
  const [tw] = pngSize(sfFile('tortoise')).map((v) => (v * P.glyph) / SF_POINT)
  const sh = (pngSize(sfFile('speaker.wave.2'))[1] * P.glyph) / SF_POINT
  const centre = centred ? `margin:-${((P.h - sh) / 2).toFixed(1)}px 0;transform:translateX(-${((tw - sw) / 4).toFixed(1)}px);` : ''
  const pull = edge === 'start' ? `margin-left:-${((P.w - sw) / 2).toFixed(1)}px;` : edge === 'end' ? `margin-right:-${((P.w - tw) / 2).toFixed(1)}px;` : ''
  return `<div class="pair" style="display:flex;flex:none;${pull}${centre}color:${disabled ? 'var(--inkDisabled)' : c}">${['speaker.wave.2', 'tortoise'].map((n) => `<div class="ib" style="width:${P.w}px;height:${P.h}px;color:inherit">${icon(n, P.glyph)}</div>`).join('')}</div>`
}
// centred: the title sits on the screen's centre line (the header's insets are equal); the chevron stays at the leading edge.
const header = (title, trailing = '', back = true, centred = false) =>
  `<div class="header">${back ? `<div class="ib" style="width:48px;height:48px">${icon('chevron.left', 22, 2)}</div>` : '<div style="width:14px"></div>'}${centred ? `<div class="en-title" data-htitle style="position:absolute;left:0;right:0;text-align:center;pointer-events:none">${title}</div><span style="flex:1"></span>` : `<div class="title en-title">${title}</div>`}${trailing}</div>`
// One centred block in the free space between `top` (y) and `bottom` (distance from the screen bottom).
const mid = (inner, top, bottom, gap = 0) =>
  `<div class="mid" style="top:${top}px;bottom:${bottom}px"><div class="blk" data-block style="gap:${gap}px">${inner}</div></div>`
const bottomPill = (label, opts = '') =>
  `<div class="bar">${opts}<div class="pill flex en-button">${label}</div></div>`

// ---------- screens ----------
const S = {}
const LIVE_FULL = T.dinner + T.pork + T.you + T.milk

S['live-02-connecting'] = ['Live: first connection', liveBar('connecting')]
// Calm Live (calm-transcript.md). The ear row is hidden while the route is as expected; its 32 pt band stays empty so
// nothing moves when it appears. The Learn count hides while a conversation is going on and returns when Live is quiet.
S['live-03-speaking'] = ['Live: Lin speaking a paragraph, beginner (chunk in progress; earlier chunks recede)', soft(CALM_SPEAKING()) + liveBar('speaking', { badge: '' })]
S['live-04-both-ears'] = ['Live: intermediate learner, route shown after the AirPod connects', ear(true, false) + soft(CALM_PAUSE({ level: 'mid' })) + liveBar('speaking', { badge: '' })]
S['live-05-reconnecting'] = ['Live: reconnecting', soft(CALM_PAUSE()) + liveBar('reconnecting', { badge: '' })]
S['live-06-paused'] = ['Live: paused (Learn count back)', soft(CALM_PAUSE()) + liveBar('paused')]
S['live-07-demo-no-key'] = ['Live: no key yet, demo conversation',
  `<div class="ear en-meta" style="color:var(--inkTertiary)">Demo conversation</div>` + soft(CALM_PAUSE()) + liveBar('key', { badge: '' })]
S['live-08-route-problem'] = ['Live: split not possible (Mono Audio on)',
  `<div class="ear en-sec"><span>${icon('airpods', 16)}Both ears hear both languages</span></div>` + soft(calmFeed([[CONVO.pork, { gloss: true }], [CONVO.you]], { ...LIVE, focus: 'turn' }), { bottom: CONTENT_BOTTOM - space.s16 + ERROR_DOCK + space.s16 }) +
  errorLine('Mono Audio is on, so the ears can’t be split.', 'Fix') + liveBar('speaking', { badge: '' })]
S['live-09-mic-permission'] = ['Live: microphone permission needed',
  mid(`<div class="en-title">Ting can’t hear the room</div><div class="en-sec" style="color:var(--inkTertiary)">Microphone access is off for Ting.</div>`, FREE_TOP.plain, FREE_BOTTOM.bar, 6) + liveBar('allow', { badge: '' })]
S['live-10-suggestion'] = ['Live: reply suggestion after Lin asks', soft(calmFeed([[CONVO.pork, { gloss: true }], [CONVO.you], [CONVO.milk, { gloss: true }]], { ...LIVE, focus: 'turn', tail: suggestion() })) + liveBar('idle', { badge: '' })]
// The route lives one step away: the menu's first row shows it while the ear row is hidden.
S['live-11-menu-open'] = ['Live: more menu open', soft(CALM_PAUSE()) + liveBar('idle', { pressed: 'more', badge: '' }) +
  `<div class="menu en-body" style="right:${M}px;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px">${[['airpod.right', 'AirPod and iPhone'], ['magnifyingglass', 'Search'], ['text.quote', 'Phrases'], ['clock', 'History'], ['gearshape', 'Settings']].map(([i, l]) => `<div class="row">${i.startsWith('airpod') ? `<span style="width:24px;display:flex;justify-content:center">${icon(i, 20)}</span>` : icon(i)}<span>${l}</span></div>`).join('')}</div>`]
S['live-12-scrolled-back'] = ['Live: owner scrolling back (every chunk in focus, both edges soft, way back to live)', soft(SCROLLED(), { mode: 'anchor', y: 150, bottom: CONTENT_BOTTOM + 40 }) + LATEST + liveBar('speaking', { badge: '' })]
S['live-14-pause'] = ['Live: beginner, a pause after the paragraph (the turn comes into focus; the gloss arrives under its chunk)', soft(CALM_PAUSE()) + liveBar('idle', { badge: '' })]
S['live-15-hold-word'] = ['Live: holding 过期 opens its line with how it sounds and what it means', soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, held: '过期' }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
S['live-16-table'] = ['Live: phone lying flat on the table (table size)', soft(calmFeed([...LONG, [CONVO.milk, { gloss: true }]], { ...LIVE, focus: 'turn', scale: 'table' }), { scale: 'table' }) + liveBar('idle', { badge: '' })]
S['live-17-intermediate'] = ['Live: intermediate learner at the same pause', soft(CALM_PAUSE({ level: 'mid' })) + liveBar('idle', { badge: '' })]
S['live-18-back-and-forth'] = ['Live: a quick back-and-forth of short turns', soft(calmFeed(BACK.map((t) => [t]), { ...LIVE, focus: 'chunk' })) + liveBar('speaking', { badge: '' })]
S['live-19-short'] = ['Live: a short conversation (it fits, so no edge is soft)', soft(calmFeed([[CONVO.dinner, { gloss: true }], [CONVO.yes]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
S['live-20-returned'] = ['Live: just after returning to live (the next turn in focus, the rest receded)', soft(RETURNED()) + liveBar('speaking', { badge: '' })]

// The word sheet: one word or phrase. Its first row is the Chinese with the sound pair at the end, on one centre line.
// `source` is where the owner heard it (speaker, time, sentence); a phrase from Search has none.
const marked = (segs, cls = 'zh-row') => `<div class="flow" style="column-gap:0;margin-top:2px">${segs.map(([h, st]) => `<span class="w ${st}"><span class="g ${cls}"><span class="h">${h}</span></span></span>`).join('')}</div>`
const sheet = ({ zh, phrase = false, py, meaning, literal, source, saved, markKnown = true }) => `<div class="scrim"></div>
<div class="sheet"><div class="handle"><i></i></div>
 <div style="display:flex;align-items:center;gap:12px"><span class="${phrase ? 'zh-live' : 'zh-word'}" style="flex:1">${zh}</span>${soundPair({ edge: 'end' })}</div>
 <div style="display:flex;align-items:flex-end;flex-wrap:wrap;column-gap:12px;row-gap:4px;margin-top:4px"><span class="py-inline" style="color:var(--inkSecondary)">${aidHtml(py, PITCH.large)}</span><span class="py-inline2" style="color:var(--inkTertiary)">${py}</span></div>
 <div class="en-meaning" style="margin-top:16px">${meaning}</div>
 ${literal ? `<div class="en-sec" style="color:var(--inkTertiary);margin-top:2px">literally “${literal}”</div>` : ''}
 ${source ? `<div style="margin-top:28px"><div class="en-meta" style="color:var(--inkTertiary)">${source.who}</div>${marked(source.segs)}<div class="en-sec" style="color:var(--inkTranslation);margin-top:4px">${source.en}</div></div>` : ''}
 <div style="display:flex;align-items:center;gap:16px;margin-top:32px">${markKnown ? '<span class="tbtn en-button" style="color:var(--inkSecondary)">Mark known</span>' : ''}
 ${saved ? `<div class="pill flex outline en-button" style="color:var(--ink)">${icon('checkmark', 20)}Saved</div>` : `<div class="pill flex en-button">Save</div>`}</div></div>`
const PORK = { zh: '红烧肉', py: 'hóngshāoròu', meaning: 'braised pork', literal: 'red-cooked meat', source: { who: 'Lin, 9:40 PM', segs: [['我', 'dim'], ['做了', 'dim'], ['红烧肉', 'match'], ['，做多了。', 'dim']], en: 'I made braised pork, and made too much.' } }
const wordSheet = (saved) => soft(calmFeed([[CONVO.dinner, { gloss: true }], [CONVO.yes], [CONVO.pork]], { ...LIVE, focus: 'turn', practise: saved ? ['红烧肉'] : [] }), { bottom: 844 - 360, mode: 'bottom' }) + liveBar('idle', { badge: '' }) + sheet({ ...PORK, saved })

// A result or phrase row: the Chinese with its word mark and the respelling beside it, the meaning, then quiet facts.
// state: new | heard (accent glyphs) | practising (saved: dotted underline) | known | plain (white).
// zh.row (22/30) and readingAid.row (15/20) share a bottom edge; this lift puts their baselines on one line.
const ROW_AID_LIFT = 3
// Calm (owner, 2026-12-07: "most words are new so its just a bunch of yellow words"): New and Heard rows are plain; only a
// saved word keeps its dots. Where it was heard is the row's own fact line.
const resultRow = ({ zh, py, meaning, literal, meta, state = 'plain' }) => `<div class="res" style="margin-bottom:${space.s24}px">
  <div style="display:flex;align-items:flex-end;flex-wrap:wrap;column-gap:12px"><span class="w ${state === 'practising' ? 'practising' : 'plain'}"><span class="g zh-row"><span class="h">${zh}</span></span></span><span class="py-row" style="color:var(--inkTertiary);padding-bottom:${ROW_AID_LIFT}px">${sayIt(py)}</span></div>
  <div class="en-body" style="color:var(--inkSecondary)">${meaning}</div>
  ${literal ? `<div class="en-sec" style="color:var(--inkTertiary)">literally “${literal}”</div>` : ''}
  ${meta ? `<div class="en-sec" style="color:var(--inkTertiary)">${meta}</div>` : ''}</div>`

// ---------- Search ----------
// The iOS keyboard, drawn as a neutral stand-in (system chrome, not Ting's): 336 tall with the predictive bar.
const KB = { height: 336, bg: '#2B2B2B', key: '#575757', mod: '#3A3A3A' }
const keyboard = () => {
  const key = (label, w = 32, bg = KB.key) => `<span style="width:${w}px;height:42px;border-radius:5px;background:${bg};display:flex;align-items:center;justify-content:center;font:400 22px/1 -apple-system;color:#fff">${label}</span>`
  const row = (keys, pad = 3) => `<div style="display:flex;justify-content:center;gap:6px;padding:0 ${pad}px;margin-top:11px">${keys}</div>`
  return `<div style="position:absolute;left:0;right:0;bottom:0;height:${KB.height}px;background:${KB.bg};z-index:8">
  <div style="height:44px"></div>
  ${row([...'qwertyuiop'].map((c) => key(c)).join(''))}
  ${row([...'asdfghjkl'].map((c) => key(c)).join(''))}
  ${row(key('⇧', 42, KB.mod) + '<span style="width:8px"></span>' + [...'zxcvbnm'].map((c) => key(c)).join('') + '<span style="width:8px"></span>' + key('⌫', 42, KB.mod))}
  ${row(key('<span style="font-size:16px">123</span>', 88, KB.mod) + key('<span style="font-size:16px">space</span>', 188) + key('<span style="font-size:16px">search</span>', 88, KB.mod))}</div>`
}
const KB_TOP = 844 - KB.height
// The search field replaces the header: magnifier, the query (or the placeholder), a clear button, and Cancel.
const searchField = (query, { focused = true } = {}) => `<div class="header" style="left:${M}px;right:${M - 4}px;gap:12px"><div class="field ${focused ? 'focus' : ''}" style="flex:1;gap:8px"><span style="color:var(--inkTertiary)">${icon('magnifyingglass', 20)}</span>${query ? `<span class="en-body" style="flex:1;white-space:nowrap;overflow:hidden">${query}${focused ? '<span class="caret"></span>' : ''}</span><span style="color:var(--inkQuiet)">${icon('xmark.circle.fill', 18)}</span>` : `${focused ? '<span class="caret" style="margin-left:0"></span>' : ''}<span class="en-body" style="color:var(--inkQuiet);flex:1">English or 中文</span>`}</div><span class="tbtn en-button">Cancel</span></div>`
const results = (html, keyboardUp) => `<div class="body" style="padding-top:${space.s16}px;${keyboardUp ? `bottom:${KB.height}px` : ''}">${html}</div>`
const FRIDGE = [
  { zh: '冰箱', py: 'bīngxiāng', meaning: 'fridge', meta: 'Heard from Speaker 2, today', state: 'heard' },
  { zh: '冰柜', py: 'bīngguì', meaning: 'freezer', state: 'new' },
  { zh: '冷藏', py: 'lěngcáng', meaning: 'keep cold, refrigerate', state: 'new' },
]
const CHARGER = { zh: '充电器在哪里？', py: 'chōngdiànqì zài nǎli', meaning: 'Where is the charger?', literal: 'charger at which place', meta: 'Translated' }
const CHARGER_WORDS = [
  { zh: '充电器', py: 'chōngdiànqì', meaning: 'charger', state: 'new' },
  { zh: '在', py: 'zài', meaning: 'at, in; to be there', state: 'known' },
  { zh: '哪里', py: 'nǎli', meaning: 'where', meta: 'Heard from Lin, Sunday', state: 'known' },
]
S['sheet-01-word'] = ['Word sheet from a tapped word', wordSheet(false)]
S['sheet-02-word-saved'] = ['Word sheet, saved (mark behind turns to Practising)', wordSheet(true)]

// Learn
const wall = [['你好', '吃饭', '晚上', '冰箱'], ['过期', '红烧肉', '一起', '打扫'], ['周末', '牛奶', '快', '谁'], ['在家', '一点', '厨房']]
const wallInks = ['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary']
const searchIb = `<div class="ib" style="width:48px;height:48px">${icon('magnifyingglass', 22)}</div>`
S['learn-01-queue'] = ['Learn: today’s queue', header('Learn', searchIb) +
  `<div class="body" style="padding-top:${space.s24}px"><div class="zh-wall" style="display:flex;flex-wrap:wrap;column-gap:24px;row-gap:4px">${wall.flat().map((x, i) => `<span style="color:var(--${wallInks[Math.floor(i / 4)]})">${x}</span>`).join('')}</div></div>` + bottomPill('Review 18')]
S['learn-02-empty'] = ['Learn: nothing due', header('Learn', searchIb, true, true) +
  mid(`<div class="en-title">Nothing due</div><div class="en-sec" style="color:var(--inkTertiary)">Next review on Tuesday, 9 words</div>`, FREE_TOP.header, FREE_BOTTOM.bar, 6) + bottomPill(`${icon('mic', 20)}Practise speaking`)]
const sessionTop = (n, of) => `<div class="header" style="gap:12px"><div class="ib" style="width:48px;height:48px">${icon('chevron.left', 22, 2)}</div>
  <div class="progress"><b style="width:${(n / of) * 100}%"></b><u></u><s></s></div><span class="en-meta tab" style="color:var(--inkTertiary);width:56px;text-align:right;margin-right:14px">${n} of ${of}</span></div>`
const grades = () => `<div class="bar" style="gap:8px">${['Again', 'Hard', 'Good', 'Easy'].map((g) => g === 'Good' ? `<div class="pill flex en-button" style="padding:0">${g}</div>` : `<div class="tbtn en-button" style="flex:1;justify-content:center;height:56px">${g}</div>`).join('')}</div>`
S['learn-03-listen-card'] = ['Learn: listening card, before reveal', sessionTop(4, 18) +
  mid(`${soundPair({ large: true, centred: true })}<div class="en-meta" style="color:var(--inkTertiary)">Lin, Tuesday</div>`, FREE_TOP.header, FREE_BOTTOM.bar, 14) + bottomPill('Show')]
S['learn-04-listen-revealed'] = ['Learn: listening card, revealed, grading', sessionTop(4, 18) +
  `<div class="center" style="top:230px">${calmFeed([[{ ...CONVO.pork, name: 'Lin, Tuesday' }, { gloss: true, spotOverride: '红烧肉' }]], { mode: 'spot' })}
   <div style="margin-top:20px">${soundPair({ edge: 'start' })}</div></div>` + grades()]
const contour = (target, yours) => `<svg width="40" height="22" viewBox="0 0 40 22" fill="none" stroke-linecap="round"><path d="${target}" stroke="${css(color.inkQuiet)}" stroke-width="2" stroke-dasharray="0.1 4.5"/>${yours ? `<path d="${yours}" stroke="${css(color.ink)}" stroke-width="2.2"/>` : ''}</svg>`
const TONE = { 1: 'M4 5H36', 2: 'M4 17L36 4', 3: 'M4 9Q16 22 36 4', 4: 'M4 4L36 18', 5: 'M10 13H30' }
const speakCard = (mode) => {
  const syl = [['吃', 'chī', 1, mode === 'result' ? 'M4 6Q20 4 36 6' : mode === 'recording' ? 'M4 7Q20 4 36 6' : ''], ['了', 'le', 5, mode === 'result' ? 'M10 13H30' : mode === 'recording' ? 'M10 14H22' : ''], ['你', 'nǐ', 3, mode === 'result' ? 'M4 16L36 5' : '', 'nee'], ['呢', 'ne', 5, mode === 'result' ? 'M10 12H30' : '']]
  const top = `<div class="center" style="top:150px"><div class="speaker en-meta">Lin asked</div><div class="zh-row" style="color:var(--inkSecondary)">你吃饭了吗？</div><div class="en-sec" style="color:var(--inkTertiary);margin-top:2px">Have you eaten?</div></div>`
  const phrase = `<div class="center" style="top:330px"><div style="display:flex;gap:10px;align-items:flex-end">${syl.map(([h, p, tn, y, heard], i) => `<div style="display:flex;flex-direction:column;align-items:center;width:52px">${mode !== 'idle' ? contour(TONE[tn], y) : ''}<span class="py-syl" style="color:var(--inkSecondary);margin-top:4px">${mode === 'idle' ? aidHtml(p, PITCH.large) : respellText(p)}</span><span class="zh-live">${h}</span><span class="en-meta" style="color:var(--inkTertiary);height:18px;white-space:nowrap">${heard && mode === 'result' ? 'you: ' + heard : ''}</span></div>${i === 1 ? '<span class="zh-live" style="margin:0 -6px 18px">，</span>' : ''}`).join('')}<span class="zh-live" style="margin-bottom:18px">？</span></div>
   <div class="en-tr" style="color:var(--inkTranslation);margin-top:10px">I have. And you?</div>${mode === 'result' ? `<div class="en-sec" style="color:var(--inkTertiary);margin-top:20px">3 of 4 tones. 你 dips, then rises.</div>` : ''}
   <div style="margin-top:16px">${soundPair({ edge: 'start', disabled: mode === 'recording' })}</div></div>`
  let bottom
  if (mode === 'idle') bottom = `<div class="bar" style="justify-content:center;height:96px;bottom:${BAR_BOTTOM}px"><div style="width:96px;height:96px;border-radius:48px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center">${icon('mic', 32, 2)}</div></div>`
  if (mode === 'recording') bottom = `<div class="bar" style="justify-content:center;height:96px;bottom:${BAR_BOTTOM}px"><div style="width:96px;height:96px;border-radius:${radius.extraLarge}px;background:var(--primary);color:var(--onPrimary);display:flex;align-items:center;justify-content:center">${icon('stop.fill', 32)}</div></div>`
  if (mode === 'result') bottom = `<div class="bar"><div class="ib">${icon('arrow.counterclockwise')}</div><div class="pill flex en-button">Next</div></div>`
  return sessionTop(9, 18) + top + phrase + bottom
}
S['learn-05-speak-card'] = ['Learn: speaking card, ready', speakCard('idle')]
S['learn-06-speak-recording'] = ['Learn: speaking card, recording (live pitch)', speakCard('recording')]
S['learn-07-speak-result'] = ['Learn: speaking card, tone feedback', speakCard('result')]
// Session end: one centred reward. The words sit in a two-column grid; each is a centred stack of aid, glyphs, meaning.
S['learn-08-done'] = ['Learn: end of session', mid(`<div class="en-title">You know 4 more words</div>
  <div style="margin-top:${space.s40}px;width:100%;display:grid;grid-template-columns:1fr 1fr;column-gap:${space.s20}px;row-gap:${space.s32}px">${[['红烧肉', 'hóngshāoròu', 'braised pork'], ['冰箱', 'bīngxiāng', 'fridge'], ['过期', 'guòqī', 'expire'], ['在家', 'zàijiā', 'at home']].map(([h, p, m]) => `<div style="display:flex;flex-direction:column;align-items:center"><span class="py-ruby" style="color:var(--inkTertiary)">${sayIt(p)}</span><span class="zh-wall">${h}</span><span class="en-body" style="color:var(--inkSecondary)">${m}</span></div>`).join('')}</div>
  <div class="en-sec" style="color:var(--inkTertiary);margin-top:${space.s40}px">14 more reviewed. Next review on Tuesday.</div>`, FREE_TOP.plain, FREE_BOTTOM.bar) + bottomPill('Done')]

// Phrase bank
const phrases = [['你好', 'níhǎo', 'Hello', 'you good'], ['吃了吗？', 'chīle ma', 'Hi, how’s it going?', 'eaten yet?'], ['做多了', 'zuò duōle', 'made too much', 'made many'], ['快过期了', 'kuài guòqī le', 'about to go off', 'quickly past the date'], ['不好意思', 'bù hǎoyìsi', 'excuse me, sorry', 'not good meaning'], ['没关系', 'méi guānxi', 'it doesn’t matter', 'no connection'], ['等一下', 'děng yíxià', 'wait a moment', 'wait one time'], ['辛苦了', 'xīnkǔ le', 'thanks for all your work', 'it was bitter work'], ['慢慢来', 'mànmàn lái', 'take your time', 'slowly slowly come']]
S['phrases-01-list'] = ['Phrase bank', header('Phrases', `<div class="ib" style="width:48px;height:48px">${icon('magnifyingglass', 22, 2)}</div>`) +
  soft(`<div style="padding-top:${space.s16}px">${phrases.map(([z, py, m]) => resultRow({ zh: z, py, meaning: m, state: 'plain' })).join('')}</div>`, { top: SAFE_TOP + size.headerHeight, bottom: SAFE_BOTTOM, mode: 'top' })]
S['phrases-02-empty'] = ['Phrase bank, empty', header('Phrases', '', true, true) + mid(`<div class="en-title">No phrases yet</div>`, FREE_TOP.header, FREE_BOTTOM.none)]

// History
const hist = { Today: [['9:40 PM', '冰箱里的牛奶是谁的？', 'Lin and Speaker 2, 14 min'], ['8:12 AM', '早上好，你要喝咖啡吗？', 'Lin, 3 min']], Yesterday: [['10:05 PM', '周末我们一起打扫一下厨房吧', 'Lin, 26 min'], ['7:30 PM', '你今天晚上在家吃饭吗？', 'Lin, 9 min']], 'Monday, 1 December': [['8:14 PM', '快递到了，在门口。', 'Speaker 2, 2 min']] }
S['history-01-days'] = ['History by day', header('History', `<div class="ib" style="width:48px;height:48px">${icon('magnifyingglass', 22, 2)}</div>`) +
  `<div class="body" style="padding-top:${space.s16}px">${Object.entries(hist).map(([d, rows]) => `<div class="group"><div class="day en-meta">${d}</div>${rows.map(([t, z, m]) => `<div class="row" style="min-height:${size.rowTwo}px;align-items:flex-start;padding-top:10px"><span class="en-sec tab" style="color:var(--inkTertiary);width:44px;padding-top:5px">${t}</span><div class="lbl" style="min-width:0"><div class="zh-row" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${z}</div><div class="en-sec" style="color:var(--inkTranslation)">${m}</div></div></div>`).join('')}</div>`).join('')}</div>`]
S['history-02-conversation'] = ['History: one conversation (from the top; the bottom edge is soft because more follows)', header('Today, 9:40 PM', `<div class="ib" style="width:48px;height:48px">${icon('ellipsis', 22)}</div>`) + soft(calmFeed([...LONG, [CONVO.milk, { gloss: true }]], { mode: 'spot' }), { top: SAFE_TOP + size.headerHeight + space.s8, bottom: SAFE_BOTTOM, mode: 'top' })]
S['history-03-search'] = ['History: search by word',
  `<div class="header" style="left:${M}px;right:${M - 4}px;gap:12px"><div class="field focus" style="flex:1">${icon('magnifyingglass', 20, 2)}<span class="en-body">牛奶</span></div><span class="tbtn en-button">Cancel</span></div>
  <div class="body" style="padding-top:${space.s24}px">${[['Today, 9:40 PM', [['冰箱里的', 'dim'], ['牛奶', 'match'], ['是谁的？', 'dim']], 'Whose milk is in the fridge?'], ['Today, 8:12 AM', [['你要', 'dim'], ['牛奶', 'match'], ['还是咖啡？', 'dim']], 'Do you want milk or coffee?'], ['Saturday, 29 November', [['我去买', 'dim'], ['牛奶', 'match'], ['。', 'dim']], 'I’m going to buy milk.']].map(([d, segs, e]) => `<div style="margin:12px 0 18px"><div class="en-meta" style="color:var(--inkTertiary)">${d}</div><div class="flow" style="column-gap:0">${segs.map(([h, s]) => `<span class="w ${s}"><span class="g zh-row"><span class="h">${h}</span></span></span>`).join('')}</div><div class="en-sec" style="color:var(--inkTranslation)">${e}</div></div>`).join('')}</div>`]
S['history-04-empty'] = ['History, empty', header('History', '', true, true) + mid(`<div class="en-title">No conversations yet</div>`, FREE_TOP.header, FREE_BOTTOM.none)]

// Settings
const chev = `<span style="color:var(--inkQuiet)">${icon('chevron.right', 16)}</span>`
const srow = (label, value, trail = chev) => `<div class="row en-body"><span class="lbl">${label}</span><span class="val">${value}${trail}</span></div>`
S['settings-01-main'] = ['Settings', header('Settings') + `<div class="body" style="padding-top:${space.s16}px">
  <div class="group">${srow('Gemini key', '<span class="tab">•••• 7Qx</span>')}${srow('Speakers', '3')}</div>
  <div class="group">${srow('Words you know', 'HSK 2')}${srow('Reading aid', 'Sound it out')}</div>
  <div class="group">${srow('Data and privacy', '214 MB')}${srow('Latency', '<span class="tab">0.62 s behind</span>')}</div></div>`]
S['settings-02-key'] = ['Settings: Gemini key, rejected', header('Gemini key') + `<div class="body" style="padding-top:${space.s24}px">
  <div class="en-meta" style="color:var(--inkTertiary)">API key</div>
  <div class="field err"><span class="en-body tab" style="flex:1">AIzaSyD4••••••••••••••7Qx</span><span style="color:var(--inkSecondary)">${icon('eye', 22)}</span></div>
  <div class="en-sec" style="color:var(--error);margin-top:8px;display:flex;gap:6px;align-items:flex-start">${icon('exclamationmark.triangle', 18, 2)}Google rejected this key. Paste a new one.</div>
  <div class="en-sec" style="color:var(--inkTertiary);margin-top:20px">Stored only on this iPhone.</div>
  <span class="tbtn en-button" style="margin-top:12px;margin-left:-4px">Get a key</span></div>` + bottomPill(`${icon('doc.on.clipboard', 20)}Paste key`)]
S['settings-03-speakers'] = ['Settings: speakers, renaming one', header('Speakers') + `<div class="body" style="padding-top:${space.s16}px">
  <div class="row" style="min-height:${size.rowTwo}px"><div class="lbl"><div class="field focus" style="height:44px"><span class="en-body">Lin</span><span style="width:2px;height:22px;background:var(--ink)"></span></div></div></div>
  ${[['Speaker 2', 'Heard today'], ['Speaker 3', 'Heard Sunday']].map(([n, m]) => `<div class="row" style="min-height:${size.rowTwo}px"><div class="lbl"><div class="en-body">${n}</div><div class="en-sec" style="color:var(--inkTertiary)">${m}</div></div></div>`).join('')}</div>`]
S['settings-04-hsk'] = ['Settings: words you know', header('Words you know') + `<div class="body" style="padding-top:${space.s16}px">${['None', 'HSK 1', 'HSK 2', 'HSK 3', 'HSK 4', 'HSK 5', 'HSK 6'].map((l, i) => `<div class="row en-body" style="color:${i === 2 ? 'var(--ink)' : 'var(--inkQuiet)'};font-weight:${i === 2 ? 500 : 400}"><span class="lbl">${l}</span><span class="en-sec tab" style="color:var(--inkQuiet)">${['', '150', '300', '600', '1,200', '2,500', '5,000'][i]}</span><span style="width:24px">${i === 2 ? icon('checkmark', 20, 2.4) : ''}</span></div>`).join('')}</div>`]
S['settings-07-reading-aid'] = ['Settings: reading aid', header('Reading aid') + `<div class="body" style="padding-top:${space.s16}px">${[['Sound it out', aidHtml('xièxie')], ['Pinyin', 'xièxie'], ['Both', `${aidHtml('xièxie')}<span>/ xièxie</span>`]].map(([l, ex], i) => `<div class="row en-body" style="color:${i === 0 ? 'var(--ink)' : 'var(--inkQuiet)'};font-weight:${i === 0 ? 500 : 400}"><span class="lbl">${l}</span><span class="en-sec" style="color:var(--inkQuiet);display:flex;align-items:flex-end;gap:4px">${ex}</span><span style="width:24px">${i === 0 ? icon('checkmark', 20, 2.4) : ''}</span></div>`).join('')}</div>`]
const dataBody = (clips) => header('Data and privacy') + `<div class="body" style="padding-top:${space.s16}px">
  <div class="group"><div class="row en-body"><span class="lbl">Saved clips</span><span class="val tab">${clips}</span></div><div class="row en-body" style="${clips === '0 MB' ? 'color:var(--inkDisabled)' : ''}">${icon('trash', 22)}<span class="lbl">Delete clips</span></div></div>
  <div class="group"><div class="row en-body"><span class="lbl">Conversations</span><span class="val tab">41</span></div><div class="row en-body">${icon('trash', 22)}<span class="lbl">Delete all conversations</span></div></div>
  <div class="en-sec" style="color:var(--inkTertiary)">Transcripts, clips and your key stay on this iPhone. Audio goes to Google only while Ting is listening.</div></div>`
S['settings-05-data'] = ['Settings: data and privacy, clips deleted', dataBody('0 MB') + `
  <div class="snack en-sec">Clips deleted<span class="tbtn en-button" style="color:var(--ink)">Undo</span></div>`]
// Confirm sheet: one question, centred. Equal gaps above and below the text block (between the handle zone and the
// actions row); Cancel and Delete are equal halves, so the actions sit on the same centre line.
S['settings-08-delete-confirm'] = ['Settings: confirm deleting all conversations', dataBody('214 MB') + `<div class="scrim"></div>
<div class="sheet"><div class="handle"><i></i></div>
 <div data-block style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:${space.s8}px;margin:${space.s24}px 0">
  <div class="en-title">Delete all conversations?</div>
  <div class="en-sec" style="color:var(--inkTertiary)">41 conversations and their clips will be deleted. This can’t be undone.</div></div>
 <div data-acts style="display:flex;gap:${space.s8}px"><span class="tbtn en-button" style="flex:1 1 0;padding:0;justify-content:center;height:${size.pill}px;color:var(--inkSecondary)">Cancel</span><div class="pill en-button" style="flex:1 1 0;padding:0;background:var(--error);color:var(--onPrimary)">Delete</div></div></div>`]
S['settings-06-latency'] = ['Settings: latency readout', header('Latency') + `<div class="body" style="padding-top:${space.s24}px">
  <div class="en-display">0.62 s</div><div class="en-sec" style="color:var(--inkTertiary)">behind the speaker, last 10 minutes</div>
  <div style="margin-top:32px">${[['Microphone to Google', '0.11 s'], ['First translated audio', '0.38 s'], ['Audio to your ear', '0.13 s']].map(([l, v]) => `<div class="row en-body"><span class="lbl">${l}</span><span class="val tab">${v}</span></div>`).join('')}</div></div>`]

// First run
const EAR_SLACK = (176 - (64 + 16 + en.title.lineHeight)) / 2
const first = (title, inner, bar) => mid(`<div class="en-title">${title}</div>${inner}`, FREE_TOP.plain, bar ? FREE_BOTTOM.bar : FREE_BOTTOM.none) + bar
S['first-01-key'] = ['First run: paste key', first('Paste your Gemini key', `<div class="field mid-f" style="margin-top:28px;width:100%"><span class="en-body" style="color:var(--inkQuiet)">API key</span></div><div class="en-sec" style="color:var(--inkTertiary);margin-top:10px">Stored only on this iPhone.</div><div style="display:flex;justify-content:center;gap:${space.s32}px;margin:20px 0 -${(size.minTarget - en.button.lineHeight) / 2}px"><span class="tbtn en-button">Get a key</span><span class="tbtn en-button" style="color:var(--inkSecondary)">Try the demo</span></div>`, bottomPill(`${icon('doc.on.clipboard', 20)}Paste key`))]
S['first-02-key-checking'] = ['First run: checking the key', first('Paste your Gemini key', `<div class="field focus mid-f" style="margin-top:28px;width:100%"><span class="en-body tab">AIzaSyD4••••••••••••••7Qx</span></div><div class="en-sec" style="color:var(--inkTertiary);margin-top:10px">Stored only on this iPhone.</div><div style="display:flex;justify-content:center;gap:${space.s32}px;margin:20px 0 -${(size.minTarget - en.button.lineHeight) / 2}px;color:var(--inkDisabled)"><span class="tbtn en-button" style="color:inherit">Get a key</span><span class="tbtn en-button" style="color:inherit">Try the demo</span></div>`, bottomPill('<span class="spin"></span>Checking'))]
S['first-03-mic'] = ['First run: microphone', first('Allow the microphone', '', bottomPill(`${icon('mic', 20)}Allow`))]
S['first-04-ear'] = ['First run: which ear', first('Which ear is yours?', `<div style="display:flex;gap:12px;margin:${40 - EAR_SLACK}px 0 -${EAR_SLACK}px;width:100%">${[['airpod.left', 'Left'], ['airpod.right', 'Right']].map(([i, l]) => `<div style="flex:1;height:176px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px">${icon(i, 64, 1.4)}<span class="en-title">${l}</span></div>`).join('')}</div>`, '')]

// Search screens. Recent searches are plain rows; results are result rows; opening one is the word sheet.
S['search-01-recent'] = ['Search: empty field, recent searches', searchField('') + results(['fridge', '红烧肉', 'where is the charger'].map((q) => `<div class="row en-body" style="gap:14px"><span style="color:var(--inkQuiet)">${icon('clock.arrow.circlepath', 18)}</span><span class="lbl" style="color:var(--inkSecondary)">${q}</span></div>`).join(''), true) + keyboard()]
S['search-02-english'] = ['Search: typing English', searchField('fridge') + results(FRIDGE.map(resultRow).join(''), true) + keyboard()]
S['search-03-chinese'] = ['Search: Chinese characters, keyboard down', searchField('牛奶', { focused: false }) + results([
  { zh: '牛奶', py: 'niúnǎi', meaning: 'milk', meta: 'Heard from Speaker 2, today', state: 'practising' },
  { zh: '奶', py: 'nǎi', meaning: 'milk; breast', state: 'known' },
  { zh: '奶茶', py: 'nǎichá', meaning: 'milk tea', meta: 'Heard from Lin, Sunday', state: 'heard' },
  { zh: '酸奶', py: 'suānnǎi', meaning: 'yogurt', state: 'new' },
  { zh: '豆奶', py: 'dòunǎi', meaning: 'soy milk', state: 'new' },
  { zh: '牛奶糖', py: 'niúnǎitáng', meaning: 'milk toffee', state: 'new' },
].map(resultRow).join(''), false)]
S['search-04-sound'] = ['Search: typing how it sounds', searchField(respellText('xie')) + results([
  { zh: '谢谢', py: 'xièxie', meaning: 'thank you', meta: 'Heard from Lin, Monday', state: 'known' },
  { zh: '鞋', py: 'xié', meaning: 'shoe', state: 'new' },
  { zh: '写', py: 'xiě', meaning: 'to write', state: 'new' },
  { zh: '谢', py: 'xiè', meaning: 'to thank', state: 'known' },
].map(resultRow).join(''), true) + keyboard()]
S['search-05-sentence'] = ['Search: a sentence, translated', searchField('where is the charger', { focused: false }) + results([CHARGER, ...CHARGER_WORDS].map(resultRow).join(''), false)]
S['search-06-no-result'] = ['Search: no match', searchField('qwzx') + mid(`<div class="en-title">No match for “qwzx”</div>`, FREE_TOP.header, KB.height) + keyboard()]
S['search-07-offline'] = ['Search: offline, sentence needs a connection', searchField('where is the charger', { focused: false }) + results(`<div class="en-sec" style="display:flex;align-items:flex-start;gap:8px;color:var(--inkSecondary);margin-bottom:${space.s24}px"><span style="color:var(--inkTertiary);margin-top:1px">${icon('wifi.slash', 18)}</span>Translating a sentence needs a connection.</div>` + CHARGER_WORDS.map(resultRow).join(''), false)]
S['search-08-word-sheet'] = ['Search: a result opened in the word sheet', searchField('fridge', { focused: false }) + results(FRIDGE.map(resultRow).join(''), false) +
  sheet({ zh: '冰箱', py: 'bīngxiāng', meaning: 'fridge', literal: 'ice box', source: { who: 'Speaker 2, 9:40 PM', segs: [['冰箱', 'match'], ['里的牛奶是谁的？', 'dim']], en: 'Whose milk is in the fridge?' } })]
S['search-09-phrase-saved'] = ['Search: a translated sentence, saved', searchField('where is the charger', { focused: false }) + results([CHARGER, ...CHARGER_WORDS].map(resultRow).join(''), false) +
  sheet({ ...CHARGER, phrase: true, saved: true, markKnown: false })]

// ---------- rejected directions ----------
const R = {}
R['live-B-floating-dock'] = ['Rejected Live B: speaker gutter + tonal floating toolbar', ear(true, false) +
  `<div class="feed" style="top:${SAFE_TOP + 40}px;bottom:${CONTENT_BOTTOM}px">${[['Lin', T.dinner + T.pork], ['You', T.you], ['Speaker 2', T.milk]].map(([n, h]) => `<div style="display:flex;gap:10px"><div class="en-meta" style="width:58px;color:var(--inkTertiary);padding-top:22px;flex:none">${n}</div><div style="flex:1;min-width:0">${h.replace(/<div class="speaker en-meta">[^<]*<\/div>/g, '')}</div></div>`).join('')}</div>` +
  `<div class="bar" style="left:${(390 - 300) / 2}px;right:auto;width:300px;background:var(--raised);border-radius:32px;padding:0 8px;gap:4px"><div class="ib">${icon('book')}</div><div class="listen" style="height:48px">${meter([10, 22, 28, 16, 8])}</div><div class="ib">${icon('clock')}</div><div class="ib">${icon('ellipsis')}</div></div>`]
R['live-C-focus-line'] = ['Rejected Live C: one focused line, history faded above', `<div class="ib" style="position:absolute;top:${SAFE_TOP}px;left:${M - 16}px">${icon('ellipsis')}</div>` +
  `<div class="feed" style="top:${SAFE_TOP + 56}px;bottom:${CONTENT_BOTTOM}px"><div style="opacity:.35">${T.dinner + T.pork}</div><div style="transform-origin:left bottom">${T.milk.replace(/zh-live/g, 'zh-live" style="font-size:40px;line-height:50px')}</div></div>` + `<div class="bar" style="justify-content:center"><div class="listen" style="flex:none;width:220px">${meter([10, 22, 28, 16, 8])}</div></div>`]
R['sheet-B-full-page'] = ['Rejected sheet B: word opens as a full page', header('红烧肉') + `<div class="body" style="padding-top:${space.s24}px"><div class="zh-card">红烧肉</div><div class="py-inline" style="color:var(--inkSecondary)">${aidHtml('hóngshāoròu', PITCH.large)}</div><div class="en-meaning" style="margin-top:20px">braised pork</div><div class="en-sec" style="color:var(--inkTertiary)">literally “red-cooked meat”</div><div class="en-meta" style="color:var(--inkTertiary);margin-top:32px">Lin, 9:40 PM</div><div class="zh-row">我做了红烧肉，做多了。</div></div>` + bottomPill('Save', `<div class="ib">${icon('speaker.wave.2')}</div>`)]
R['sheet-C-popover'] = ['Rejected sheet C: popover anchored to the word', ear(false, false) + feed(T.dinner + T.pork + T.you) + liveBar('idle') +
  `<div class="menu" style="left:${M}px;top:330px;width:300px;padding:16px;z-index:11"><div style="display:flex;align-items:center;gap:10px"><span class="zh-row">红烧肉</span><span class="en-sec" style="color:var(--inkSecondary);flex:1">${aidHtml('hóngshāoròu')}</span>${icon('speaker.wave.2', 20)}</div><div class="en-body" style="margin-top:4px">braised pork</div><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><span class="tbtn en-button" style="color:var(--inkSecondary)">Known</span><span class="pill en-button" style="height:40px">Save</span></div></div>`]
R['card-B-flashcard'] = ['Rejected card B: flashcard surface', sessionTop(4, 18) + `<div style="position:absolute;left:${M}px;right:${M}px;top:140px;bottom:180px;background:var(--raised);border-radius:${radius.extraLarge}px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px"><div class="ib" style="width:96px;height:96px;border:2px solid var(--outline);border-radius:50%">${icon('speaker.wave.2', 32)}</div><div class="en-meta" style="color:var(--inkTertiary)">Tap to show</div></div>` + grades()]
R['card-C-swipe-stack'] = ['Rejected card C: swipe stack with peeking cards', sessionTop(4, 18) + `<div style="position:absolute;left:${M + 16}px;right:${M + 16}px;top:132px;bottom:196px;background:var(--raisedHigh);border-radius:${radius.extraLarge}px"></div><div style="position:absolute;left:${M}px;right:${M}px;top:148px;bottom:180px;background:var(--raised);border-radius:${radius.extraLarge}px;padding:28px;transform:rotate(-3deg)"><div class="speaker en-meta">Lin, Tuesday</div><div class="zh-live">我做了红烧肉，做多了。</div><div class="trans en-tr">I made braised pork, and made too much.</div></div>` + `<div class="bar" style="justify-content:space-between"><span class="tbtn en-button">← Again</span><span class="tbtn en-button">Good →</span></div>`]

// Calm transcript: the design the owner rejected, and the directions that lost (docs/design/calm-transcript.md).
// Every one shows the same moment: Lin's paragraph has just ended. "beg" is a beginner (almost every word new), "mid" a mix.
const oldTurn = (t) => turn({ speaker: t.who === 'owner' ? 'You' : t.name ?? '', ownerFirst: t.who === 'owner', enText: t.en, zhWords: t.words.map((x) => w(x.h, x.p, x.beg ?? 'known', x.punct)) })
R['calm-0-before'] = ['Before: every New word marigold with its reading aid (the screen the owner rejected)', ear(false, false) + feed(oldTurn(CONVO.pork) + oldTurn(CONVO.you) + oldTurn({ ...CONVO.milk, name: 'Lin' })) + liveBar('idle')]
const CALM_DIRECTIONS = { A: ['touch-to-read', { mode: 'plain' }, 'nothing marked; every aid waits for a touch'], C: ['sound-line', { mode: 'sound' }, 'every state coloured, a respelled line under each Chinese line'], D: ['pause-opens', { mode: 'marks', ruby: 'all' }, 'every state coloured, aids open over New words at each pause'] }
for (const [k, [slug, o, what]] of Object.entries(CALM_DIRECTIONS)) for (const level of ['beg', 'mid'])
  R[`calm-${k}-${slug}-${level === 'beg' ? 'beginner' : 'intermediate'}`] = [`Rejected calm ${k}, ${level === 'beg' ? 'beginner' : 'intermediate'}: ${what}`,
    feed(calmFeed([[CONVO.pork], [CONVO.you], [CONVO.milk]], { ...o, level, layout: 'para' })) + liveBar('idle', { badge: '' })]
// Three sizes for the chosen direction on a longer exchange, so how much fits shows. 24 is chosen; 28 and 21 lost.
const SCALE_TURNS = [[CONVO.dinner, { gloss: true }], [CONVO.yes], [CONVO.pork, { gloss: true }], [CONVO.you], [CONVO.milk, { gloss: true }]]
S['calm-scale-24'] = ['Calm transcript at Chinese 24 / English 19 (chosen, in the hand), in chunks', soft(calmFeed(SCALE_TURNS, { ...LIVE, focus: 'turn', scale: 'hand' })) + liveBar('idle', { badge: '' })]
R['calm-scale-28'] = ['Calm transcript at Chinese 28 / English 20', feed(calmFeed(SCALE_TURNS, { mode: 'spot', scale: 'large', layout: 'para' })) + liveBar('idle', { badge: '' })]
R['calm-scale-32'] = ['Calm transcript at the old size, Chinese 32 / English 20', feed(calmFeed(SCALE_TURNS, { mode: 'spot', scale: 'old', layout: 'para' })) + liveBar('idle', { badge: '' })]
R['calm-scale-21'] = ['Calm transcript at Chinese 21 / English 17', feed(calmFeed(SCALE_TURNS, { mode: 'spot', scale: 'small', layout: 'para' })) + liveBar('idle', { badge: '' })]

// Chunks (owner, 2026-12-07): the screen they commented on, the two structures that lost, and the plain chunked list
// that the focus transcript was judged against, in the same four moments.
R['chunks-0-before'] = ['Before: each turn one paragraph of Chinese, then one paragraph of English (the screen the owner commented on)', feed(calmFeed([[CONVO.pork, { gloss: true }], [CONVO.you], [CONVO.milk, { gloss: true }]], { mode: 'spot', layout: 'para' })) + liveBar('idle', { badge: '' })]
R['chunks-A-spacing-only'] = ['Rejected chunks A: paragraphs kept, only the spacing and the owner inset changed', feed(calmFeed([[CONVO.pork, { gloss: true }], [CONVO.you], [CONVO.milk, { gloss: true }]], { mode: 'spot', layout: 'para', turnGap: CHUNK.hand.turn, inset: OWNER_INSET })) + liveBar('idle', { badge: '' })]
R['chunks-B-chat-sides'] = ['Rejected chunks B: chunks, the owner on the right like a chat', soft(calmFeed(BACK.map((t) => [t]), { mode: 'spot', side: 'end' })) + liveBar('idle', { badge: '' })]
R['chunks-plain-1-speaking'] = ['Plain chunked list (lost to the focus transcript): speaking', soft(CALM_SPEAKING({ recede: false })) + liveBar('speaking', { badge: '' })]
R['chunks-plain-2-pause'] = ['Plain chunked list: a pause', soft(CALM_PAUSE({ recede: false })) + liveBar('idle', { badge: '' })]
R['chunks-plain-3-scrolling'] = ['Plain chunked list: scrolling back (identical to the focus transcript while scrolling)', soft(SCROLLED({ recede: false }), { mode: 'anchor', y: 150, bottom: CONTENT_BOTTOM + 40 }) + LATEST + liveBar('speaking', { badge: '' })]
R['chunks-plain-4-returned'] = ['Plain chunked list: just after returning to live', soft(RETURNED({ recede: false })) + liveBar('speaking', { badge: '' })]
// Measured only (checks/): how much of the same five-turn exchange fits, before and after; and the weight study.
const STUDY = (o) => soft(CALM_PAUSE(o)) + liveBar('idle', { badge: '' })
const FIT = {
  'weight-1-regular-19': STUDY({ zhWeight: 400, enSize: [19, 26], gaps: { inner: 4, chunk: 16 } }),
  'weight-2-medium-19': STUDY({ zhWeight: 500, enSize: [19, 26], gaps: { inner: 4, chunk: 16 } }),
  'weight-3-medium-17': STUDY({ zhWeight: 500, enSize: [17, 23], gaps: { inner: 4, chunk: 16 } }),
  'weight-4-semibold-17': STUDY({ zhWeight: 600, enSize: [17, 23], gaps: { inner: 4, chunk: 16 } }),
  'weight-5-semibold-17-pairs': STUDY({}),
  'fit-hand-before': feed(calmFeed(SCALE_TURNS, { mode: 'spot', layout: 'para' })) + liveBar('idle', { badge: '' }),
  'fit-hand-chunks-bottom': feed(calmFeed(SCALE_TURNS, { mode: 'spot' })) + liveBar('idle', { badge: '' }),
  'fit-hand-chunks-focus': soft(calmFeed(SCALE_TURNS, { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' }),
  'fit-table-before': feed(calmFeed(SCALE_TURNS, { mode: 'spot', layout: 'para', scale: 'table' })) + liveBar('idle', { badge: '' }),
  'fit-table-chunks-focus': soft(calmFeed(SCALE_TURNS, { ...LIVE, focus: 'turn', scale: 'table' }), { scale: 'table' }) + liveBar('idle', { badge: '' }),
}

AID = 'both'
S['live-13-reading-aid-both'] = ['Live: reading aid set to Both, holding 过期', soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, held: '过期', aid: 'both' }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
AID = 'soundItOut'

S['live-01-listening-empty'] = ['Live: listening, nothing said yet', mid(`<div class="en-tr" style="color:var(--inkQuiet)">Listening</div>`, FREE_TOP.ear, FREE_BOTTOM.bar) + liveBar('idle')]

// ---------- write + render ----------
const out = (dir, set) => {
  mkdirSync(dir, { recursive: true })
  return Object.entries(set).sort(([a], [b]) => a.localeCompare(b)).map(([name, [title, body]]) => {
    const file = join(dir, `${name}.html`)
    writeFileSync(file, screen(body, title))
    return { name, title, file, png: join(dir, `${name}.png`) }
  })
}
const pages = [...out(here, S), ...out(join(here, 'rejected'), R)]
const fitPages = out(join(here, 'checks'), Object.fromEntries(Object.entries(FIT).map(([k, v]) => [k, [k, v]])))
writeFileSync(join(here, 'index.json'), JSON.stringify(pages.map(({ name, title, png }) => ({ name, title, png: png.replace(here + '/', '') })), null, 2))

const pwDir = process.argv[2]
if (pwDir) {
  const require = createRequire(pathToFileURL(join(pwDir, 'x.js')))
  const { webkit } = require('playwright')
  mkdirSync(join(here, 'checks'), { recursive: true })
  const browser = await webkit.launch()
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  // Counts what is readable in the transcript: whole turns and chunks inside the area, and chunks clear of a soft edge.
  const measure = () => page.evaluate(() => {
    const f = document.querySelector('[data-soft]') ?? document.querySelector('.feed')
    if (!f) return null
    const fr = f.getBoundingClientRect()
    const strength = (side) => parseFloat(f.querySelector(`.edge.${side}`)?.style.opacity || 0)
    const crispTop = fr.top + (f.dataset.et ? +f.dataset.et * strength('top') : 0)
    const crispBottom = fr.bottom - (f.dataset.eb ? +f.dataset.eb * strength('bottom') : 0)
    const inside = (sel, a, b) => [...f.querySelectorAll(sel)].filter((el) => { const r = el.getBoundingClientRect(); return r.top >= a - 0.5 && r.bottom <= b + 0.5 }).length
    const turns = [...f.querySelectorAll('[data-turn]')].map((el) => el.getBoundingClientRect())
    return { feed: Math.round(fr.height), turnsWhole: inside('[data-turn]', fr.top, fr.bottom), chunksWhole: inside('[data-chunk]', fr.top, fr.bottom), chunksCrisp: inside('[data-chunk]', crispTop, crispBottom), turnsCrisp: inside('[data-turn]', crispTop, crispBottom), exchange: turns.length ? Math.round(turns.at(-1).bottom - turns[0].top) : 0, edges: [strength('top'), strength('bottom')].map((v) => +v.toFixed(2)) }
  })
  // Rows of ink in the transcript column (x 20 to 370), for the measured gaps between lines, chunks and turns.
  const inkRows = async (png) => {
    const scan = await browser.newPage()
    const rows = await scan.evaluate(async (src) => {
      const img = new Image(); img.src = src; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height
      const x = c.getContext('2d'); x.drawImage(img, 0, 0)
      const d = x.getImageData(0, 0, c.width, c.height).data, out = []
      for (let y = 0; y < c.height; y++) { let ink = false; for (let px = 40; px < 740 && !ink; px++) { const k = (y * c.width + px) * 4; if (d[k] + d[k + 1] + d[k + 2] > 150) ink = true } out.push(ink) }
      const runs = []; let start = -1
      out.forEach((v, y) => { if (v && start < 0) start = y; if (!v && start >= 0) { runs.push([start / 2, y / 2]); start = -1 } })
      return runs
    }, 'data:image/png;base64,' + png.toString('base64'))
    await scan.close()
    return rows
  }
  const report = {}
  for (const p of [...pages, ...fitPages]) {
    await page.goto(pathToFileURL(p.file).href)
    const shot = await page.screenshot({ path: p.png, clip: { x: 0, y: 0, width: 390, height: 844 } })
    if (/^(live-|calm-scale|chunks-|fit-|history-02|phrases-01)/.test(p.name)) report[p.name] = await measure()
    if (['live-14-pause', 'live-18-back-and-forth', 'chunks-0-before'].includes(p.name)) report[p.name].inkRows = await inkRows(shot)
    if (['live-14-pause', 'live-18-back-and-forth', 'live-03-speaking', 'live-16-table'].includes(p.name)) {
      await page.addStyleTag({ content: '.screen{filter:grayscale(1)}' })
      await page.screenshot({ path: join(here, 'checks', `${p.name}-greyscale.png`), clip: { x: 0, y: 0, width: 390, height: 844 } })
      await page.addStyleTag({ content: '.screen{filter:grayscale(1) blur(4px)}' })
      await page.screenshot({ path: join(here, 'checks', `${p.name}-squint.png`), clip: { x: 0, y: 0, width: 390, height: 844 } })
    }
    if (p.name === 'live-04-both-ears') {
      await page.addStyleTag({ content: '.screen{filter:grayscale(1)}' })
      await page.screenshot({ path: join(here, 'checks', 'live-04-both-ears-greyscale.png'), clip: { x: 0, y: 0, width: 390, height: 844 } })
    }
  }
  await browser.close()
  writeFileSync(join(here, 'checks', 'chunks-measure.json'), JSON.stringify(report, null, 1))
}
console.log(`${pages.length} mockups${pwDir ? ' rendered' : ' written'}`)
