// Does the simulator have a feature that some lessons need? Asked by pressing the real keys on a
// separate headless calculator (js/ui/core.js), so the calculator on the page is not disturbed
// and nothing here depends on the simulator's internals.

const FEATURES = {
  // apps, 1:Finance, 1:TVM Solver must show the TVM lines.
  finance: { keys: ['2nd', 'mode', 'apps', '1', '1'], screen: /I%/, label: 'Finance app' },
};

export const featureLabel = (name) => FEATURES[name]?.label ?? name;

const memoryStorage = () => {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
};

/** True when the keys of `name` reach the screen they should, on a calculator made by `create`. */
export async function probeFeature(create, name) {
  const feature = FEATURES[name];
  if (!feature) return true;
  let calc;
  try {
    calc = create({ storage: memoryStorage() });
    for (const id of feature.keys) calc.press(id);
    return feature.screen.test(calc.screenText());
  } catch {
    return false;
  } finally {
    calc?.destroy?.();
  }
}

const cache = new Map();

/** simulatorHas('finance') → Promise<boolean>, worked out once per page. */
export function simulatorHas(name) {
  if (!name) return Promise.resolve(true);
  if (!cache.has(name)) {
    cache.set(name, import('../ui/core.js')
      .then(({ createCalculator }) => probeFeature(createCalculator, name))
      .catch(() => false));
  }
  return cache.get(name);
}
