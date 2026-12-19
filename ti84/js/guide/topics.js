// Topic order follows the IB Math AA SL syllabus. The Python topic is for practice only: Python is
// not available in an IB exam.

export const TOPICS = [
  { id: 'setup', label: 'Setup & exam habits', short: 'Setup', ref: 'Before question 1',
    blurb: 'Radians, a clean memory, 3 s.f., stored values and what to write on the paper.' },
  { id: 'number', label: 'Number & algebra', short: 'Number', ref: 'SL 1',
    blurb: 'Sequences and sums, compound interest, logarithms and binomial coefficients.' },
  { id: 'functions', label: 'Functions', short: 'Functions', ref: 'SL 2',
    blurb: 'Graph, window, zeros, turning points, intersections, asymptotes, transformations, solver.' },
  { id: 'trig', label: 'Geometry & trigonometry', short: 'Trig', ref: 'SL 3',
    blurb: 'Degrees inside radian mode, triangle rules, sine models and equations in an interval.' },
  { id: 'stats', label: 'Statistics & probability', short: 'Stats', ref: 'SL 4',
    blurb: 'Lists, 1-Var Stats, regression with r, and the binomial and normal distributions.' },
  { id: 'calculus', label: 'Calculus', short: 'Calculus', ref: 'SL 5',
    blurb: 'Gradients, tangents and normals, optimisation, definite integrals, areas and kinematics.' },
  { id: 'python', label: 'Python app', short: 'Python', ref: 'For practice, not for the exam',
    blurb: 'Shell and scripts for checking sums, simulating probability and testing roots.' },
];

export const TOPIC = Object.fromEntries(TOPICS.map((t) => [t.id, t]));

// Probability distributions: lessons and tasks carry `dist: true`, so they can be hidden while
// revising the rest of the course.
export const DIST = {
  refs: ['SL 4.7', 'SL 4.8', 'SL 4.9', 'SL 4.12'],
  label: 'Hide SL 4.7–4.9 and 4.12 (distributions)',
  tag: 'Distributions',
};
