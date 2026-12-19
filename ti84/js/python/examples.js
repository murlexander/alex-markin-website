// Scripts preloaded into an empty Python App. Lines stay within the 32 columns of the screen.

export const EXAMPLES = {
  SEQSUM: `# Sum of a sequence:
# add the terms, then compare
# with the formula booklet.
u1 = 3   # first term
d = 4    # common difference
n = 20   # number of terms
s = 0
for k in range(n):
  s += u1 + k*d
print("arithmetic sum:", s)
print("n/2(2u1+(n-1)d):")
print(n/2*(2*u1 + (n-1)*d))

u1 = 5   # first term
r = 0.8  # common ratio
s = 0
for k in range(n):
  s += u1 * r**k
print("geometric sum:")
print(round(s, 6))
print("u1(1-r^n)/(1-r):")
t = u1*(1 - r**n)/(1 - r)
print(round(t, 6))
print("sum to infinity:")
print(round(u1/(1-r), 6))
`,

  DICE: `# Throw two dice many times.
# How often is the sum 7?
from random import randint
n = 2000
target = 7
hits = 0
for i in range(n):
  a = randint(1, 6)
  b = randint(1, 6)
  if a + b == target:
    hits += 1
print("throws:", n)
print("relative frequency:")
print(hits/n)

# theory: count the outcomes
ways = 0
for a in range(1, 7):
  for b in range(1, 7):
    if a + b == target:
      ways += 1
print("P(sum is", target, ") =")
print(ways, "/ 36")
print(round(ways/36, 4))
`,

  BISECT: `# Bisection method:
# root of f(x)=x^3-2x-5
# between a=2 and b=3.
def f(x):
  return x**3 - 2*x - 5

a = 2
b = 3
steps = 0
while b - a > 1e-11:
  m = (a + b)/2
  # keep the half where the
  # sign of f changes
  if f(a)*f(m) <= 0:
    b = m
  else:
    a = m
  steps += 1
x = (a + b)/2
print("root =", round(x, 10))
print("steps:", steps)
`,

  RIEMANN: `# Riemann sums for the area
# under f(x)=x^2 from 0 to 3.
# Exact value: 9
def f(x):
  return x**2

a = 0
b = 3
print("n  left  right")
for n in [10, 100, 1000]:
  h = (b - a)/n
  left = 0
  right = 0
  for i in range(n):
    left += f(a + i*h)*h
    right += f(a + (i+1)*h)*h
  print(n, round(left, 4),
    round(right, 4))
`,

  REGPLOT: `# Scatter plot and regression
# line of the data in L1, L2.
# Type data with stat 1:Edit
from ti_system import *
import ti_plotlib as plt

x = recall_list("1")
y = recall_list("2")
n = len(x)
if n < 2 or n != len(y):
  # no data yet: use a sample
  x = [1, 2, 3, 4, 5]
  y = [2.1, 3.9, 6.2, 7.8, 10.1]
  store_list("1", x)
  store_list("2", y)
plt.cls()
plt.auto_window(x, y)
plt.axes("on")
plt.color(0, 0, 255)
plt.scatter(x, y, "o")
plt.color(255, 0, 0)
plt.lin_reg(x, y, "center")
plt.show_plot()
print("a =", round(plt.a, 4))
print("b =", round(plt.b, 4))
`,

  COMPOUND: `# Compound interest table
# FV = PV(1 + r/(100k))^(kn)
pv = 1000  # starting amount
r = 5      # % per year
k = 12     # times per year
years = 10
print("year  value")
for n in range(0, years + 1, 2):
  fv = pv*(1 + r/(100*k))**(k*n)
  print(n, " ", round(fv, 2))
`
}
