// Menu: a tabbed list with number/letter shortcuts. It is an overlay app; ENTER or a shortcut
// either pastes a token into the field underneath or runs the item's action.
//
// Definition:  { id, tabs: [{ name, items, message? }], popup?, cursor? }
//   message: lines of small print under the items (the RESET confirmation screens).
//   items: an array, or (calc) => array for lists built from state.
//   item:  { label, paste?, open?, params?, menu?, tab?, run?, wizard?, home?, na?, key?, keep? }
//     paste  token | token[] typed into the focused field   (label defaults to the paste text)
//     open   app id to open (with params)        menu  id/def of a submenu (opened on top)
//     run    (calc) => void custom action         wizard  app id used instead of paste when
//     home   paste on the home screen only                 STAT WIZARDS is ON
//     na     listed for realism, not available    keep   run() without closing the menu

import { COLORS, TEXT, W } from './screen.js'
import { KEYS } from './keys.js'

export const SHORTCUTS = '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ'

export class Menu {
  constructor(def, { tab = 0, index = 0 } = {}) {
    this.def = def
    this.id = 'menu:' + def.id
    this.isMenu = true
    this.overlay = true
    this.transparent = !!def.popup
    this.tab = Math.min(tab, def.tabs.length - 1)
    this.index = index
    this.top = 0
    this.note = ''
  }

  get status() { return this.note }

  get rows() { return this.def.popup ? 5 : 9 }

  items(calc) {
    const items = this.def.tabs[this.tab].items
    return (typeof items === 'function' ? items(calc) : items).map((item, i) =>
      ({ ...item, label: item.label ?? String(item.paste).trim(), key: item.key ?? SHORTCUTS[i] ?? ' ' }))
  }

  move(calc, d) {
    const n = this.items(calc).length
    if (n) this.index = (this.index + d + n) % n
  }

  setTab(d) {
    const n = this.def.tabs.length
    this.tab = (this.tab + d + n) % n
    this.index = this.top = 0
  }

  key(calc, ev) {
    this.note = ''
    const items = this.items(calc)
    switch (ev.cmd) {
      case 'up': this.move(calc, -1); return true
      case 'down': this.move(calc, 1); return true
      case 'alpha+up': this.index = Math.max(0, this.index - this.rows); return true
      case 'alpha+down': this.index = Math.min(items.length - 1, this.index + this.rows); return true
      case 'left': this.setTab(-1); return true
      case 'right': this.setTab(1); return true
      case 'clear': calc.close(); return true
      case 'enter': if (items[this.index]) this.select(calc, items[this.index]); return true
    }
    // shortcuts: a digit, or alpha + the key that carries the letter
    const char = !ev.shift && /^\d$/.test(ev.id) ? ev.id : ev.shift === 'alpha' ? KEYS[ev.id].alpha?.token : null
    const hit = char && items.findIndex(item => item.key === char)
    if (char && hit >= 0) {
      this.index = hit
      this.select(calc, items[hit])
      return true
    }
    return false
  }

  select(calc, item) {
    const wizard = item.wizard && calc.state.mode.statWizards
    if (item.na) { this.note = 'Not in GDC Lab'; return }
    if (item.menu) return calc.openMenu(item.menu, { tab: item.tab ?? 0, keep: true })
    if (item.run && item.keep) return item.run(calc, this)
    calc.closeMenus()
    if (wizard) calc.open(item.wizard, { ...item.params, fn: item.paste, label: item.label })
    else if (item.open) calc.open(item.open, item.params)
    else if (item.run) item.run(calc)
    else if (item.paste != null) calc.paste(item.paste, { home: item.home })
  }

  render(calc, s) {
    const items = this.items(calc)
    const rows = this.rows
    this.index = Math.max(0, Math.min(this.index, items.length - 1))
    if (this.index < this.top) this.top = this.index
    if (this.index >= this.top + rows) this.top = this.index - rows + 1
    const row0 = this.def.popup ? TEXT.rows - rows - 1 : 0
    if (this.def.popup) {
      const y = TEXT.y + row0 * TEXT.ch - 3
      s.fillRect(0, y, W, 240 - y, COLORS.WHITE)
      s.line(0, y, W, y, COLORS.BLACK, 2)
    } else s.clear()
    let col = 0
    this.def.tabs.forEach((tab, i) => {
      s.text(col, row0, tab.name, { inverse: i === this.tab })
      col += [...tab.name].length + 1
    })
    for (let r = 0; r < rows && this.top + r < items.length; r++) {
      const i = this.top + r
      const item = items[i]
      const more = (r === 0 && this.top > 0) ? '↑' : (r === rows - 1 && i < items.length - 1) ? '↓' : ':'
      const lead = this.def.cursor ? (i === this.index ? '►' : ' ') : item.key + more
      s.text(0, row0 + 1 + r, lead, { inverse: !this.def.cursor && i === this.index })
      s.text([...lead].length, row0 + 1 + r, item.label.slice(0, TEXT.cols - 2), { color: item.na ? COLORS.GRAY : COLORS.BLACK })
    }
    const message = this.def.tabs[this.tab].message ?? []
    message.forEach((line, i) => s.text(0, row0 + 2 + items.length + i, line, { color: COLORS.DARKGRAY }))
  }
}
