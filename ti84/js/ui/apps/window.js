import { registerApp } from './index.js'
import { form, numericField } from './graph-form.js'
import { dx, validWindow } from './graph-math.js'
import { check } from '../../engine/errors.js'

registerApp('window', () => form('WINDOW', calc => {
  const w = calc.state.window
  const fields = ['Xmin', 'Xmax', 'Xscl', 'Ymin', 'Ymax', 'Yscl', 'Xres'].map(key =>
    numericField(calc, w, key, key, value => {
      if (key === 'Xres') check(Number.isInteger(value) && value >= 1 && value <= 8)
      if (key.endsWith('scl')) check(value >= 0)
    }))
  fields.push({ label: 'ΔX=', text: calc.engine.format(dx(w), calc.state) })
  fields.push({ ...numericField(calc, w, 'TraceStep', 'TraceStep', value => check(value > 0)),
    text: calc.engine.format(w.TraceStep ?? dx(w), calc.state) })
  return fields
}, calc => check(validWindow(calc.state.window), 'WINDOW RANGE')))
