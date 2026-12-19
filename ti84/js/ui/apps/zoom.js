import { registerApp } from './index.js'
import { changeWindow, zoomWindow } from './graph-math.js'
import { graphMenu } from './graph.js'

const items = names => names.map(label => ({ label, run(calc) {
  if (['ZBox', 'Zoom In', 'Zoom Out', 'ZInteger'].includes(label)) return calc.open('graph', { zoom: label })
  if (label === 'ZoomSto') calc.state.storedWindow = { ...calc.state.window }
  else changeWindow(calc.state, zoomWindow(label, calc.state))
  calc.open('graph')
} }))

registerApp('zoom', calc => graphMenu(calc, 'zoom', [
  { name: 'ZOOM', items: items(['ZBox', 'Zoom In', 'Zoom Out', 'ZDecimal', 'ZSquare', 'ZStandard',
    'ZTrig', 'ZInteger', 'ZoomStat', 'ZoomFit', 'ZQuadrant1', 'ZFrac1/2']) },
  { name: 'MEMORY', items: items(['ZPrevious', 'ZoomSto', 'ZoomRcl']) }
]))
