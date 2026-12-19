// CATALOG: every token, alphabetical. Letter keys jump (the catalog is always in alpha mode).

import { Menu } from '../menu.js'
import { KEYS } from '../keys.js'
import { catalogTokens } from './menus.js'

const COMMAND = /^(Diagnostic|Clr|Clear|SetUp|Degree|Radian|Normal|Sci|Eng|Float|Fix|Func|Real|\d-Var|.*Reg|Med-Med|Logistic)/

// CE Reference Guide, CATALOG > S. Count a command once even when TI lists several
// signatures or menu locations. Unimplemented rows remain visible but disabled.
const S_PAGE = [
  '2-SampFTest', '2-SampTInt', '2-SampTTest', '2-SampZInt(', '2-SampZTest(',
  'Scatter', 'Sci', 'Select(', 'Send(', 'seq(', 'SEQ(n)', 'SEQ(n+1)', 'SEQ(n+2)', 'Seq', 'Sequential',
  'setDate(', 'setDtFmt(', 'setTime(', 'setTmFmt(', 'SetUpEditor', 'Shade(', 'Shadeχ²(', 'ShadeF(',
  'ShadeNorm(', 'Shade_t(', 'Simul', 'sin(', 'sin⁻¹(', 'sinh(', 'sinh⁻¹(', 'SinReg', 'solve(',
  'SortA(', 'SortD(', 'startTmr', 'STATWIZARD OFF', 'STATWIZARD ON', 'stdDev(', 'Stop', 'StoreGDB',
  'StorePic', 'String►Equ(', 'sub(', 'sum(', 'summation Σ('
]
export const SOLVE_DOWN_COUNT = S_PAGE.indexOf('solve(')

// Numbered commands are filed by the first letter after the number. θ jumps to symbols.
const initial = label => label.match(/^(?:[12]-)?([a-z])/i)?.[1].toUpperCase() ?? 'θ'

function catalogItems() {
  const tokens = new Map(catalogTokens().map(t => [t.trim(), t]))
  tokens.delete('Σ(')
  tokens.set('summation Σ(', 'Σ(')
  const groups = new Map([['S', [...S_PAGE]], ['θ', ['!']]])
  for (const label of tokens.keys()) {
    const letter = initial(label)
    if (!groups.has(letter)) groups.set(letter, [])
    const rows = groups.get(letter)
    if (!rows.includes(label)) rows.push(label)
  }
  const sortKey = label => label.replace(/^[12]-/, '').toUpperCase()
  return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZθ'].flatMap(letter => {
    const rows = groups.get(letter) ?? []
    if (letter !== 'S' && letter !== 'θ') rows.sort((a, b) => sortKey(a).localeCompare(sortKey(b), 'en'))
    return rows.map(label => ({ label, paste: tokens.get(label), na: !tokens.has(label), home: COMMAND.test(label), key: '' }))
  })
}

class Catalog extends Menu {
  constructor() {
    super({ id: 'catalog', cursor: true, tabs: [{ name: 'CATALOG',
      items: catalogItems() }] })
    this.id = 'catalog'
  }

  items() { return this.def.tabs[0].items }
  enter() { this.index = this.top = 0; this.note = '' }

  key(calc, ev) {
    const letter = KEYS[ev.id].alpha?.token
    if (letter && /^[A-Zθ]$/.test(letter) && ev.shift !== '2nd') {
      const i = this.items(calc).findIndex(item => initial(item.label) === letter)
      if (i >= 0) this.index = this.top = i
      return true
    }
    return super.key(calc, ev)
  }
}

export default () => new Catalog()
