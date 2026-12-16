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

const { zh, readingAid: aid, en, space, radius, size } = theme
const here = dirname(fileURLToPath(import.meta.url))
// The appearance (docs/design/light-appearance.md). Ting follows the phone: dark is the black scheme in tokens.ts; light
// is a white page with every role re-derived for it. `--scheme=light` renders every chosen mockup into light/ and writes
// nothing else, so the dark files are never touched. tokens.ts does not carry the light values yet (another worker owns
// it); they are pinned here, in tokens.ts's packed 0xRRGGBBAA form, until it does.
const SCHEME = process.argv.find((a) => a.startsWith('--scheme='))?.slice('--scheme='.length) ?? 'dark'
if (!['dark', 'light'].includes(SCHEME)) throw new Error(`unknown scheme: ${SCHEME}`)
const LIGHT = SCHEME === 'light'
const LIGHT_COLOR = {
  page: 0xffffffff,
  raised: 0xefefefff, // = the light surface and sheet material's tint, so the solid fallback is the tint
  raisedHigh: 0xe9e9e9ff, // = the light control material's tint
  scrim: 0xffffff99, // the page's own colour at 60%: content recedes toward the page, no grey fog
  ink: 0x000000ff,
  inkSecondary: 0x474747ff,
  inkTranslation: 0x5a5a5aff,
  inkTertiary: 0x666666ff,
  inkQuiet: 0x737373ff,
  inkDisabled: 0x8b8b8bff,
  outline: 0x737373ff,
  track: 0xd6d6d6ff,
  onPrimary: 0xffffffff,
  primary: 0x000000ff,
  accent: 0x9d5d03ff,
  error: 0xc5372fff,
  pressedOnPage: 0x0000001a,
  pressedOnPrimary: 0xffffff1a,
}
// Option pages (light/options/) override single roles with CSS variables to compare candidates side by side.
const color = LIGHT ? { ...theme.color, ...LIGHT_COLOR } : theme.color
// Ting's material (owner, 2026-12-07: "give buttons and menus like a transparent + blur effect but not too strong, very
// subtle"; docs/design/light-appearance.md section 6). Surfaces (sheet, menu, snackbar) and floating controls (the bar's
// and header's icon buttons, "Latest") are a tint over a blur of what is behind them; the primary pill stays solid.
// Light renders always use it; `--material` renders a few dark screens with it into light/material-dark/ (the dark
// mockups themselves stay byte-for-byte as they are). No saturation boost: the app is neutral, and a boosted spotlight
// passing under a menu would be the loudest thing on screen.
const MATERIAL = LIGHT || process.argv.includes('--material')
// Dark comes from tokens.ts (`material.dark`, the kit's values); light is pinned here until tokens.ts carries it. The light
// tints are the light `raised` and `raisedHigh`, as the dark tints are the dark ones, so the solid fallback is the tint.
// Light draws the edge on every material shape (on white, a pale panel over blank page has no other edge); dark on
// controls only, as the kit has it.
const LIGHT_MATERIAL = {
  surface: { tint: 0xefefefff, alpha: 0.86, blur: 6 },
  sheet: { tint: 0xefefefff, alpha: 0.9, blur: 6 },
  control: { tint: 0xe9e9e9ff, alpha: 0.78, blur: 6 },
  primary: { tint: 0x000000ff, alpha: 1, blur: 0 },
  edge: { color: 0x00000014, width: 0.5 },
}
const DARK_MATERIAL = theme.material?.dark ?? {
  surface: { tint: 0x1b1b1bff, alpha: 0.86, blur: 6 },
  sheet: { tint: 0x1b1b1bff, alpha: 0.9, blur: 6 },
  control: { tint: 0x2a2a2aff, alpha: 0.78, blur: 6 },
  primary: { tint: 0xffffffff, alpha: 1, blur: 0 },
  edge: { color: 0xffffff14, width: 0.5 },
}
const tintCss = (m) => { const h = m.tint.toString(16).padStart(8, '0'); return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${m.alpha})` }
const edgeCss = (n) => tintCss({ tint: n, alpha: +((n & 0xff) / 255).toFixed(3) })
const MAT_BY = Object.fromEntries(Object.entries({ dark: DARK_MATERIAL, light: LIGHT_MATERIAL }).map(([k, m]) => [k, {
  tokens: m, surface: tintCss(m.surface), sheet: tintCss(m.sheet), control: tintCss(m.control),
  edgeSurfaces: k === 'light' ? edgeCss(m.edge.color) : 'rgba(0,0,0,0)', edgeControls: edgeCss(m.edge.color), edgeWidth: m.edge.width,
}]))
const MAT = MAT_BY[SCHEME]
const MATERIAL_CSS = !MATERIAL ? '' : `
.screen{--matSurface:${MAT.surface};--matSheet:${MAT.sheet};--matControl:${MAT.control};--matEdgeS:${MAT.edgeSurfaces};--matEdgeC:${MAT.edgeControls}}
.menu,.snack{background:var(--matSurface)} .sheet{background:var(--matSheet)}
.mat::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;box-shadow:inset 0 0 0 ${MAT.edgeWidth}px var(--matEdgeS)} .sheet.mat::after{box-shadow:inset 0 ${MAT.edgeWidth}px 0 var(--matEdgeS)}
.bar .ib.mat::after,.header .ib.mat::after,.mat-ctl.mat::after{box-shadow:inset 0 0 0 ${MAT.edgeWidth}px var(--matEdgeC)}
.bar .ib,.header .ib,.mat-ctl{background:var(--matControl);border-radius:999px}
.bar .ib.pressed,.header .ib.pressed{background:linear-gradient(var(--pressedOnPage),var(--pressedOnPage)),var(--matControl)}
.mat-ctl{padding:0 18px 0 14px}`
const LATEST_CLASS = MATERIAL ? ' mat-ctl' : ''
// Headless WebKit does not paint backdrop-filter, so the render draws the material the way the GPU composes it: for each
// surface, a copy of everything beneath it (the page and the layers under its own), blurred, clipped to its shape, under
// the tint. The blur is a Gaussian with the given standard deviation in pt, as CSS filter:blur defines it.
const MATERIAL_SCRIPT = !MATERIAL ? '' : `<script>addEventListener('load',()=>{const sc=document.querySelector('.screen'),kids=[...sc.children],z=(e)=>{const v=parseInt(getComputedStyle(e).zIndex);return isNaN(v)?0:v};
const mats=[...sc.querySelectorAll('.sheet,.menu,.snack,.bar .ib,.header .ib,.mat-ctl')];const sr=sc.getBoundingClientRect();
const jobs=mats.map((m)=>{let top=m;while(top.parentElement!==sc)top=top.parentElement;const zt=z(top),r=m.getBoundingClientRect(),cs=getComputedStyle(m);
const clone=sc.cloneNode(true);[...clone.children].forEach((c,i)=>{const o=kids[i];if(!o||z(o)>=zt||o.matches('.status,.home,script'))c.remove()});
return {m,r,clone,tint:cs.backgroundImage!=='none'?cs.backgroundImage+','+cs.backgroundColor:cs.backgroundColor,blur:m.matches('.sheet')?${MAT.tokens.sheet.blur}:m.matches('.menu,.snack')?${MAT.tokens.surface.blur}:${MAT.tokens.control.blur}}});
for(const {m,r,clone,tint,blur} of jobs){if(getComputedStyle(m).position==='static')m.style.position='relative';m.style.background='none';m.style.isolation='isolate';m.classList.add('mat');
const bg=document.createElement('div');bg.style.cssText='position:absolute;inset:0;z-index:-1;overflow:hidden;border-radius:inherit;pointer-events:none';
clone.style.cssText='position:absolute;margin:0;left:'+(sr.left-r.left)+'px;top:'+(sr.top-r.top)+'px;filter:blur('+blur+'px)';
const t=document.createElement('div');t.style.cssText='position:absolute;inset:0;background:'+tint;bg.append(clone,t);m.prepend(bg)}})</script>`
const dottedUnderline = LIGHT ? { ...theme.dottedUnderline, color: color.ink } : theme.dottedUnderline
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
// The per-line transcript bands were removed from tokens.ts (no aid is reserved over running text any more). Only the
// rejected "before" screens still draw an aid over every New word. They keep the bands they were rendered with: the aid
// line alone (18), and the aid line plus its pitch line (25), both derived from the current tokens.
const BAND = { soundItOut: aid.ruby.lineHeight, both: aid.ruby.lineHeight + PITCH.small.h + PITCH.small.gap }
// `.turn` and `.trans` draw only the records of rejected designs (the old paragraph turns). tokens.ts has moved on (the
// turn gap is now the chunk design's 56, and the translation gap is gone), so the records keep the values they were
// rendered with, written here once.
const RECORD = { turnGap: 24, translationGap: 4 }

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
.turn{margin-bottom:${RECORD.turnGap}px}
.speaker{color:var(--inkTertiary);margin-bottom:4px;display:flex;align-items:center;gap:6px}
.trans{color:var(--inkTranslation);margin-top:${RECORD.translationGap}px}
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
.caret{display:inline-block;width:2px;height:22px;background:var(--ink);vertical-align:-5px;margin-left:1px}${MATERIAL_CSS}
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
  // Light: the hierarchical symbol tinted with black ink (black body, grey detail), as UIKit draws it on a white page.
  if (EARBUDS[name]) return `<img class="i sf" alt="" src="${sfData(EARBUDS[name])}" style="height:${px}px;width:auto${LIGHT ? ';filter:invert(1)' : ''}">`
  const [w, h] = pngSize(sfFile(name)).map((v) => (v * px) / SF_POINT)
  return `<span class="i sym" style="width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;-webkit-mask:url(${sfData(name)}) center/contain no-repeat"></span>`
}

// The status bar's content follows the appearance: white glyphs on black, black glyphs on white.
const statusBar = () => LIGHT ? statusBarDark().replaceAll('#fff', '#000') : statusBarDark()
const statusBarDark = () =>
  `<div class="status"><span>9:41</span><span class="r"><svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#fff"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="#fff"/><rect x="10" y="3" width="3" height="9" rx="1" fill="#fff"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#fff"/></svg><svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 11.5 5.6 9a3.4 3.4 0 0 1 4.8 0zM3.4 6.8a6.5 6.5 0 0 1 9.2 0L11.2 8.2a4.5 4.5 0 0 0-6.4 0zM1 4.4a9.9 9.9 0 0 1 14 0l-1.4 1.4a7.9 7.9 0 0 0-11.2 0z" fill="#fff"/></svg><svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" stroke="#fff" stroke-opacity=".4" fill="none"/><rect x="2" y="2" width="17" height="9" rx="2" fill="#fff"/><rect x="24.5" y="4.5" width="1.6" height="4" rx=".8" fill="#fff" fill-opacity=".4"/></svg></span></div>`
