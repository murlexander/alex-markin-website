// Public entry point of the guide data: lessons, practice tasks, topics and the answer checker.
export { LESSONS, LESSON, lessonsByTopic } from './lessons.js';
export { TASKS, TASK, tasksByTopic } from './practice.js';
export { TOPICS, TOPIC, DIST } from './topics.js';
export { checkAnswer, checkState, expectedText } from './checker.js';

// Node 22 resolves `node --test js/guide/` to this file, so it pulls in every test in ./test.
if (import.meta.main && typeof process !== 'undefined' && process.env.NODE_TEST_CONTEXT) {
  const { readdirSync } = await import('node:fs');
  for (const name of readdirSync(new URL('./test/', import.meta.url)).sort()) {
    if (name.endsWith('.test.js')) await import(`./test/${name}`);
  }
}
