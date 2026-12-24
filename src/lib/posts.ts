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
export const posts = Object.entries(modules).map(([path, mod]: any) => {
  const slug = path.split('/').at(-1).replace(/\.md$/, '');
  const fm: PostFrontmatter = mod.frontmatter;
  return { slug, ...fm, date: String(fm.date), Content: mod.Content };
}).filter(post => !post.draft).sort((a, b) => getDate(b.date).getTime() - getDate(a.date).getTime() || (a.series && a.series === b.series ? (a.seriesOrder ?? 0) - (b.seriesOrder ?? 0) : a.slug.localeCompare(b.slug)));

export const formatDate = (date: string) => getDate(date).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
