// MEM: the MEMORY menus (used by menus.js), the resets, and the About / message screen.
//
// Reset… has the CE's RAM / ARCHIVE / ALL tabs. All RAM clears everything and restores the factory
// settings; Defaults restores the settings (mode, window, format, table setup, stat plots, the
// stat editor's columns) and keeps variables, lists, Y= functions and Python files. GDC Lab keeps
// nothing in Archive, so the ARCHIVE resets have nothing to erase; the screens say so.

const na = label => ({ label, na: true })

/** Factory settings without touching stored data (MEM ► Reset ► Defaults). */
export function resetDefaults(calc) {
  const fresh = calc.engine.createState()
  const s = calc.state
  for (const key of ['mode', 'window', 'table', 'format', 'plots']) s[key] = fresh[key]
  for (const key of ['previousWindow', 'storedWindow', 'statEditor', 'draw']) delete s[key]
  if (s.tvm) Object.assign(s.tvm, { PY: 1, CY: 1, begin: false })
}

const confirm = (id, name, message, done, reset = () => {}) => ({ id, tabs: [{ name, message, items: [
  { label: 'No', run: calc => calc.home() },
  { label: 'Reset', run: calc => { reset(calc); calc.open('about', { message: done }) } }] }] })

export const MEM_MENUS = {
  mem: { id: 'mem', tabs: [{ name: 'MEMORY', items: [{ label: 'About', open: 'about' }, na('Mem Management/Delete…'),
    { label: 'Clear Entries', paste: 'Clear Entries', home: true }, { label: 'ClrAllLists', paste: 'ClrAllLists', home: true },
    na('Archive'), na('UnArchive'), { label: 'Reset…', menu: 'mem-reset' }, na('Group…')] }] },
  'mem-reset': { id: 'mem-reset', tabs: [
    { name: 'RAM', items: [{ label: 'All RAM…', menu: 'mem-reset-ram' }, { label: 'Defaults…', menu: 'mem-reset-defaults' }] },
    { name: 'ARCHIVE', items: [{ label: 'Vars…', menu: 'mem-reset-arc-vars' }, { label: 'Apps…', menu: 'mem-reset-arc-apps' },
      { label: 'Both…', menu: 'mem-reset-arc-both' }] },
    { name: 'ALL', items: [{ label: 'All Memory…', menu: 'mem-reset-all' }] }
  ] },
  'mem-reset-ram': confirm('mem-reset-ram', 'RESET RAM',
    ['Resetting RAM erases all', 'data and programs from', 'RAM.'], ['RAM Cleared'], calc => calc.reset()),
  'mem-reset-defaults': confirm('mem-reset-defaults', 'RESET DEFAULTS',
    ['Restores mode, window,', 'format and table settings.', 'Variables, lists, Y= and', 'Python files are kept.'],
    ['Defaults set'], resetDefaults),
  'mem-reset-arc-vars': confirm('mem-reset-arc-vars', 'RESET ARC VARS',
    ['Resetting Vars erases all', 'data and programs from', 'Archive.', 'GDC Lab keeps nothing in', 'Archive: nothing is lost.'],
    ['Archive Vars Cleared']),
  'mem-reset-arc-apps': confirm('mem-reset-arc-apps', 'RESET ARC APPS',
    ['Resetting Apps erases all', 'Apps from Archive.', 'GDC Lab\'s apps are built', 'in: nothing is lost.'],
    ['Archive Apps Cleared']),
  'mem-reset-arc-both': confirm('mem-reset-arc-both', 'RESET ARC BOTH',
    ['Resetting Both erases all', 'data, programs and Apps', 'from Archive.', 'GDC Lab keeps nothing in', 'Archive: nothing is lost.'],
    ['Archive Vars Cleared', 'Archive Apps Cleared']),
  'mem-reset-all': confirm('mem-reset-all', 'RESET MEMORY',
    ['Resetting ALL erases all', 'data, programs and Apps', 'from RAM and Archive.'], ['Mem Cleared'], calc => calc.reset())
}

/** params: { message: [lines] } shows a reset message ("RAM Cleared"). Any key goes home. */
export default () => ({
  id: 'about',
  enter(calc, params = {}) { this.message = params.message ?? (params.cleared ? ['RAM Cleared'] : null) },
  key(calc, ev) {
    calc.home()
    return ev.cmd === 'enter' || ev.cmd === 'clear'
  },
  render(calc, s) {
    s.clear()
    const lines = this.message ?? ['GDC Lab', '', 'A study simulator in the', 'style of a TI-84 Plus CE.', '',
      'Unofficial. Not affiliated', 'with Texas Instruments.']
    lines.forEach((line, i) => s.text(0, i, line))
  }
})
