import { EditLine } from '../editline.js'
import { COLORS } from '../screen.js'
import { clamp, number } from './graph-math.js'

// A field is either a list of choices, an editable value, or a read-only value.
export function choice(obj, prop, names, values = names, label = '') {
  return { label, names, selected: Math.max(0, values.indexOf(obj[prop])),
    set: i => { obj[prop] = values[i] } }
}

export function numericField(calc, obj, key, label = key, validate = () => {}) {
  return { label: label + '=', text: calc.engine.format(obj[key], calc.state), set(text) {
    const value = number(text, calc.state)
    validate(value)
    obj[key] = value
  } }
}

const exits = ['y=', 'graph', 'window', 'trace', 'zoom', 'mode', 'apps', '2nd+y=', '2nd+window',
  '2nd+zoom', '2nd+trace', '2nd+graph', '2nd+mode']

export function form(title, fields, validate) {
  return {
    enter(calc) { this.focus(calc, 0) },
    focus(calc, row) {
      this.row = row
      this.field = fields(calc)[row]
      this.index = this.field.selected
      this.editor = !this.field.names && this.field.set ? new EditLine(this.field.text).focusField() : null
      this.editing = false
    },
    type(calc, token) {
      if (!this.editor) return
      this.editor.type(token)
      this.editing = true
    },
    edited() { this.editing = true },
    commit(calc, leaving) {
      try {
        if (this.editing) this.field.set(this.editor.text())
        if (leaving) validate?.(calc)
        return true
      } catch (e) {
        calc.error(e, { goto: () => this.editor?.seek(e.pos ?? 0) })
        return false
      }
    },
    key(calc, { cmd }) {
      if (cmd === 'enter' && this.field.names) {
        this.field.set(this.index)
        this.focus(calc, this.row)
      } else if (cmd === 'up' || cmd === 'down' || cmd === 'enter') {
        if (this.commit(calc, false)) {
          const n = fields(calc).length
          this.focus(calc, (this.row + (cmd === 'up' ? -1 : 1) + n) % n)
        }
      } else if (this.field.names && (cmd === 'left' || cmd === 'right')) {
        const n = this.field.names.length
        this.index = clamp(this.index + (cmd === 'left' ? -1 : 1), 0, n - 1)
      } else if (exits.includes(cmd)) return !this.commit(calc, true)
      else return false
      return true
    },
    render(calc, s) {
      s.text(0, 0, typeof title === 'function' ? title(calc) : title, { inverse: true })
      fields(calc).forEach(({ label, names, selected, text, color }, i) => {
        const row = i + 1, active = i === this.row
        s.text(0, row, label)
        if (names) {
          const compact = names.join(' ').length + label.length > 26
          const font = compact ? 'small' : 'large'
          let x = 4 + label.length * 12
          names.forEach((name, j) => {
            const width = s.textWidth(name, font)
            s.textPx(x, 30 + row * 21 + (compact ? 3 : 0), name,
              { font, inverse: selected === j, color: color?.(j) ?? COLORS.BLACK })
            if (active && this.index === j) s.fillRect(x, 49 + row * 21, width, 2, COLORS.BLUE)
            x += width + (compact ? 8 : 12)
          })
        } else if (active && this.editor) s.editLine(this.editor, { col: label.length, row, wrap: false })
        else s.text(label.length, row, text, { inverse: active })
      })
    }
  }
}
