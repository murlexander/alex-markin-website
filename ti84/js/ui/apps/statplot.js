// STAT PLOTS (2nd y=): the three plot editors, and 4:PlotsOff / 5:PlotsOn, which paste the
// command on the home screen (ENTER there runs it and answers Done), as on the CE.
//
// Types are in the CE's order: Scatter, xyLine, Histogram, ModBoxplot, Boxplot. (NormProbPlot is
// not in GDC Lab.) Each type asks for its own fields: Xlist and Ylist for the two XY types,
// Xlist and Freq for the others; Mark for everything but Histogram and Boxplot.

import { registerApp } from './index.js'
import { form, choice } from './graph-form.js'
import { isXY, palette } from './graph-math.js'
import { listKey, listLabel } from '../util.js'
import { check } from '../../engine/errors.js'
import { COLORS } from '../screen.js'

export const types = ['SCATTER', 'XYLINE', 'HISTOGRAM', 'MODBOX', 'BOX']
export const labels = ['Scatter', 'xyLine', 'Hist', 'ModBox', 'Box']
const hasMark = type => type !== 'HISTOGRAM' && type !== 'BOX'

function listField(p, prop, label) {
  return { label, text: listLabel(p[prop]), set(text) {
    const key = listKey(text)
    check(key, 'INVALID')
    p[prop] = key
  } }
}

// Freq is 1 (every value counts once) or a list of frequencies.
function freqField(p) {
  return { label: 'Freq:', text: p.freq ? listLabel(p.freq) : '1', set(text) {
    const key = text.trim() === '1' ? null : listKey(text)
    check(key !== null || text.trim() === '1', 'INVALID')
    if (key) p.freq = key
    else delete p.freq
  } }
}

function plotFields(p) {
  const fields = [
    choice(p, 'on', ['On', 'Off'], [true, false]),
    choice(p, 'type', labels, types, 'Type:'),
    listField(p, 'xlist', 'Xlist:'),
    isXY(p.type) ? listField(p, 'ylist', 'Ylist:') : freqField(p)
  ]
  if (hasMark(p.type)) fields.push(choice(p, 'mark', ['□', '+', '·'], undefined, 'Mark:'))
  fields.push({ ...choice(p, 'color', palette.map(() => '■'), palette, 'Color:'),
    color: j => COLORS[palette[j]] })
  return fields
}

/** 'L₁,L₂' for the lists a plot uses (its second list is Ylist or the Freq list). */
export function plotLists(p) {
  const second = isXY(p.type) ? p.ylist : p.freq
  return listLabel(p.xlist) + (second ? ',' + listLabel(second) : '')
}

registerApp('statplot', () => ({
  enter() { this.index = 0; this.detail = null },
  get editor() { return this.detail?.editor },
  type(calc, token) { this.detail?.type(calc, token) },
  edited() { this.detail.edited() },
  key(calc, ev) {
    const { cmd } = ev
    if (this.detail) {
      if (cmd === 'clear' && !this.editor) this.detail = null
      else return this.detail.key(calc, ev)
    } else if (cmd === 'up' || cmd === 'down') this.index = (this.index + (cmd === 'up' ? 4 : 1)) % 5
    else if (cmd === 'enter' || /^[1-5]$/.test(cmd)) {
      if (cmd !== 'enter') this.index = Number(cmd) - 1
      if (this.index >= 3) calc.paste(this.index === 3 ? 'PlotsOff ' : 'PlotsOn ', { home: true })
      else {
        const n = this.index + 1
        const p = calc.state.plots[n]
        p.color ??= palette[n - 1]
        this.detail = form('Plot' + n, () => plotFields(p))
        this.detail.enter(calc)
        this.detail.index = 0  // ENTER immediately selects On
      }
    } else if (cmd === 'clear') calc.home()
    else return false
    return true
  },
  render(calc, s) {
    if (this.detail) return this.detail.render(calc, s)
    s.text(0, 0, 'STAT PLOTS', { inverse: true })
    Object.values(calc.state.plots).forEach((p, i) => {
      const row = 1 + i * 2
      s.text(0, row, (i + 1) + ':Plot' + (i + 1), { inverse: i === this.index })
      s.text(9, row, p.on ? 'On' : 'Off', { inverse: p.on })
      s.text(3, row + 1, [labels[types.indexOf(p.type)], listLabel(p.xlist),
        isXY(p.type) ? listLabel(p.ylist) : p.freq ? listLabel(p.freq) : '1', hasMark(p.type) ? p.mark : ''].join(' '),
      { color: COLORS[p.color ?? palette[i]] })
    })
    s.text(0, 7, '4:PlotsOff', { inverse: this.index === 3 })
    s.text(0, 8, '5:PlotsOn', { inverse: this.index === 4 })
  }
}))