const screen = (inner, title) =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=390"><title>${title}</title><style>${styles}</style></head><body><div class="screen">${statusBar()}${inner}<div class="home"></div></div>${MATERIAL_SCRIPT}</body></html>`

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
  // The one transcript size (owner, 2026-12-07, on the table mockup: "this larger version looked nicer than the smaller
  // ones, cause now there less things on the screen"). In the hand and on the table alike.
  'one-zh': { zh: [34, 46], en: [24, 31], enStep: [24, 31], turn: 56, gloss: [24, 20], peekBand: 60 },
  // Translation first (owner, 2026-12-07): "their phrases should turn out english for me and then chinese as secondary, my
  // phrases should turn out chinese for them and english as secondary". A roommate's chunk leads with English (28 semibold)
  // over the Chinese they said (24 regular); the owner's leads with Chinese (34 semibold) over their English (20 regular).
  one: { zh: [24, 34], zhLead: [34, 46], en: [28, 35], enSec: [20, 26], turn: 56, gloss: [20, 20], peekBand: 64 },
}
// Which size a mockup uses when it names none. 'one' for every chosen screen; the records of rejected and superseded
// designs (R, FIT) are drawn at the size they were judged at, 'hand'.
let SCALE = 'one'
const LATIN = /[A-Za-z0-9]/
// Width of a word in ems of the Chinese size: a Han character is 1; a Latin word is about 0.55 em a letter plus its two
// thin spaces (the app measures the real advance width instead).
const em = (h) => (LATIN.test(h) ? Math.ceil(h.length * 0.55 + 0.5) : [...h].length)
// The held word's peek at the one size (calm-transcript.md section 13). The held line opens a band above itself
// (`peekBand` in CALM: 64 = 8 clear of the line above, the peek row of 32 (pitch line 5, gap 2, text 25), 24 clear of the
// held line's box), so the peek sits about 41 pt above the point where the finger touches a 24 pt glyph.
const PEEK = { top: 8, text: [20, 25] }
const PEEK_BAND = aid.peekBand // one row in every mode: respelling (with pitch lines), pinyin in Both, meaning
const dots = `background-image:radial-gradient(circle at ${dottedUnderline.dot / 2}px ${dottedUnderline.dot / 2}px,${css(dottedUnderline.color)} ${dottedUnderline.dot / 2}px,transparent ${dottedUnderline.dot / 2 + 0.2}px);background-size:${dottedUnderline.pitch}px ${dottedUnderline.dot}px;background-repeat:repeat-x`
const calmStyle = `<style>
.cz{display:flex;flex-wrap:wrap;align-items:flex-end}
.cw{position:relative;white-space:nowrap;display:inline-flex;flex-direction:column;align-items:flex-start}
.cw .hg{position:relative}
.cw.spot .hg,.cw.c-new .hg,.cw.c-heard .hg{color:var(--accent)} .cz.said .cw.spot .hg{font-weight:600}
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
  const s = CALM[o.scale ?? SCALE]
  const zsz = o.zhSize ?? s.zh
  const spots = o.mode === 'spot' ? spotsOf(t, o) : []
  const ruby = o.ruby && t.who === 'roommate' || o.ruby === 'all'
  return `<div class="cz${o.zhSize ? ' said' : ''}" style="font-size:${zsz[0]}px;line-height:${zsz[1]}px;${ruby ? `column-gap:${size.wordGap}px;` : ''}${o.zhInk ? `color:var(--${o.zhInk});` : ''}${o.zhWeight ? `font-weight:${o.zhWeight};` : ''}${o.side === 'end' && t.who === 'owner' ? 'justify-content:flex-end;' : ''}">${t.words.slice(from, to).map((x, j) => {
    const i = from + j
    const partial = o.partialFrom !== undefined && i >= o.partialFrom
    const st = x[o.level ?? 'beg']
    const held = o.held === x.h
    // Pressed (a tap on its way to the sheet) shows the held word's 2 pt underline under exactly its characters: a state
    // layer behind white glyphs on black is invisible, and a padded one would cover the neighbouring characters.
    const pressedW = o.pressed === x.h
    const cls = partial ? 'partial' : `${wordClass(x, st, o, spots.includes(x))}${held || pressedW ? ' held' : ''}`
    const band = held ? s.peekBand ?? PEEK_BAND : 0
    // The peek: how the word sounds (pitch lines over the respelling; pinyin beside it in Both mode) and what it means here.
    // It starts at the word's first character; a script keeps it inside the column (13.7).
    const [ps, pl] = s.peekBand ? PEEK.text : [aid.ruby.size, aid.ruby.lineHeight]
    const peek = held ? `<span class="peek" style="top:${s.peekBand ? PEEK.top : 0}px;${s.peekBand ? 'gap:12px' : ''}"><span style="font-size:${ps}px;line-height:${pl}px;color:var(--accent)">${aidHtml(x.p)}</span>${o.aid === 'both' ? `<span style="font-size:${ps - 3}px;line-height:${pl}px;color:var(--inkTertiary)">${x.p}</span>` : ''}<span style="font-size:${ps}px;line-height:${pl}px;color:var(--inkSecondary)">${x.mean}</span></span>` : ''
    const press = pressedW ? ' data-touch' : ''
    if (ruby) {
      const rb = `<span class="rb">${!partial && st === 'new' ? aidHtml(x.p) : ''}</span>`
      return `<span class="cw ${cls}">${rb}<span><span class="hg">${x.h}</span>${x.punct}</span></span>`
    }
    const hang = (lastC) => lastC && i === to - 1 && o.layout !== 'para' && o.side !== 'end' && x.punct
    // A Latin word inside Chinese (a name, a brand, an English word) is one unbreakable box in the system Latin face at the
    // same size and weight, with a thin space (a quarter em) between it and the Han characters on either side.
    if (LATIN.test(x.h)) {
      const prev = t.words[i - 1], next = t.words[i + 1]
      const ml = j > 0 && prev && !LATIN.test(prev.h) && !prev.punct ? '.25em' : '0'
      const mr = i < to - 1 && next && !x.punct && !LATIN.test(next.h) ? '.25em' : '0'
      const punct = hang(true) ? `<span style="position:absolute;left:100%;bottom:0">${x.punct}</span>` : x.punct
      return `<span class="cw ${cls}" style="margin:0 ${mr} 0 ${ml};${band ? `padding-top:${band}px` : ''}"${press}>${peek}<span style="position:relative"><span class="hg">${x.h}</span>${punct}</span></span>`
    }
    // Running text: one box per character, so a line breaks between any two characters as Chinese does (never before
    // punctuation, which rides on the character before it). Marks span the word's characters.
    const chars = [...x.h]
    return chars.map((ch, j2) => {
      const first = j2 === 0, lastC = j2 === chars.length - 1
      // A chunk's closing punctuation hangs into the right margin, so it never wraps alone or pulls its character down.
      const punct = !lastC ? '' : hang(true) ? `<span style="position:absolute;left:100%;bottom:0">${x.punct}</span>` : x.punct
      // Only the character that carries the peek opens the band, so a word broken across two lines opens one band.
      return `<span class="cw ${cls} ${first ? 's' : ''} ${lastC ? 'e' : ''}" style="${band && (o.peekEnd ? lastC : first) ? `padding-top:${band}px` : ''}"${press}>${(o.peekEnd ? lastC : first) ? peek : ''}<span><span class="hg">${ch}</span>${punct}</span></span>`
    }).join('')
  }).join('')}</div>`
}
// The spotlight: at most one word per roommate turn, decided when its first sentence ends (the learning core picks it).
// In a long turn a new spotlight may be chosen once the previous one has left the clear area (`spots`, the words in order).
const spotsOf = (t, o) => (t.who !== 'roommate' ? [] : (o.spots ?? [o.spotOverride ?? t.spot?.[o.level ?? 'beg']]).map((h) => t.words.find((x) => x.h === h)).filter(Boolean))
const spotOf = (t, o) => spotsOf(t, o).at(-1) ?? null
const gloss = (x, [zs, as] = CALM.hand.gloss) => `<div class="gl"><span style="font-size:${zs}px;line-height:${zs + 5}px;color:var(--ink)">${x.h}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--inkSecondary)">${aidHtml(x.p)}</span><span style="font-size:${as}px;line-height:${as + 5}px;color:var(--inkTertiary)">${x.mean}</span></div>`
const soundLine = (t) => `<div class="sline py-row">${t.words.map((x) => `<span>${aidHtml(x.p)}</span>`).join('')}</div>`
const calmTurn = (t, o = {}) => {
  if (o.layout !== 'para') return (o.scale ?? SCALE) === 'one' ? pairTurn(t, o) : chunkTurn(t, o)
  const s = CALM[o.scale ?? SCALE]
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
  const focusFrom = !o.recede || o.focus === 'all' ? 0 : o.focus === 'turn' ? turnStart : o.focus === 'last2' ? n - 2 : n - 1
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
  hand: { cpl: 14, inner: 2, chunk: 20, turn: 40, rest: 232, floor: 232, edgeTop: 56, edgeBottom: 40, said: 1, zhWeight: 600, en: [17, 23] },
  table: { cpl: 10, inner: 2, chunk: 28, turn: 56, rest: 272, floor: 272, edgeTop: 72, edgeBottom: 48, said: 1, zhWeight: 600, en: [24, 31] },
  // The one size. `rest` is where the newest chunk's top rests (from the area's bottom); `floor` is the lowest it may
  // start when earlier English is still being read (calm-transcript.md section 12): two Chinese lines, two English, 8.
  'one-zh': { cpl: 10, inner: 2, chunk: 28, turn: 56, rest: 272, floor: 164, edgeTop: 72, edgeBottom: 48, said: 1, zhWeight: 600, en: [24, 31] },
  // Translation first: the Chinese a roommate said is the secondary line at 24 (14 a line); a chunk holds at most 20 ems so
  // its English lead stays within about three lines. `floor` leaves room under the newest chunk's top for its reserved lead
  // line (35), 4, two secondary lines (68) and 8.
  one: { cpl: 14, cap: 20, inner: 4, chunk: 28, turn: 56, rest: 272, floor: 116, edgeTop: 72, edgeBottom: 48, said: 1, zhWeight: 400, en: [28, 35] },
}
const OWNER_INSET = 32
const CHUNK_MIN = 4 // characters (punctuation excluded): a shorter sentence does not end a chunk, except at the turn's end
const CLAUSE_MIN = 8 // a clause mark ends a chunk once the chunk holds this many characters
const SENTENCE_MARK = /[。？！；…?!;]$/
const CLAUSE_MARK = /[，、：,:]$/
// The rule on final text that carries punctuation. The pause and length fallbacks (missing punctuation) are in the doc.
const chunkStarts = (words, cpl, cap = 2 * cpl) => {
  const starts = [0]
  let n = 0
  words.forEach((x, i) => {
    n += em(x.h)
    const next = words[i + 1]
    if (!next) return
    if ((SENTENCE_MARK.test(x.punct) && n >= CHUNK_MIN) || (CLAUSE_MARK.test(x.punct) && n >= CLAUSE_MIN) || n + em(next.h) > cap) {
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
// An acknowledgement ("yeah", 对对对) said by the other side while this turn goes on (calm-transcript.md 11.9): one small
// quiet line between the chunk it fell in and the next, at the listener's own edge. It never opens a turn.
// 12 under the chunk it fell in (it belongs to that moment), 16 above the speaker's next chunk.
const ACK = { above: 12, below: 16, en: [20, 25], zh: [24, 32] }
const SPEAKER = [15, 20]
const ackLine = ({ text, who, lang }, turnOwner) => {
  const x = who === 'owner' && !turnOwner ? `padding-left:${OWNER_INSET}px;` : who !== 'owner' && turnOwner ? `margin-left:-${OWNER_INSET}px;` : ''
  const [fs, lh] = lang === 'zh' ? ACK.zh : ACK.en
  return `<div data-ack style="margin-top:${ACK.above}px;${x}font-size:${fs}px;line-height:${lh}px;color:var(--${lang === 'zh' ? 'inkTertiary' : 'inkQuiet'})">${text}</div>`
}
// Per-turn options: en { [chunk]: [final, tail] | [''] (closed, English not arrived: one line reserved) | null (open, none yet) },
// upto (words shown so far), partialFrom, gloss, held, pressed, pressEn, zhReserve (English-led chunks whose Chinese has
// not arrived: one Chinese line reserved), meta (timing per chunk, for the paragraph placement rule).
// A chunk entry is [first word, English, lead]: lead 'en' puts the English first (English was spoken), 'zh' the Chinese.
// Without a lead, owner turns lead with English and roommate turns with Chinese. `t.free` skips the chunk-rule check for
// hand-made mixed-language turns (English-led chunks are cut by the English rule on the English).
// The quick view (calm-transcript.md section 14): o.view = { sound, marks, english }. Defaults: sound off, marks on, English
// on. Sound on adds one quiet respelled line under each chunk's Chinese; marks off drops the spotlight, the dots and the
// gloss; English off hides the English Ting translated (the owner's own English stays: they said it).
const VIEW = { sound: false, marks: true, english: true, said: true }
const SOUND_LINE = [17, 22]
const soundLine2 = (words, d) => `<div class="sline" style="margin-top:2px;font-size:${SOUND_LINE[0]}px;line-height:${SOUND_LINE[1]}px;color:var(--${ink(3, d)})">${words.filter((x) => x.p).map((x) => `<span>${aidHtml(x.p)}</span>`).join('')}</div>`
const chunkTurn = (t, o) => {
  const view = { ...VIEW, ...o.view }
  if (!view.marks) o = { ...o, mode: 'plain', gloss: false }
  const scale = o.scale ?? SCALE
  const s = CALM[scale]
  const g = { ...(CHUNK[scale] ?? CHUNK.hand), ...o.gaps }
  const owner = t.who === 'owner'
  const step = (o.level ?? 'beg') === 'mid' && !owner
  const [es, el] = o.enSize ?? g.en
  if (!owner && !t.free) {
    const want = chunkStarts(t.words, g.cpl).join()
    const got = t.ch.map(([k]) => k).join()
    if (want !== got) throw new Error(`chunk rule gives ${want}, data has ${got}: ${t.en}`)
  }
  const glossWord = o.mode === 'spot' && o.gloss ? spotOf(t, o) : null
  const spotAt = glossWord ? t.words.indexOf(glossWord) : -1
  // The speaker line: the name when the speaker changes; the 12-hour time only where a conversation starts.
  // At the one size the speaker line is 15/20 semibold (13 read as a speck beside 34 pt Chinese), 6 above the first chunk.
  const head = t.name && o.names !== false ? `<div class="speaker en-meta" style="${scale === 'one-zh' ? `font-size:${SPEAKER[0]}px;line-height:${SPEAKER[1]}px;margin-bottom:6px` : ''}">${t.name}${t.time ? ` · ${t.time}` : ''}</div>` : ''
  const end = o.side === 'end' && owner
  let afterAck = false
  const chunks = t.ch.map(([from, en, lead], k) => {
    const gi = (o.g0 ?? 0) + k
    const d = gi < (o.focusFrom ?? 0) ? o.saidStep ?? g.said : 0
    const to = Math.min(t.ch[k + 1]?.[0] ?? t.words.length, o.upto ?? Infinity)
    const enFirst = (lead ?? (owner ? 'en' : 'zh')) === 'en'
    if (to <= from && !enFirst) return ''
    const zhInk = ink(owner ? 1 : 0, d)
    const enInk = ink(owner ? 3 : step ? 2 : 1, d)
    const live = !enFirst && !view.english ? null : o.en && k in o.en ? o.en[k] : [en]
    // Pressed English (a tap on its way to the sentence): the layer spans its lines, 8 past each end, 4 below, 0 above
    // (the Chinese is 2 away).
    const pressEn = o.pressEn === k ? ' data-pg="en" data-pp="0,8,4,8" data-pr="10"' : ''
    const english = live === null ? '' : `<div data-en style="font-size:${es}px;line-height:${el}px;min-height:${el}px;color:var(--${enInk})"><span${pressEn}>${live[0]}${live[1] ? ` <span style="color:var(--inkQuiet)">${live[1]}</span>` : ''}</span></div>`
    const chinese = to > from ? calmWords(t, { ...o, zhInk, zhWeight: o.zhWeight ?? g.zhWeight }, from, to) : o.zhReserve?.includes(k) ? `<div style="height:${s.zh[1]}px"></div>` : ''
    const glossHere = !enFirst && spotAt >= from && spotAt < to ? chunkGloss(glossWord, s.gloss, d) : ''
    const gap = english && chinese ? `<div style="height:${g.inner}px"></div>` : ''
    const sound = view.sound && to > from ? soundLine2(t.words.slice(from, to), d) : ''
    const body = enFirst ? english + gap + chinese + sound : chinese + sound + gap + english + glossHere
    const pin = gi === o.n - 1 ? ' data-pin' : ''
    const m = o.meta?.[k]
    const meta = m ? ` data-open="${m.open}" data-c="${m.c}" data-r="${m.r}" data-pe="${m.pe}"` : ''
    const top = k ? (afterAck ? ACK.below : g.chunk) : 0
    const ack = t.acks?.[k]
    afterAck = !!ack
    return `<div data-chunk${pin}${meta}${o.anchor === k ? ' data-anchor' : ''} style="margin-top:${top}px;${end ? 'text-align:right;' : ''}">${body}</div>${ack ? ackLine(ack, owner) : ''}`
  })
  const inset = owner && o.side !== 'end' && o.side !== 'none' ? `padding-left:${OWNER_INSET}px;` : ''
  const sideEnd = end ? 'padding-left:48px;' : ''
  return `<div class="turn" data-turn style="margin-bottom:${o.last ? 0 : g.turn}px;${inset}${sideEnd}">${head}${chunks.join('')}</div>`
}

// ---------- translation first (calm-transcript.md 10.17) ----------
// Owner, 2026-12-07: "for conversations lets say i speak english other person speaks chinese, their phrases should turn out
// english for me and then chinese as secondary, my phrases should turn out chinese for them and english as secondary".
// The lead line is by side: a roommate's chunk leads with English, the owner's with Chinese, whichever language was
// spoken. The line that was said sits under it. The lead line's place is reserved (one line) until it arrives; while it
// grows past one line, everything above the said line moves up together, so the said line never moves.
const LEAD = { leadInk: 0, secInk: 1, reserveEn: 35, reserveZh: 46 }
const pairTurn = (t, o) => {
  const view = { ...VIEW, ...o.view }
  if (!view.marks) o = { ...o, mode: 'plain', gloss: false }
  const s = CALM.one
  const g = { ...CHUNK.one, ...o.gaps }
  const owner = t.who === 'owner'
  if (!owner && !t.free) {
    const want = chunkStarts(t.words, g.cpl, g.cap).join()
    const got = t.ch.map(([k]) => k).join()
    if (want !== got) throw new Error(`chunk rule gives ${want}, data has ${got}: ${t.ch.map((c) => c[1]).join(' ')}`)
  }
  const glossWord = o.mode === 'spot' && o.gloss && view.said ? spotOf(t, o) : null
  const spotAt = glossWord ? t.words.indexOf(glossWord) : -1
  const head = t.name && o.names !== false ? `<div class="speaker en-meta" style="font-size:${SPEAKER[0]}px;line-height:${SPEAKER[1]}px;margin-bottom:6px">${t.name}${t.time ? ` · ${t.time}` : ''}</div>` : ''
  let afterAck = false
  const chunks = t.ch.map(([from, en], k) => {
    const gi = (o.g0 ?? 0) + k
    const d = gi < (o.focusFrom ?? 0) ? o.saidStep ?? g.said : 0
    const to = Math.min(t.ch[k + 1]?.[0] ?? t.words.length, o.upto ?? Infinity)
    const live = o.en && k in o.en ? o.en[k] : [en]
    const hasEn = live !== null && (live[0] || live[1])
    const enText = hasEn ? `${live[0]}${live[1] ? ` <span style="color:var(--inkTertiary)">${live[1]}</span>` : ''}` : ''
    const pressEn = o.pressEn === k ? ' data-pg="en" data-pp="4,8,0,8" data-pr="10"' : ''
    const zh = (size, weight, inkName) => to > from ? calmWords(t, { ...o, zhInk: inkName, zhWeight: weight, zhSize: size }, from, to) : ''
    let lead, sec
    if (owner) {
      // The owner's chunk: the Chinese (for the roommate, who may be reading the phone) leads; their English sits under it.
      lead = to > from ? `<div data-tr>${zh(s.zhLead, 600, ink(LEAD.leadInk, d))}</div>` : `<div data-tr style="height:${LEAD.reserveZh}px"></div>`
      sec = view.said && hasEn ? `<div data-src style="font-size:${s.enSec[0]}px;line-height:${s.enSec[1]}px;color:var(--${ink(LEAD.secInk, d)})">${enText}</div>` : ''
    } else {
      // A roommate's chunk: the English (for the owner) leads; the Chinese they said sits under it, the learning layer.
      lead = `<div data-tr style="font-size:${s.en[0]}px;line-height:${s.en[1]}px;min-height:${LEAD.reserveEn}px;font-weight:600;color:var(--${ink(LEAD.leadInk, d)})"><span${pressEn}>${enText}</span></div>`
      sec = view.said ? `<div data-src>${zh(s.zh, 400, ink(LEAD.secInk, d))}</div>` : ''
    }
    // How it sounds: one respelled line under whichever line is Chinese (the owner's lead, a roommate's said line).
    const sound = view.sound && to > from && (owner || view.said) ? soundLine2(t.words.slice(from, to), d) : ''
    const soundAt = owner ? 'lead' : 'sec'
    const glossHere = !owner && spotAt >= from && spotAt < to ? chunkGloss(glossWord, s.gloss, d) : ''
    const gap = sec ? `<div style="height:${g.inner}px"></div>` : ''
    const body = soundAt === 'lead' ? lead + sound + gap + sec : lead + gap + sec + sound + glossHere
    const pin = gi === o.n - 1 ? ' data-pin' : ''
    const m = o.meta?.[k]
    const meta = m ? ` data-open="${m.open}" data-c="${m.c}" data-r="${m.r}" data-pe="${m.pe}" data-lr="${owner ? LEAD.reserveZh : LEAD.reserveEn}"` : ''
    const top = k ? (afterAck ? ACK.below : g.chunk) : 0
    const ack = t.acks?.[k]
    afterAck = !!ack
    return `<div data-chunk${pin}${meta}${o.anchor === k ? ' data-anchor' : ''} style="margin-top:${top}px">${body}</div>${ack ? ackLine({ ...ack, who: 'edge' }, false) : ''}`
  })
  return `<div class="turn" data-turn style="margin-bottom:${o.last ? 0 : g.turn}px">${head}${chunks.join('')}</div>`
}

// ---------- soft edges (owner, 2026-12-07: "i want it to blur/fade on the top and bottom where text overflows") ----------
// One component for every scrolling area. An edge exists only where content runs past it. The transcript (Live, History's
// conversation) uses the one size's bands, 72 / 48; lists keep 56 / 40 (`scale: 'hand'`), because their type did not change. In the band, content goes out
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
  // Content fades into the page colour: black in dark, white in light.
  const pageRgb = LIGHT ? '255,255,255' : '0,0,0'
  const fade = `linear-gradient(${dir},${SMOOTH.map(([t, a]) => `rgba(${pageRgb},${a.toFixed(3)}) ${t * 100}%`).join(',')})`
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
if(m==='para'){const ch=[...col.querySelectorAll('[data-chunk][data-open]')];const E=+f.dataset.et,restY=Math.max(H-+f.dataset.rest,H/2),floorY=H-+f.dataset.floor;
const T=ch.map(e=>e.offsetTop),TR=ch.map(e=>{const x=e.querySelector('[data-tr]');return x?x.offsetHeight:0}),LR=ch.map(e=>+e.dataset.lr||31),O=ch.map(e=>+e.dataset.open),C=ch.map(e=>+e.dataset.c),RB=ch.map(e=>+e.dataset.r),PE=ch.map(e=>+e.dataset.pe);const y=[];
for(let n=0;n<ch.length;n++){const est=(j)=>C[j]>O[n]?Math.max(PE[j],LR[j])-TR[j]:0;const nat=n===0?T[0]:y[n-1]+(T[n]-T[n-1])+(C[n-1]>O[n]?LR[n-1]-TR[n-1]:0);let need=-1e9,D=0;
for(let j=n-1;j>=0;j--){D+=(T[j+1]-T[j])+est(j);if(RB[j]>O[n])need=Math.max(need,E+D)}
y[n]=Math.min(nat,Math.min(floorY,Math.max(restY,need)))}
const L=ch.length-1,src=ch[L].querySelector('[data-src]'),grow=src?Math.max(0,TR[L]-LR[L]):0;top=y[L]-T[L]-grow;if(f.dataset.tail==='1'&&top+h>H-8)top=H-8-h}
col.style.transform='translateY('+top+'px)';
const s=(v,b)=>Math.max(0,Math.min(1,v/b));
f.querySelector('.edge.top').style.opacity=s(-top,+f.dataset.et);f.querySelector('.edge.bottom').style.opacity=s(top+h-H,+f.dataset.eb);
f.dataset.top=top;f.dataset.h=h}
for(const x of document.querySelectorAll('.screen>.lifted'))x.remove();for(const p of document.querySelectorAll('.peek:not(.lifted)')){p.style.visibility='';p.style.transform='';const r=p.getBoundingClientRect(),t=p.closest('[data-turn]'),tl=t.getBoundingClientRect().left+parseFloat(getComputedStyle(t).paddingLeft);let dx=0;if(r.right>370)dx=370-r.right;if(r.left+dx<tl)dx=tl-r.left;p.style.transform='translateX('+dx+'px)';const q=p.getBoundingClientRect(),c=p.cloneNode(true);c.classList.add('lifted');c.style.cssText+=';position:absolute;z-index:26;transform:none;display:flex;align-items:flex-end;white-space:nowrap;left:'+q.left+'px;top:'+q.top+'px';p.style.visibility='hidden';document.querySelector('.screen').appendChild(c)}

const sc=document.querySelector('.screen');for(const o of sc.querySelectorAll('.pressed-layer'))o.remove();const groups={};for(const e of document.querySelectorAll('[data-pg]'))(groups[e.dataset.pg]??=[]).push(e);
for(const es of Object.values(groups)){const rs=es.map(e=>e.getBoundingClientRect());const [pt,pr,pb,pl]=(es[0].dataset.pp||'0,0,0,0').split(',').map(Number);const d=document.createElement('div');d.className='pressed-layer';
const l=Math.min(...rs.map(r=>r.left))-pl,t=Math.min(...rs.map(r=>r.top))-pt,r=Math.max(...rs.map(r=>r.right))+pr,b=Math.max(...rs.map(r=>r.bottom))+pb;
d.style.cssText='position:absolute;pointer-events:none;z-index:25;background:var(--pressedOnPage);border-radius:'+(es[0].dataset.pr||8)+'px;left:'+l+'px;top:'+t+'px;width:'+(r-l)+'px;height:'+(b-t)+'px';sc.appendChild(d)}};run();addEventListener('load',run)})()</script>`
const soft = (html, { top = SAFE_TOP + size.earStatusHeight + space.s8, bottom = CONTENT_BOTTOM, left = M, right = M, mode = 'rest', y = 0, scale = SCALE, tail = false } = {}) => {
  const g = CHUNK[scale] ?? CHUNK.hand
  return `${softStyle}<div class="soft" data-soft="${mode}" data-y="${y}" data-rest="${g.rest}" data-floor="${g.floor}" data-tail="${tail ? 1 : 0}" data-et="${g.edgeTop}" data-eb="${g.edgeBottom}" style="top:${top}px;bottom:${bottom}px;left:${left}px;right:${right}px"><div class="col">${html}</div>${edge('top', g.edgeTop)}${edge('bottom', g.edgeBottom)}</div>${PLACE}`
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
const LATEST = `<div style="position:absolute;left:0;right:0;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px;display:flex;justify-content:center;z-index:6"><span class="tbtn en-button${LATEST_CLASS}">${icon('arrow.down', 18, 2)}Latest</span></div>`

// The reply suggestion: the lightbulb and the sound pair share one row; the Chinese is plain and quieter than the transcript;
// how to say it is one respelled line under it (no per-word ruby, so the characters keep even spacing); then the English.
// Sizes at the one transcript size: Chinese 24 (the transcript is 34), how to say it 17, the English 17.
const SUG = { zh: [24, 32], aid: [17, 22], en: [17, 23] }
const SUGGEST = [['是', 'shì'], ['我的', 'wǒde', '，'], ['我', 'wǒ'], ['今天', 'jīntiān'], ['晚上', 'wǎnshang'], ['喝完', 'hēwán', '。']]
const suggestion = () => `<div class="turn" style="margin-bottom:0">
  <div style="display:flex;align-items:center;justify-content:space-between;height:${size.minTarget}px;margin:-12px 0 -8px"><span style="color:var(--inkTertiary)">${icon('lightbulb', 15)}</span>${soundPair({ color: 'var(--inkSecondary)', edge: 'end' })}</div>
  <div style="font-size:${SUG.zh[0]}px;line-height:${SUG.zh[1]}px;color:var(--inkSecondary)">${SUGGEST.map(([h, , pu = '']) => h + pu).join('')}</div>
  <div class="sline" style="margin-top:2px;font-size:${SUG.aid[0]}px;line-height:${SUG.aid[1]}px">${SUGGEST.map(([, p]) => `<span>${aidHtml(p)}</span>`).join('')}</div>
  <div style="color:var(--inkTertiary);margin-top:4px;font-size:${SUG.en[0]}px;line-height:${SUG.en[1]}px">It’s mine, I’ll finish it tonight.</div></div>`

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
S['live-12-scrolled-back'] = ['Live: owner scrolling back (every chunk in focus, both edges soft, way back to live)', soft(SCROLLED(), { mode: 'anchor', y: 150, bottom: CONTENT_BOTTOM + 40 }) + LATEST + liveBar('speaking', { badge: '' })]
S['live-14-pause'] = ['Live: beginner, a pause after the paragraph (the turn comes into focus; the gloss arrives under its chunk)', soft(CALM_PAUSE()) + liveBar('idle', { badge: '' })]
S['live-15-hold-word'] = ['Live: holding 过期 opens its line with how it sounds and what it means', soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, held: '过期' }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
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
// The keyboard follows the appearance (Ting never forces it): the dark system keyboard on black, the light one on white.
const KB = LIGHT ? { height: 336, bg: '#D1D4DA', key: '#FFFFFF', mod: '#ABB0BA', label: '#000' } : { height: 336, bg: '#2B2B2B', key: '#575757', mod: '#3A3A3A', label: '#fff' }
const keyboard = () => {
  const key = (label, w = 32, bg = KB.key) => `<span style="width:${w}px;height:42px;border-radius:5px;background:${bg};display:flex;align-items:center;justify-content:center;font:400 22px/1 -apple-system;color:${KB.label}">${label}</span>`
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
  `<div class="center" style="top:230px">${calmFeed([[{ ...CONVO.pork, name: 'Lin, Tuesday' }, { gloss: true, spotOverride: '红烧肉' }]], { mode: 'spot', scale: 'hand' })}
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
  soft(`<div style="padding-top:${space.s16}px">${phrases.map(([z, py, m]) => resultRow({ zh: z, py, meaning: m, state: 'plain' })).join('')}</div>`, { top: SAFE_TOP + size.headerHeight, bottom: SAFE_BOTTOM, mode: 'top', scale: 'hand' })]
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
  <div class="en-sec" style="color:var(--inkTertiary)">History, clips and your key are kept on this iPhone. Google receives the audio while Ting listens, and the text of conversations and searches for translations, meanings and replies. On a key without billing, Google may use it to improve its products, and reviewers may read it.</div></div>`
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
// Records of rejected and superseded designs are drawn at the size they were judged at (the retired hand size).
SCALE = 'hand'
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
R['calm-scale-24'] = ['Calm transcript at Chinese 24 / English 17 in chunks (the hand size, retired 2026-12-07 for the one large size)', soft(calmFeed(SCALE_TURNS, { ...LIVE, focus: 'turn', scale: 'hand' })) + liveBar('idle', { badge: '' })]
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

SCALE = 'one'
// The one size, on the same five-turn exchange as the scale study, and the hand size it replaced at the same pause.
S['calm-scale-34'] = ['Calm transcript at the one size: Chinese 34 semibold / English 24, in chunks (chosen 2026-12-07)', soft(calmFeed(SCALE_TURNS, { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
R['lead-chinese-one-size'] = ['Superseded: the one size with the Chinese leading in a roommate’s chunk (before the owner’s translation-first rule)', soft(CALM_PAUSE({ scale: 'one-zh' }), { scale: 'one-zh' }) + liveBar('idle', { badge: '' })]
R['size-hand-24-pause'] = ['Retired: the hand size (Chinese 24 / English 17) at the pause after the paragraph, before the owner chose the large size', soft(CALM_PAUSE({ scale: 'hand' }), { scale: 'hand' }) + liveBar('idle', { badge: '' })]

AID = 'both'
S['live-13-reading-aid-both'] = ['Live: reading aid set to Both, holding 过期', soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, held: '过期', aid: 'both' }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
AID = 'soundItOut'

S['live-01-listening-empty'] = ['Live: listening, nothing said yet', mid(`<div class="en-tr" style="color:var(--inkQuiet)">Listening</div>`, FREE_TOP.ear, FREE_BOTTOM.bar) + liveBar('idle')]

// ---------- words from a spaced string ----------
// 'A B， C。' -> words with their trailing punctuation; `known` lists words a beginner already knows (plain either way);
// `spots` gives the pinyin and meaning of the words that can be a spotlight or be held.
const seg = (str, spots = {}) => str.trim().split(/\s+/).map((tok) => {
  const [, h, punct] = tok.match(/^(.*?)([，。？！、：；,.?!…]*)$/)
  const sp = spots[h]
  return cw(h, sp?.[0] ?? '', 'new', 'new', punct, sp?.[1] ?? '')
})
const turnOf = (who, str, en, o = {}) => {
  const words = seg(str, o.spots)
  const cs = CHUNK[SCALE] ?? CHUNK.hand
  const starts = o.starts ?? (who === 'owner' ? [0] : chunkStarts(words, cs.cpl, cs.cap))
  if (starts.length !== en.length) throw new Error(`${str}: ${starts.length} chunks, ${en.length} English lines`)
  return { who, name: o.name, time: o.time, free: o.free, acks: o.acks, spot: o.spot ? { beg: o.spot, mid: o.spot } : undefined, words, ch: starts.map((k, i) => [k, en[i], o.lead?.[i]]) }
}
const LATEST_NEW = (n) => `<div style="position:absolute;left:0;right:0;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px;display:flex;justify-content:center;z-index:6"><span class="tbtn en-button${LATEST_CLASS}">${icon('arrow.down', 18, 2)}${n ? `<span class="tab">${n} new</span>` : 'Latest'}</span></div>`
// A fingertip, drawn to scale for the touch mockups (about 10.6 mm, 64 pt, wide at the contact): the contact point is the
// centre of the element `target` selects. Outline only, so the screen under it stays readable.
const finger = (target, angle = -16) => `<script>addEventListener('load',()=>{const fg=document.querySelector('[data-finger]'),tg=document.querySelector(fg.dataset.finger);if(!tg)throw new Error('no finger target');const r=tg.getBoundingClientRect();fg.style.left=(r.left+r.width/2-32)+'px';fg.style.top=(r.top+r.height/2-26)+'px'})</script><i data-finger="${target}" style="position:absolute;z-index:40;width:64px;height:360px;pointer-events:none;transform-origin:32px 26px;transform:rotate(${angle}deg)"><svg width="64" height="360" viewBox="0 0 64 360"><path d="M0 34A32 32 0 0 1 64 34V360H0Z" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.55)" stroke-width="1.5"/><circle cx="32" cy="26" r="2" fill="rgba(255,255,255,0.8)"/></svg></i>`.replace(/255,255,255,0\.(14|55|8)\)/g, (m, a) => (LIGHT ? `0,0,0,0.${a === '14' ? '07' : a === '55' ? '45' : '7'})` : m))

