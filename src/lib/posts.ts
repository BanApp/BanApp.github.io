export interface PostFrontmatter {
  title: string;
  description: string;
  date: string;
  topic: string;
  tags?: string[];
  draft?: boolean;
  lang?: 'en' | 'ko';
  series?: string;
  seriesOrder?: number;
}

const modules = import.meta.glob('../content/posts/*.md', { eager: true });
const getDate = (value: string) => new Date(value + (value.length === 10 ? 'T00:00:00Z' : ''));
const published = Object.entries(modules).map(([path, mod]: any) => {
  const slug = path.split('/').at(-1).replace(/\.md$/, '');
  const fm: PostFrontmatter = mod.frontmatter;
  return { slug, ...fm, date: String(fm.date), Content: mod.Content };
}).filter(post => !post.draft).sort((a, b) => getDate(b.date).getTime() - getDate(a.date).getTime() || (a.series && a.series === b.series ? (a.seriesOrder ?? 0) - (b.seriesOrder ?? 0) : a.slug.localeCompare(b.slug)));

export const formatDate = (date: string) => getDate(date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

/* Stable reading order within each category. Append new slugs; do not reorder
 * published entries just to change the date or visual layout. */
const readingOrder: Record<string, string[]> = {
  architecture: [
    'isa-arm-x86-silicon-validation',
    'execution-models-von-neumann-stack-dataflow',
    'architectural-state-and-instruction-encoding',
    'instruction-execution-and-validation',
    'cpu-datapath-and-control-unit',
    'single-cycle-cpu-datapath',
    'mips-instruction-decoding',
    'mips-instruction-state',
    'multi-cycle-cpu-datapath',
    'cpu-fsm-and-memory-handshake',
    'microsequencer-and-control-store',
    'cpu-performance-cpi-ipc'
  ],
  'operating-systems': ['01-rtos-scheduling-deadline-jitter', '02-rtos-priority-inversion-and-locks'],
  embedded: ['04-watchdog-health-monitoring', '05-timeout-and-recovery', 'soc-ip-driver-and-validation', 'mips-single-cycle-simulator'],
  debugging: ['03-multicore-shared-memory-cache-coherency', '06-debugging-trace-and-regression', 'instruction-state-debugging', 'rtos-scheduling-and-lock-debugging'],
  meta: ['start-here'],
  silicon: [],
  'ai-hardware': []
};
const byTopic = new Map<string, typeof published>();
for (const post of published) {
  const list = byTopic.get(post.topic) ?? [];
  list.push(post);
  byTopic.set(post.topic, list);
}
const numbers = new Map<string, number>();
for (const [topic, list] of byTopic) {
  const order = readingOrder[topic] ?? [];
  const unlisted = list.filter(post => !order.includes(post.slug))
    .sort((a, b) => getDate(a.date).getTime() - getDate(b.date).getTime() || a.slug.localeCompare(b.slug));
  for (const post of list) {
    const idx = order.indexOf(post.slug);
    numbers.set(post.slug, idx >= 0 ? idx + 1 : order.length + unlisted.findIndex(p => p.slug === post.slug) + 1);
  }
}
export const posts = published.map(post => ({ ...post, number: numbers.get(post.slug)! }));
export const getTopicPosts = (topic: string) => posts.filter(p => p.topic === topic).sort((a,b) => a.number - b.number);
/* Browse newest first, while keeping getTopicPosts for stable study navigation. */
export const getLatestTopicPosts = (topic: string) => getTopicPosts(topic).sort((a, b) => getDate(b.date).getTime() - getDate(a.date).getTime() || b.number - a.number);
export const formatNumber = (n: number) => String(n).padStart(2, '0');
