// APPS list. The Python agent's app registers itself under the id 'python'.

const na = label => ({ label, na: true })

export const APPS_MENU = { id: 'apps', tabs: [{ name: 'APPLICATIONS', items: [{ label: 'Finance…', menu: 'finance' }, na('Conics'),
  na('Inequalz'), na('PlySmlt2'), na('Prob Sim'), { label: 'Python App', open: 'python' }, na('Transfrm')] }] }