// ---------- mixed-language conversations (calm-transcript.md section 11) ----------
// Each case on household lines. Turns are laid out by language today (the engine knows which language was spoken, not who
// spoke); the "speakers" mockups show the same moment once speaker recognition lands.
const COSTCO = turnOf('roommate', '明天 去 Costco， 要 带 什么 吗？', ['Going to Costco tomorrow, want anything?'], { name: 'Lin', spots: { 带: ['dài', 'bring'] }, spot: '带' })
const SOY = { ...turnOf('owner', '你 能 帮 我 买 点 酱油 吗？', ['Can you get me some 酱油?']) }
const APP = turnOf('roommate', '好， 我 用 app 下单。', ['OK, I’ll order it on the app.'], { spots: { 下单: ['xiàdān', 'place an order'] }, spot: '下单' })
S['live-21-code-switch'] = ['Live: English words inside Chinese (Costco, app) and a Chinese word inside the owner’s English (酱油)',
  soft(calmFeed([[COSTCO], [SOY], [APP, { gloss: true }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]

const FREE_Q = turnOf('roommate', '你 周末 有空 吗？', ['Are you free this weekend?'], { name: 'Lin' })
const WHY = turnOf('owner', '我 觉得 有， 怎么 了？', ['I think so, why?'])
const HIKE_EN = (who) => ({ ...turnOf(who, '我们 去 爬山， 你 来 吗？', ['We go hiking, you come?'], { free: true, lead: ['en'] }), name: who === 'roommate' ? 'Lin' : undefined })
S['live-22-roommate-english-today'] = ['Live, today: Lin answers in English; with no speaker recognition it is laid out like the owner’s English (inset, English first)',
  soft(calmFeed([[FREE_Q], [WHY], [HIKE_EN('owner')]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
S['live-23-roommate-english-speakers'] = ['Live, with speaker recognition: Lin’s English is Lin’s turn (her name, her side), English first because she said it',
  soft(calmFeed([[FREE_Q], [WHY], [HIKE_EN('roommate')]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]

const PLANS = turnOf('roommate', '你 周末 打算 做 什么？', ['What are you planning to do this weekend?'], { name: 'Lin' })
const RUN = (who) => ({ ...turnOf(who, '我 想 去 公园 跑步。', ['I want to go running in the park.'], { spots: { 跑步: ['pǎobù', 'run, jog'] }, spot: '跑步', lead: ['zh'], free: true }) })
const ME_TOO = turnOf('roommate', '好啊， 我 也 想 去！', ['Nice, I want to go too!'])
S['live-24-owner-chinese-today'] = ['Live, today: the owner says a sentence in Chinese; with no speaker recognition it looks like a roommate’s turn',
  soft(calmFeed([[PLANS], [RUN('roommate'), { gloss: true }], [ME_TOO]], { ...LIVE, focus: 'all' })) + liveBar('idle', { badge: '' })]
S['live-25-owner-chinese-speakers'] = ['Live, with speaker recognition: the owner’s Chinese on their inset, Chinese first, the English under it to check',
  soft(calmFeed([[PLANS], [RUN('owner')], [ME_TOO]], { ...LIVE, focus: 'all' })) + liveBar('idle', { badge: '' })]

const TIRED = turnOf('roommate', '我 刚 下班， 累死 了。', ['I just got off work,', 'so tired, man.'], { name: 'Lin', free: true, starts: [0, 3], lead: ['zh', 'en'] })
const MARKET = turnOf('owner', '我 要 去 市场， 你 要 什么 吗？', ['I’m going to the market,', 'Do you want anything?'], { starts: [0, 4], lead: ['en', 'zh'] })
S['live-26-switch-mid-turn'] = ['Live: Lin switches to English part-way through a turn, and the owner switches to Chinese part-way through theirs',
  soft(calmFeed([[TIRED], [MARKET]], { ...LIVE, focus: 'all' })) + liveBar('idle', { badge: '' })]

const RAIN = turnOf('roommate', '我 觉得 这个 周末 会 下雨， 所以 我们 可以 在家 包 饺子', ['I think it’s going to rain this weekend,', 'so we could stay in and'], { name: 'Lin' })
const WAIT = { ...turnOf('owner', '', ['Wait, I thought'], { starts: [0] }), words: [] }
S['live-27-overlap'] = ['Live: Lin and the owner talk at once; each keeps its own chunk, in the order they began, both in focus',
  soft(calmFeed([[CONVO.dinner], [CONVO.yes], [RAIN, { partialFrom: 9, en: { 1: ['so we could', 'stay in and'] } }], [WAIT, { en: { 0: ['Wait, I thought', 'it was sunny?'] } }]], { ...LIVE, focus: 'last2' })) + liveBar('speaking', { badge: '' })]

const SHOW = [turnOf('roommate', '你 到底 爱 不 爱 我？', ['Do you love me or not?'], { name: 'Speaker 3' }), turnOf('roommate', '我 已经 等 了 你 三 年 了。', ['I’ve already waited three years for you.'])]
S['live-28-background-audio'] = ['Live: another app on this iPhone plays a drama; Ting pauses itself and says why',
  `<div class="ear en-meta" style="color:var(--inkTertiary)">Paused while another app plays sound</div>` + soft(calmFeed([[CONVO.dinner], [CONVO.yes], ...SHOW.map((t) => [t])], { ...LIVE, focus: 'all' })) + liveBar('paused', { badge: '' })]

// ---------- a whole paragraph (calm-transcript.md section 12) ----------
// Owner, 2026-12-07: "but make sure you account for what happens if the person is speaking a whole paragraph".
// Lin talks for about 40 s without stopping: 11 sentences, 16 chunks, at 4.8 characters a second.
const PARA_SPOTS = { 洗衣机: ['xǐyījī', 'washing machine'], 房东: ['fángdōng', 'landlord'], 开会: ['kāihuì', 'have a meeting'], 帮: ['bāng', 'help'], 中午: ['zhōngwǔ', 'noon'], 收钱: ['shōuqián', 'charge money'] }
const PARA_WORDS = seg(`跟 你 说， 今天 下午 洗衣机 又 坏了。 我 洗到 一半 它 就 停了， 衣服 和 水 全 在 里面。 我 给 房东 打了 三次 电话， 他 一直 没接。 后来 王先生 发 微信 说 明天 上午 十点 找 人 来 修。 可是 我 明天 上午 要 去 公司 开会， 没办法 在家 等。 你 明天 在家 吗？ 如果 你 在 的话， 能不能 帮 我 开 一下 门， 让 他 进去 看看？ 修好了 你 给 我 发 个 消息 就行， 我 中午 回来 再 洗。 对了， 上次 修 的时候 他 收了 我们 两百 块， 这次 应该 不用 钱， 因为 才 过了 一个 月。 要是 他 还要 收钱， 你 就 说 等 我 回来 跟 他 说。`, PARA_SPOTS)
const PARA_EN = ['Listen, the washing machine broke again this afternoon.', 'It stopped halfway through my wash,', 'with the clothes and water still inside.', 'I called the landlord three times,', 'and he never picked up.', 'Then Mr. Wang texted that someone will come at ten tomorrow morning to fix it.', 'But I have a meeting at the office tomorrow morning,', 'so I can’t wait at home.', 'Will you be home tomorrow?', 'If you are, could you open the door for me', 'and let him in to take a look?', 'Once it’s fixed, just send me a message,', 'and I’ll come back at noon and wash again.', 'Oh, last time he fixed it he charged us two hundred,', 'but this time it should be free, it’s only been a month.', 'If he still wants money, tell him to wait and I’ll talk to him.']
// The timing model (calm-transcript.md 12.2): speech pace and pauses; the input transcript ~0.9 s behind the voice, final
// 0.3 s later; each chunk's English arriving word by word ~2 s behind the speech it translates; reading at 15 characters
// a second (at least 1.5 s); the English height predicted from the Chinese length before it arrives.
const PT = { cps: 4.8, clause: 0.15, sentence: 0.35, zhLag: 0.9, final: 0.3, enLag: 2.0, readCps: 15, readMin: 1.5, takeIn: 1.0, enPerHan: 4.2, enCpl: 25 }
const timeline = (words, en, cpl = CHUNK.one.cpl, cap = CHUNK.one.cap) => {
  let t = 0
  const W = words.map((x) => { const s0 = t; t += [...x.h].length / PT.cps; const s1 = t; t += SENTENCE_MARK.test(x.punct) ? PT.sentence : CLAUSE_MARK.test(x.punct) ? PT.clause : 0; return { s0, s1, appear: s1 + PT.zhLag } })
  const starts = chunkStarts(words, cpl, cap)
  if (starts.length !== en.length) throw new Error(`paragraph: ${starts.length} chunks, ${en.length} English lines`)
  const C = starts.map((from, k) => {
    const to = starts[k + 1] ?? words.length
    const han = words.slice(from, to).reduce((a, x) => a + [...x.h].length, 0)
    const s0 = W[from].s0, s1 = W[to - 1].s1, ew = en[k].split(' ')
    const enAt = ew.map((_, i) => s0 + PT.enLag + ((s1 - s0) * (i + 1)) / ew.length)
    const c = enAt.at(-1)
    // Read by: the English is read as it arrives, like a subtitle, so it must stay clear until the later of 1 s after its
    // last word and the full reading time counted from its first word.
    const need = Math.max(PT.readMin, en[k].length / PT.readCps)
    return { from, to, han, s0, s1, open: W[from].appear, enAt, c, need, r: Math.max(c + PT.takeIn, enAt[0] + need), pe: Math.ceil((PT.enPerHan * han) / PT.enCpl) * CHUNK.one.en[1] }
  })
  return { W, C, starts, end: W.at(-1).s1 }
}
const PTL = timeline(PARA_WORDS, PARA_EN)
// Spotlights: one at a time on screen. The candidate of each sentence, chosen at that sentence's end once the previous
// spotlight's chunk has left the clear area (the measurement in checks/para-measure.json confirms it has).
const PARA_SPOT_AT = [[0, '洗衣机', 0], [3, '房东', 4], [6, '开会', 7], [9, '帮', 10], [12, '中午', 12], [15, '收钱', 15]].map(([, h, endChunk]) => [h, PTL.W[PTL.C[endChunk].to - 1].appear + PT.final])
const WHAT = { who: 'owner', ch: [[0, 'What happened?']], words: [cw('怎么', 'zěnme', 'known'), cw('了', 'le', null, null, '？')] }
const WHAT_META = { meta: { 0: { open: -4, c: -2, r: -1, pe: 31 } } }
// Lin's turn as it stands at time t: the words heard so far, the chunks opened, each chunk's English so far.
const paraTurn = (t, { acks } = {}) => {
  const shown = PTL.W.filter((w) => w.appear <= t).length
  const C = PTL.C.filter((c) => c.open <= t)
  const en = {}, meta = {}
  C.forEach((c, k) => {
    const ew = PARA_EN[k].split(' ')
    const n = c.enAt.filter((a) => a <= t).length, fin = c.enAt.filter((a) => a <= t - PT.final).length
    en[k] = n === 0 ? (k < C.length - 1 ? [''] : null) : [ew.slice(0, fin).join(' '), ew.slice(fin, n).join(' ')]
    meta[k] = { open: c.open.toFixed(2), c: c.c.toFixed(2), r: c.r.toFixed(2), pe: c.pe }
  })
  const pf = PTL.W.findIndex((w) => w.appear > t - PT.final)
  const words = PARA_WORDS.slice(0, shown)
  const turn = { who: 'roommate', name: 'Lin', words, ch: C.map((c, k) => [c.from, PARA_EN[k]]), acks }
  return [turn, { en, meta, partialFrom: pf >= 0 && pf < shown ? pf : undefined, spots: PARA_SPOT_AT.filter(([, at]) => at <= t).map(([h]) => h) }]
}
const PARA_END = PTL.end
const PARA_PAUSE = PARA_END + PT.zhLag + 1.5 + 0.6 // 1.5 s of silence after the last word was heard, the gloss resolved
const paraFeed = (t, o = {}) => {
  const over = t >= PARA_END + 1.5 + PT.zhLag
  const [turn, opts] = paraTurn(t, o)
  return calmFeed([[WHAT, WHAT_META], ...(turn.ch.length ? [[turn, { ...opts, gloss: over, ...o.turnOpts }]] : [])], { ...LIVE, focus: over ? 'turn' : 'chunk', ...o.feedOpts })
}
const paraScreen = (t, o = {}) => soft(paraFeed(t, o), { mode: 'para', tail: t >= PARA_END + 1.5 + PT.zhLag }) + liveBar(t < PARA_END + 1.5 + PT.zhLag ? 'speaking' : 'idle', { badge: '' })
const PARA_FRAMES = [4, 8, 12, 16, 20, 24, 28, 32, 36, 40]
PARA_FRAMES.forEach((t, i) => {
  S[`live-para-${String(i + 1).padStart(2, '0')}-t${t}`] = [`Live, a whole paragraph: Lin at ${t} s (newest chunk being said, earlier chunks said, older ones dissolving at the top)`, paraScreen(t)]
})
S['live-para-11-pause'] = ['Live, a whole paragraph: the pause after it (the whole turn in focus, the last spotlight’s gloss under its chunk)', paraScreen(PARA_PAUSE)]
// Reading back: the owner scrolled up at 24 s to re-read chunk 5; Lin is still talking at 33 s. Nothing they read moves.
const SCROLL_AT = 24, READ_AT = 33
const newSince = PTL.C.filter((c) => c.open > SCROLL_AT && c.open <= READ_AT).length
S['live-para-12-reading-back'] = ['Live, a whole paragraph: the owner scrolled back to re-read while Lin keeps talking (everything at full ink; the count of new chunks on the way back)',
  soft(paraFeed(READ_AT, { turnOpts: { anchor: 5 }, feedOpts: { focus: 'all' } }), { mode: 'anchor', y: 96, bottom: CONTENT_BOTTOM + 40 }) + LATEST_NEW(newSince) + liveBar('speaking', { badge: '' })]
// The same length of speech from the owner: English leads, the Chinese Ting says for them arrives under each chunk.
const OWNER_PARA = { who: 'owner', words: seg('我 今天 早上 跟 房东 谈过 了。 他 说 暖气 星期五 之前 会 修好， 但 在 那 之前 我们 得 一直 关着 窗户。 另外， 他 星期四 想 进来'), ch: [[0, 'So I talked to the landlord this morning.'], [7, 'He said the heating will be fixed by Friday,'], [14, 'but we have to keep the windows closed until then.'], [23, 'Also, he wants to come in on Thursday'], [28, 'to check the']] }
const LANDLORD_Q = turnOf('roommate', '房东 怎么 说？', ['What did the landlord say?'], { name: 'Lin' })
const ownerParaFeed = (acks) => calmFeed([[LANDLORD_Q], [{ ...OWNER_PARA, acks }, { partialFrom: 26, en: { 4: ['to check the', 'smoke alarms,'] } }]], { ...LIVE, focus: 'chunk' })
S['live-para-13-owner'] = ['Live, a whole paragraph from the owner: English leads, the Chinese arrives under each chunk about 2 s later',
  soft(ownerParaFeed()) + liveBar('speaking', { badge: '' })]
// An acknowledgement inside the paragraph: the owner murmurs while Lin keeps going. Two in one gap collapse into one line.
S['live-para-14-ack'] = ['Live, a whole paragraph: the owner’s “oh no” and “seriously?” while Lin keeps talking, one quiet line between her chunks',
  soft(paraFeed(15, { acks: { 4: { text: 'oh no · seriously?', who: 'owner', lang: 'en' } } }), { mode: 'para' }) + liveBar('speaking', { badge: '' })]
// Long sentences: no usable punctuation, many clauses, numbers and names in the middle.
const RUN_ON = turnOf('roommate', '我 跟 你 说 那个 新来 的 室友 他 每天 晚上 都 很 晚 回来 而且 回来 以后 还要 洗澡 吹 头发。', ['I’m telling you, the new roommate comes home really late every night', 'and then showers and blow-dries their hair after getting back.'], { name: 'Lin' })
S['live-para-15-run-on'] = ['Live: a 34-character sentence with no punctuation and no pause, cut by the two-line cap', soft(calmFeed([[CONVO.dinner], [CONVO.yes], [RUN_ON]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
const CLAUSES = turnOf('roommate', '周六 我们 先 去 超市， 买完 菜 回来， 你 洗菜， 我 切 肉， 小王 做饭， 吃完 一起 打扫。', ['On Saturday we’ll go to the supermarket first,', 'come back with the groceries, you wash the vegetables,', 'I cut the meat, Xiao Wang cooks, and after we eat we all clean up.'], { name: 'Lin' })
const FLIGHT = turnOf('roommate', 'Amy 说 她 12月 3号 早上 7点45 的 航班， 从 JFK 起飞。', ['Amy says her flight is at 7:45 a.m. on December 3,', 'out of JFK.'])
S['live-para-16-clauses'] = ['Live: one sentence of six short clauses, cut where the clause rule allows', soft(calmFeed([[CONVO.dinner], [CONVO.yes], [CLAUSES]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]
S['live-para-17-numbers-names'] = ['Live: numbers, a name and an airport code in the middle of a sentence', soft(calmFeed([[CONVO.dinner], [CONVO.yes], [{ ...FLIGHT, name: 'Lin' }]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]

// ---------- acknowledgements (calm-transcript.md 11.9) ----------
S['live-29-ack-roommate'] = ['Live: Lin’s 对对对 while the owner keeps talking: one quiet Chinese line at her edge, no new turn',
  soft(ownerParaFeed({ 3: { text: '对对对', who: 'roommate', lang: 'zh' } })) + liveBar('speaking', { badge: '' })]
const STORY = turnOf('roommate', '我 给 房东 打了 三次 电话， 他 一直 没接。', ['I called the landlord three times,', 'and he never picked up.'], { name: 'Lin', acks: { 1: { text: 'yeah,', who: 'owner', lang: 'en' } } })
const BUT = { who: 'owner', words: seg('但 我 觉得 我们 应该 再 给 他'), ch: [[0, 'but I think we should call him again.']] }
S['live-30-ack-grows'] = ['Live: the owner’s “yeah,” turns into a real reply; the reply opens right under it and nothing above moves',
  soft(calmFeed([[CONVO.dinner], [CONVO.yes], [STORY, { gaps: { turn: ACK.below } }], [BUT, { partialFrom: 5 }]], { ...LIVE, focus: 'chunk' })) + liveBar('speaking', { badge: '' })]
const HOME_Q = turnOf('roommate', '你 明天 上午 在家 吗？', ['Will you be home tomorrow morning?'], { name: 'Lin' })
const NO = { who: 'owner', words: seg('不 在。'), ch: [[0, 'No.']] }
const XIAOWANG = turnOf('roommate', '那 我 问问 小王。', ['Then I’ll ask Xiao Wang.'])
S['live-31-short-answer'] = ['Live: a one-word answer to a question is a real turn, never an acknowledgement',
  soft(calmFeed([[CONVO.pork], [CONVO.you], [HOME_Q], [NO], [XIAOWANG]], { ...LIVE, focus: 'turn' })) + liveBar('idle', { badge: '' })]

// ---------- quick view (calm-transcript.md section 14) ----------
// Owner, 2026-12-07: "also to make ui simpler we can have toggle buttons to hide or show things such as transliteration,
// color highlighting, etc". Three icon toggles in one row at the top of the ⋯ menu: how it sounds, word marks, English.
// On: the glyph in ink with a 2 pt bar under it. Off: the glyph in inkQuiet, no bar. No labels.
// On the material the lowest glyph tone is inkTertiary: inkQuiet measured 2.74:1 over the densest blurred dark text.
const QV_OFF = MATERIAL ? 'inkTertiary' : 'inkQuiet'
const VIEW_ICONS = [['sound', 'abc'], ['marks', 'highlighter'], ['said', 'quote.bubble']]
const viewRow = (v) => `<div style="height:56px;display:flex;align-items:center;justify-content:space-around;padding:0 4px">${VIEW_ICONS.map(([k, n]) => `<div class="ib" style="width:64px;height:48px;flex-direction:column;gap:6px;color:var(--${v[k] ? 'ink' : QV_OFF})"><span style="height:24px;display:flex;align-items:center">${icon(n, 22)}</span><i style="display:block;width:16px;height:2px;border-radius:1px;background:${v[k] ? 'var(--ink)' : 'transparent'}"></i></div>`).join('')}</div>`
const menuRows = (rows) => rows.map(([i, l]) => `<div class="row">${i.startsWith('airpod') ? `<span style="width:24px;display:flex;justify-content:center">${icon(i, 20)}</span>` : icon(i)}<span>${l}</span></div>`).join('')
const LIVE_MENU_ROWS = [['airpod.right', 'AirPod and iPhone'], ['magnifyingglass', 'Search'], ['text.quote', 'Phrases'], ['clock', 'History'], ['gearshape', 'Settings']]
const liveMenu = (v) => `<div class="menu en-body" style="right:${M}px;bottom:${BAR_BOTTOM + size.bottomBarHeight + space.s8}px">${viewRow(v)}${menuRows(LIVE_MENU_ROWS)}</div>`
const PAUSE_VIEW = (view) => CALM_PAUSE({ view })
S['live-11-menu-open'] = ['Live: more menu open (the quick view row on top, at its defaults; then the route and the places)', soft(CALM_PAUSE()) + liveBar('idle', { pressed: 'more', badge: '' }) + liveMenu(VIEW)]
S['live-32-view-toggles'] = ['Live: the ⋯ menu with the quick view row on top (how it sounds on, word marks off, what was said on); the transcript behind already shows it',
  soft(PAUSE_VIEW({ sound: true, marks: false, said: true })) + liveBar('idle', { pressed: 'more', badge: '' }) + liveMenu({ sound: true, marks: false, said: true })]
S['live-33-sound-on'] = ['Live: how it sounds on: one quiet respelled line under each chunk’s Chinese, over a whole paragraph', soft(PAUSE_VIEW({ sound: true })) + liveBar('idle', { badge: '' })]
S['live-34-marks-off'] = ['Live: word marks off: no spotlight colour, no dots, no gloss; holding and tapping still give everything', soft(PAUSE_VIEW({ marks: false })) + liveBar('idle', { badge: '' })]
S['live-35-said-off'] = ['Live: what was said, off: only the translations (English for the owner, Chinese for the roommate); the learning layer goes with it', soft(PAUSE_VIEW({ said: false })) + liveBar('idle', { badge: '' })]
S['history-05-view-toggles'] = ['History: the conversation’s ⋯ menu carries the same quick view row (the same three choices as Live)',
  header('Today, 9:40 PM', `<div class="ib pressed" style="width:48px;height:48px">${icon('ellipsis', 22)}</div>`) + soft(calmFeed([...LONG, [CONVO.milk, { gloss: true }]], { mode: 'spot', view: { sound: true } }), { top: SAFE_TOP + size.headerHeight + space.s8, bottom: SAFE_BOTTOM, mode: 'top' }) +
  `<div class="menu en-body" style="right:${M}px;top:${SAFE_TOP + size.headerHeight + space.s8}px">${viewRow({ sound: true, marks: true, said: true })}${menuRows([['pencil', 'Rename'], ['trash', 'Delete']])}</div>`]

// ---------- touch: holding and pressing at the one size (calm-transcript.md section 13) ----------
const held = (h, o = {}) => calmFeed([...LONG, [CONVO.milk, { gloss: true, held: h, ...o }]], { ...LIVE, focus: 'turn' })
S['touch-01-hold-top'] = ['Holding 牛奶 on the first holdable line near the top edge: the band opens under its English, which moves up into the edge; the peek is drawn over the edge',
  soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, held: '牛奶', anchor: 0 }]], { ...LIVE, focus: 'all' }), { mode: 'anchor', y: CHUNK.one.edgeTop - CALM.one.peekBand }) + finger('.cw.held .hg') + liveBar('idle', { badge: '' })]
S['touch-02-hold-bottom'] = ['Holding 喝完 in the newest chunk, just above the controls: the band opens between its English and its Chinese; nothing below moves',
  soft(held('喝完')) + finger('.cw.held .hg') + liveBar('idle', { badge: '' })]
S['touch-03-hold-left'] = ['Holding 如果 at the start of a line: the peek starts at the 20 pt edge',
  soft(held('如果')) + finger('.cw.held .hg', -10) + liveBar('idle', { badge: '' })]
S['touch-04-hold-right'] = ['Holding 晚上 near the right end of the line: the peek is pulled left to end at the right margin',
  soft(held('晚上')) + finger('.cw.held .hg', -22) + liveBar('idle', { badge: '' })]
S['touch-05-hold-owner'] = ['Holding 一点 in the owner’s own turn (their Chinese lead line, 34 pt): the same band, sized for the larger line',
  soft(calmFeed([[CONVO.dinner], [CONVO.yes], [CONVO.pork], [{ ...CONVO.you, words: CONVO.you.words.map((x) => (x.h === '一点' ? { ...x, mean: 'a little' } : x)) }, { held: '一点' }]], { ...LIVE, focus: 'all' })) + finger('.cw.held .hg') + liveBar('idle', { badge: '' })]
S['touch-06-press-word'] = ['Tapping 过期: the pressed word takes the 2 pt underline under exactly its characters (no box)',
  soft(held(null, { pressed: '过期' })) + finger('[data-touch]') + liveBar('idle', { badge: '' })]
S['touch-07-press-english'] = ['Tapping a chunk’s English: the pressed layer spans its lines, clear of the Chinese above',
  soft(calmFeed([...LONG, [CONVO.milk, { gloss: true, pressEn: 2 }]], { ...LIVE, focus: 'turn' })) + finger('[data-pg=en]') + liveBar('idle', { badge: '' })]
const PAIR_PRESSED = (n) => soundPair({ edge: 'end' }).replace(new RegExp(`(<div class="ib"[^>]*>)(${icon(n, PAIR.regular.glyph).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`), `$1<span data-touch style="position:absolute;width:44px;height:44px;border-radius:50%;background:var(--pressedOnPage)"></span>$2`)
S['touch-08-press-sound-pair'] = ['Word sheet: pressing play slowly; a 44 circle centred on the glyph, 8 clear of the play button’s',
  wordSheet(false).replace(soundPair({ edge: 'end' }), PAIR_PRESSED('tortoise')) + finger('[data-touch]', -20)]
const menuPressed = S['live-11-menu-open'][1].replace('<div class="row">' + icon('text.quote') + '<span>Phrases</span></div>', `<div class="row" data-touch style="background:var(--pressedOnPage)">${icon('text.quote')}<span>Phrases</span></div>`)
S['touch-09-press-menu-row'] = ['Menu: pressing Phrases; the layer fills its row inside the menu’s 8 inset, radius 12', menuPressed + finger('[data-touch]', -12)]
S['touch-10-press-grade'] = ['Review: pressing Hard; the layer is a 56-tall capsule inside its own quarter of the bar, 8 clear of its neighbours',
  S['learn-04-listen-revealed'][1].replace('<div class="tbtn en-button" style="flex:1;justify-content:center;height:56px">Hard</div>', `<div class="tbtn en-button" data-touch style="flex:1;justify-content:center;height:56px;border-radius:28px;background:var(--pressedOnPage)">Hard</div>`) + finger('[data-touch]', -14)]

// ---------- light appearance: the candidates compared (docs/design/light-appearance.md, section 2) ----------
// Each option is a chosen screen with one or two roles overridden through CSS variables, so only that role differs.
// Set on .screen, so content the page lifts out of the transcript (the peek) takes the override too.
const withVars = (vars, body) => `<style>.screen{${Object.entries(vars).map(([k, v]) => `--${k}:${v};`).join('')}}</style>${body}`
// The spotlight (live-03, in clear view) and the held word's peek (live-15) side by side in one frame per candidate.
const ACCENT_BASE = S['live-15-hold-word'][1]
const LIGHT_OPTIONS = () => ({
  'backdrop-a-veil': ['Behind a sheet: the page colour at 60% over the page (chosen)', wordSheet(false)],
  'backdrop-b-black-60': ['Behind a sheet: black at 60%, the dark scheme copied (rejected: grey fog)', withVars({ scrim: 'rgba(0,0,0,0.6)' }, wordSheet(false))],
  'backdrop-c-black-20-white-sheet': ['Behind a sheet: black at 20% and a white sheet, the stock iOS look (rejected: a grey veil, and a second rule for one job)', withVars({ scrim: 'rgba(0,0,0,0.2)', matSheet: 'rgba(255,255,255,0.9)' }, wordSheet(false))],
  'material-a-ef-86': ['Menu material: #EFEFEF at 86%, blur 6, edge black 8% (chosen)', S['live-11-menu-open'][1]],
  'material-b-white-86': ['Menu material: white at 86%, the placeholder in tokens.ts (rejected: on a white page the menu has no surface at all)', withVars({ matSurface: 'rgba(255,255,255,0.86)' }, S['live-11-menu-open'][1])],
  'material-c-e2-86': ['Menu material: #E2E2E2 at 86% (rejected: a grey slab)', withVars({ matSurface: 'rgba(226,226,226,0.86)' }, S['live-11-menu-open'][1])],
  'material-d-no-edge': ['Menu material without the edge (rejected: where the menu lies over blank page its edge is lost)', withVars({ matEdgeS: 'rgba(0,0,0,0)', matEdgeC: 'rgba(0,0,0,0)' }, S['live-11-menu-open'][1])],
  'accent-a-marigold': ['Spotlight in marigold #E9A23B, unchanged (rejected: 2.17:1 on white)', withVars({ accent: '#E9A23B' }, ACCENT_BASE)],
  'accent-b-996103': ['Spotlight #996103: marigold’s exact hue darkened to 5.2:1 (rejected: reads olive-brown)', withVars({ accent: '#996103' }, ACCENT_BASE)],
  'accent-c-9d5d03': ['Spotlight #9D5D03: the hue leans 7° toward orange at 5.3:1 (chosen)', ACCENT_BASE],
  'accent-d-a35a00': ['Spotlight #A35A00: 12° toward orange (rejected: starts to read as a warning orange)', withVars({ accent: '#A35A00' }, ACCENT_BASE)],
  'accent-spot-a-marigold': ['The spotlight while Lin speaks, marigold (rejected)', withVars({ accent: '#E9A23B' }, S['live-03-speaking'][1])],
  'accent-spot-b-996103': ['The spotlight while Lin speaks, #996103 (rejected)', withVars({ accent: '#996103' }, S['live-03-speaking'][1])],
  'accent-spot-c-9d5d03': ['The spotlight while Lin speaks, #9D5D03 (chosen)', S['live-03-speaking'][1]],
  'accent-spot-d-a35a00': ['The spotlight while Lin speaks, #A35A00 (rejected)', withVars({ accent: '#A35A00' }, S['live-03-speaking'][1])],
  'said-a-343434': ['Ink ladder copied by contrast (#343434, #484848, #5C5C5C): the said tone reads as black on white (rejected)', withVars({ inkSecondary: '#343434', inkTranslation: '#484848', inkTertiary: '#5C5C5C' }, S['live-03-speaking'][1])],
  'said-b-474747': ['Ink ladder re-derived (#474747, #5A5A5A, #666666): the said tone recedes as it does on black (chosen)', S['live-03-speaking'][1]],
  'said-c-343434-back': ['The back-and-forth with the contrast-copied ladder (rejected)', withVars({ inkSecondary: '#343434', inkTranslation: '#484848', inkTertiary: '#5C5C5C' }, S['live-18-back-and-forth'][1])],
  'said-d-474747-back': ['The back-and-forth with the re-derived ladder (chosen)', S['live-18-back-and-forth'][1]],
})

// ---------- write + render ----------
const out = (dir, set) => {
  mkdirSync(dir, { recursive: true })
  return Object.entries(set).sort(([a], [b]) => a.localeCompare(b)).map(([name, [title, body]]) => {
    const file = join(dir, `${name}.html`)
    writeFileSync(file, screen(body, title))
    return { name, title, file, png: join(dir, `${name}.png`) }
  })
}
// Light writes only into light/ (every chosen mockup, plus the compared options), so a light build cannot change a dark file.
const LIGHT_DIR = join(here, 'light')
// Dark with the material: only the screens that carry it, into light/material-dark/, for the pairs.
const MATERIAL_DARK = ['live-11-menu-open', 'live-12-scrolled-back', 'live-14-pause', 'sheet-01-word', 'sheet-02-word-saved', 'search-08-word-sheet', 'history-05-view-toggles', 'settings-05-data', 'settings-08-delete-confirm', 'learn-01-queue']
const DARK_MATERIAL_ONLY = MATERIAL && !LIGHT
const pages = LIGHT ? [...out(LIGHT_DIR, S), ...out(join(LIGHT_DIR, 'options'), LIGHT_OPTIONS())]
  : DARK_MATERIAL_ONLY ? out(join(LIGHT_DIR, 'material-dark'), Object.fromEntries(MATERIAL_DARK.map((k) => [k, S[k]])))
  : [...out(here, S), ...out(join(here, 'rejected'), R)]
const fitPages = LIGHT || DARK_MATERIAL_ONLY ? [] : out(join(here, 'checks'), Object.fromEntries(Object.entries(FIT).map(([k, v]) => [k, [k, v]])))
const indexDir = LIGHT ? LIGHT_DIR : here
if (!DARK_MATERIAL_ONLY) writeFileSync(join(indexDir, 'index.json'), JSON.stringify(pages.map(({ name, title, png }) => ({ name, title, png: png.replace(indexDir + '/', '') })), null, 2))

// The contrast table for both appearances (light-appearance.md section 8), computed from the values above, never estimated:
// WCAG 2 ratios; greyscale as CSS grayscale(1) renders it; and the material's worst case, measured from a render of the
// densest real content (the owner's 34/46 semibold Chinese, wall to wall, in ink) blurred as the material blurs it.
const hexOf = (n) => '#' + n.toString(16).padStart(8, '0').slice(0, 6).toUpperCase()
const rgbOf = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
const lumOf = (h) => rgbOf(h).map((c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0)
const ratio = (a, b) => { const [x, y] = [lumOf(a), lumOf(b)].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2) }
const mix = (fg, a, bg) => '#' + rgbOf(fg).map((v, i) => Math.round(v * a + rgbOf(bg)[i] * (1 - a)).toString(16).padStart(2, '0')).join('').toUpperCase()
const greyOf = (h) => { const [r, g, b] = rgbOf(h), v = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b).toString(16).padStart(2, '0'); return ('#' + v + v + v).toUpperCase() }
const writeContrast = async (browser) => {
  const schemes = { dark: Object.fromEntries(Object.entries(theme.color).map(([k, v]) => [k, hexOf(v)])), light: Object.fromEntries(Object.entries({ ...theme.color, ...LIGHT_COLOR }).map(([k, v]) => [k, hexOf(v)])) }
  const PAIRS = [
    ...['ink', 'inkSecondary', 'inkTranslation', 'inkTertiary'].flatMap((t) => ['page', 'raised', 'raisedHigh'].map((s) => [t, s, 4.5, 'text'])),
    ['inkQuiet', 'page', 4.5, 'text: the lowest text tone'], ['inkQuiet', 'raised', 3, 'text at 17 pt or more, and graphics'], ['inkDisabled', 'page', 0, 'disabled (exempt)'],
    ['outline', 'page', 3, 'control edge'], ['outline', 'raised', 3, 'control edge on a sheet (Saved)'], ['track', 'page', 0, 'decorative; the stop dot carries the end'],
    ['onPrimary', 'primary', 4.5, 'pill label, badge digit, meter'], ['primary', 'page', 3, 'pill against the page'],
    ['accent', 'page', 4.5, 'spotlight word, peek respelling'], ['error', 'page', 4.5, 'error text and icon'], ['error', 'raised', 4.5, 'error on a solid sheet'], ['onPrimary', 'error', 4.5, 'Delete pill label'],
    ['ink', 'inkSecondary', 0, 'focus step, lead line: being said against said'], ['inkSecondary', 'inkTranslation', 0, 'focus step, secondary line'], ['accent', 'inkSecondary', 0, 'spotlight against its line (hue and weight carry it)'],
  ]
  const page = await browser.newPage({ viewport: { width: 390, height: 400 } })
  const densest = async (P, sigma, veil) => {
    await page.setContent(`<body style="margin:0;background:${P.page}"><div style="filter:blur(${sigma}px);font:600 34px/46px -apple-system,'PingFang SC';color:${P.ink};padding:0 20px;width:350px;word-break:break-all">${'冰箱里的牛奶是谁的快过期了如果没人要我明天就扔了你要是喝的话今天晚上喝完吧'.repeat(2)}</div>${veil ? `<div style="position:absolute;inset:0;background:${veil}"></div>` : ''}</body>`)
    const shot = await page.screenshot({ clip: { x: 60, y: 80, width: 270, height: 240 } })
    const [lo, hi] = await page.evaluate(async (src) => { const img = new Image(); img.src = src; await img.decode(); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let lo = 255, hi = 0; for (let i = 0; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]) } return [lo, hi] }, 'data:image/png;base64,' + shot.toString('base64'))
    const v = (P.page === '#000000' ? hi : lo).toString(16).padStart(2, '0').toUpperCase()
    return '#' + v + v + v
  }
  const out = {}
  for (const [name, P] of Object.entries(schemes)) {
    const pairs = PAIRS.map(([fg, bg, need, use]) => ({ fg, bg, fgHex: P[fg], bgHex: P[bg], ratio: ratio(P[fg], P[bg]), need, pass: ratio(P[fg], P[bg]) >= need, use }))
    pairs.push({ fg: 'accent, greyscale', bg: 'inkSecondary, greyscale', fgHex: greyOf(P.accent), bgHex: greyOf(P.inkSecondary), ratio: ratio(greyOf(P.accent), greyOf(P.inkSecondary)), need: 0, pass: true, use: 'greyscale: spotlight against its line; weight and the gloss are the other cues' })
    const veilColour = mix(P.page, 0.6, P.ink)
    pairs.push({ fg: 'ink under the scrim', bg: 'page', fgHex: veilColour, bgHex: P.page, ratio: ratio(veilColour, P.page), need: 0, pass: true, use: 'what transcript text behind a sheet becomes' })
    const material = {}
    for (const kind of ['surface', 'sheet', 'control']) {
      const m = MAT_BY[name].tokens[kind], tint = hexOf(m.tint), a = m.alpha, sigma = m.blur
      // A sheet always has the scrim between it and the page; the menu, snackbar and controls lie over the page itself.
      const veil = kind === 'sheet' ? mix(P.page, 0.6, P.ink) : null
      const behind = kind === 'sheet' ? { page: P.page, densestTextUnderScrim: await densest(P, sigma, name === 'dark' ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)'), solidInkUnderScrim: veil } : { page: P.page, densestText: await densest(P, sigma), solidInk: P.ink }
      const backdrop = Object.fromEntries(Object.entries(behind).map(([k, v]) => [k, mix(tint, a, v)]))
      material[kind] = { tint, alpha: a, blur: sigma, behind, backdrop, text: Object.fromEntries(['ink', 'inkSecondary', 'inkTertiary', 'inkQuiet', 'error'].map((t) => [t, Object.fromEntries(Object.entries(backdrop).map(([k, v]) => [k, ratio(P[t], v)]))])) }
    }
    out[name] = { pairs, material }
  }
  await page.close()
  writeFileSync(join(LIGHT_DIR, 'checks', 'contrast.json'), JSON.stringify(out, null, 1))
}

const pwDir = process.argv.slice(2).find((a) => !a.startsWith('--'))
if (pwDir && (LIGHT || DARK_MATERIAL_ONLY)) {
  const require = createRequire(pathToFileURL(join(pwDir, 'x.js')))
  const { webkit } = require('playwright')
  const checks = join(LIGHT_DIR, 'checks')
  mkdirSync(checks, { recursive: true })
  const browser = await webkit.launch()
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  for (const p of pages) {
    await page.goto(pathToFileURL(p.file).href)
    await page.screenshot({ path: p.png, clip: { x: 0, y: 0, width: 390, height: 844 } })
    // The same greyscale and squint checks the dark set has, on the same screens.
    if (['live-14-pause', 'live-18-back-and-forth', 'live-03-speaking', 'live-04-both-ears', 'live-para-08-t32', 'live-15-hold-word'].includes(p.name) && LIGHT && !p.file.includes('/options/')) {
      await page.addStyleTag({ content: '.screen{filter:grayscale(1)}' })
      await page.screenshot({ path: join(checks, `${p.name}-greyscale.png`), clip: { x: 0, y: 0, width: 390, height: 844 } })
      await page.addStyleTag({ content: '.screen{filter:grayscale(1) blur(4px)}' })
      await page.screenshot({ path: join(checks, `${p.name}-squint.png`), clip: { x: 0, y: 0, width: 390, height: 844 } })
    }
  }
  if (LIGHT) await writeContrast(browser)
  await browser.close()
} else if (pwDir) {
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
    if (['live-14-pause', 'live-18-back-and-forth', 'live-03-speaking', 'live-para-08-t32'].includes(p.name)) {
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
  // The paragraph, simulated every 0.1 s (calm-transcript.md section 12): the real layout of Lin's turn at each moment,
  // placed by the paragraph rule, and where each chunk and its English sit. From it: how long each chunk stays clear of
  // the top edge and on screen, and whether its English stays clear long enough to read.
  const sim = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const track = []
  for (let i = 0; i * 0.1 <= PARA_PAUSE + 0.01; i++) {
    const t = +(i * 0.1).toFixed(1)
    await sim.setContent(screen(soft(paraFeed(t), { mode: 'para', tail: t >= PARA_END + 1.5 + PT.zhLag }), 'sim'))
    const pos = await sim.evaluate(() => {
      const f = document.querySelector('[data-soft]'), ft = f.getBoundingClientRect().top
      return [...f.querySelectorAll('[data-chunk][data-open]')].filter((e) => +e.dataset.open >= 0).map((e) => {
        const r = e.getBoundingClientRect(), en = (e.querySelector('[data-tr]') ?? e.querySelector('[data-en]'))?.getBoundingClientRect()
        return { top: +(r.top - ft).toFixed(1), bottom: +(r.bottom - ft).toFixed(1), enTop: en ? +(en.top - ft).toFixed(1) : null }
      })
    })
    track.push([t, pos])
  }
  await sim.close()
  const E = CHUNK.one.edgeTop, r1 = (v) => (v === null || v === undefined ? null : +v.toFixed(1))
  const para = PTL.C.map((c, k) => {
    const at = track.filter(([, p]) => p[k])
    const first = (pred) => at.find(([t, p]) => pred(p[k], t))?.[0] ?? null
    const leaveClear = first((p) => p.top < E), gone = first((p) => p.bottom < 0)
    const enLeave = first((p, t) => t >= c.c && p.enTop !== null && p.enTop < E)
    const need = c.need
    return { chunk: k + 1, text: PARA_WORDS.slice(c.from, c.to).map((x) => x.h + x.punct).join(''), opens: r1(c.open), topAtOpen: at[0][1][k].top, englishFirst: r1(c.enAt[0]), englishDone: r1(c.c), clearFor: r1(leaveClear === null ? null : leaveClear - c.open), onScreenFor: r1(gone === null ? null : gone - c.open), englishClearAfterDone: r1(enLeave === null ? null : enLeave - c.c), englishClearAfterFirst: r1(enLeave === null ? null : enLeave - c.enAt[0]), readNeeds: r1(need), readBy: r1(c.r), readable: enLeave === null || enLeave >= c.r - 0.05, strict: enLeave === null || enLeave - c.c >= need - 0.05 }
  })
  const spotsOk = PARA_SPOT_AT.slice(1).map(([h, at], i) => { const prev = PTL.C.findIndex((c) => PARA_WORDS.slice(c.from, c.to).some((x) => x.h === PARA_SPOT_AT[i][0])); const row = track.find(([t]) => t >= at - 0.001)?.[1][prev]; return { spot: h, at: r1(at), previousTop: row?.top ?? null, previousHasLeftClearArea: row ? row.top < E : true } })
  writeFileSync(join(here, 'checks', 'para-measure.json'), JSON.stringify({ model: PT, speechEnds: r1(PARA_END), rows: para, spotlights: spotsOk }, null, 1))
  console.table(para.map(({ text, ...r }) => r))
  console.table(spotsOk)
  await browser.close()
  writeFileSync(join(here, 'checks', 'chunks-measure.json'), JSON.stringify(report, null, 1))
}
console.log(`${pages.length} mockups${pwDir ? ' rendered' : ' written'}`)
