import { registerApp } from './index.js'
import { form, choice } from './graph-form.js'

registerApp('format', () => form('FORMAT', ({ state: { format: f } }) => [
  choice(f, 'polar', ['RectGC', 'PolarGC'], [false, true]),
  choice(f, 'coords', ['CoordOn', 'CoordOff'], [true, false]),
  choice(f, 'grid', ['GridOff', 'GridDot', 'GridLine'], [false, true, 'line']),
  choice(f, 'axes', ['AxesOn', 'AxesOff'], [true, false]),
  choice(f, 'labels', ['LabelOff', 'LabelOn'], [false, true]),
  choice(f, 'expr', ['ExprOn', 'ExprOff'], [true, false])
]))
