// Form: the field list used by wizards (STAT CALC, DISTR, solver) and usable by any app that
// needs "label: value" rows. Fields are edit lines, choices or actions.
//
//   new Form({ title, fields, onAction })
//   field: { name, label, text }                 an EditLine, preset to text
//          { name, label, options, value }       a choice; ◄ ► change it
//          { name, action: 'Calculate' }         ENTER calls onAction(name)

import { EditLine } from './editline.js'
import { TEXT } from './screen.js'
import { cells } from './font.js'

export class Form {
  constructor({ title = '', fields, onAction = () => {} }) {
    this.title = title
    this.onAction = onAction
    this.focus = 0
    this.fields = fields.map(f => ({ ...f, editor: f.options || f.action ? null : new EditLine(f.text ?? '') }))
    this.editor?.focusField()
  }

  get field() { return this.fields[this.focus] }
  /** The focused field's EditLine, or null on a choice / action row. */
  get editor() { return this.field.editor }
  get(name) { return this.fields.find(f => f.name === name) }

  /** { name: text | chosen option } for every field that holds a value. */
  values() {
    return Object.fromEntries(this.fields.filter(f => !f.action)
      .map(f => [f.name, f.editor ? f.editor.text() : f.value]))
  }

  move(d) {
    this.focus = Math.max(0, Math.min(this.fields.length - 1, this.focus + d))
    this.editor?.focusField()
  }

  /** Handle up/down/enter and ◄ ► on choices. Returns true when the key was used. */
  key(ev) {
    const f = this.field
    switch (ev.cmd) {
      case 'up': this.move(-1); return true
      case 'down': this.move(1); return true
      case 'enter':
        if (f.action) this.onAction(f.name ?? f.action)
        else if (f.editor) this.move(1)
        return true
      case 'left': case 'right':
        if (!f.options) return false
        f.value = f.options[(f.options.indexOf(f.value) + (ev.cmd === 'left' ? -1 : 1) + f.options.length) % f.options.length]
        return true
    }
    return false
  }

  /** Draw the title on `row0` and one field per row below it. */
  render(s, { row0 = 0 } = {}) {
    if (this.title) s.text(Math.max(0, Math.floor((TEXT.cols - cells(this.title).length) / 2)), row0, this.title)
    this.fields.forEach((f, i) => {
      const row = row0 + (this.title ? 1 : 0) + i
      const focused = i === this.focus
      if (f.action) {
        s.text(0, row, f.action)
        if (focused) s.cursor(0, row)
        return
      }
      const label = f.label ?? ''
      s.text(0, row, label)
      let col = cells(label).length
      if (f.editor) {
        if (focused) s.editLine(f.editor, { col, row, wrap: false })
        else s.text(col, row, cells(f.editor.text()).slice(0, TEXT.cols - col).join(''))
        return
      }
      for (const opt of f.options) {
        s.text(col, row, String(opt), { inverse: opt === f.value })
        if (focused && opt === f.value && s.cursorState.on) s.fillRect(TEXT.x + col * TEXT.cw, TEXT.y + (row + 1) * TEXT.ch - 3, cells(String(opt)).length * TEXT.cw, 2, '#4ba3e3')
        col += cells(String(opt)).length + 1
      }
    })
  }
}
