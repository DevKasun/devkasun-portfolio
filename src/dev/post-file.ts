// Dev-only helpers shared by the editor page and its API (see integrations/dev-blog-editor.mjs).
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export const BLOG_DIR = fileURLToPath(new URL('../content/blog/', import.meta.url));
export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const postPath = (slug: string) => `${BLOG_DIR}${slug}.mdx`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const KNOWN_KEYS = ['title', 'description', 'pubDate', 'updatedDate', 'heroImage'];

/** 'YYYY-MM-DD' (date input) -> '13 Dec 2024' (the format the posts use). Null if invalid. */
export function formatDate(iso: string): string | null {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
	if (!match) return null;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	const date = new Date(Date.UTC(year, month - 1, day));
	// Reject things like 2026-02-31 that roll over into the next month.
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
		return null;
	}
	return `${String(day).padStart(2, '0')} ${MONTHS[month - 1]} ${year}`;
}

/** '13 Dec 2024' (or anything Date can parse) -> 'YYYY-MM-DD'. Throws if unreadable. */
function toIsoDate(value: string): string {
	const match = /^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/.exec(value);
	const month = match ? MONTHS.findIndex((m) => m.toLowerCase() === match[2]!.toLowerCase()) : -1;
	if (match && month >= 0) {
		return `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[1]!.padStart(2, '0')}`;
	}
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) throw new Error(`Unrecognised date "${value}".`);
	return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}

// Single-quoted YAML scalar on one line (matches the style of the existing posts).
const yamlString = (value: string) => `'${value.replace(/\s*\n\s*/g, ' ').trim().replace(/'/g, "''")}'`;

export interface PostFields {
	title: string;
	description: string;
	pubDate: string; // 'YYYY-MM-DD'
	updatedDate: string; // 'YYYY-MM-DD' or ''
	heroImage: string; // '/path.png' or ''
	body: string;
}

/** Fields -> file contents. pubDate/updatedDate must already be valid ISO dates. */
export function serializePost(post: PostFields): string {
	const frontmatter = [
		'---',
		`title: ${yamlString(post.title)}`,
		`description: ${yamlString(post.description)}`,
		`pubDate: '${formatDate(post.pubDate)}'`,
		...(post.updatedDate ? [`updatedDate: '${formatDate(post.updatedDate)}'`] : []),
		...(post.heroImage ? [`heroImage: '${post.heroImage}'`] : []),
		'---',
	].join('\n');
	return `${frontmatter}\n\n${post.body.replace(/\r\n/g, '\n').trim()}\n`;
}

function parseScalar(raw: string): string {
	const value = raw.trim();
	if (value.length >= 2 && value.startsWith("'") && value.endsWith("'")) {
		return value.slice(1, -1).replace(/''/g, "'");
	}
	if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) return JSON.parse(value);
	if (value === '' || /^[>|&*!%@`[{]/.test(value)) throw new Error('unsupported value');
	return value;
}

/**
 * Reads a post for editing. Only frontmatter the editor can write back losslessly is accepted
 * (flat `key: value` lines, known keys). Anything else throws, so saving can never silently
 * drop or mangle data - edit such a file by hand instead.
 */
export async function readPost(slug: string): Promise<PostFields & { stamp: number }> {
	if (!SLUG_RE.test(slug)) throw new Error('Invalid slug.');

	let source: string;
	let stamp: number;
	try {
		[source, stamp] = await Promise.all([
			readFile(postPath(slug), 'utf8'),
			stat(postPath(slug)).then((s) => Math.round(s.mtimeMs)),
		]);
	} catch {
		throw new Error(`src/content/blog/${slug}.mdx doesn't exist.`);
	}

	const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(source);
	if (!match) throw new Error('No frontmatter block found at the top of the file.');

	const values: Record<string, string> = {};
	for (const line of match[1]!.split(/\r?\n/)) {
		if (!line.trim()) continue;
		const pair = /^([A-Za-z]\w*):[ \t]*(.*)$/.exec(line);
		const key = pair?.[1];
		if (!pair || !key || !KNOWN_KEYS.includes(key)) {
			throw new Error(`The frontmatter line "${line.slice(0, 60)}" can't be edited safely here. Edit this file by hand.`);
		}
		try {
			values[key] = parseScalar(pair[2]!);
		} catch {
			throw new Error(`The frontmatter value for "${key}" uses syntax the editor can't round-trip. Edit this file by hand.`);
		}
	}
	if (!values.title || !values.description || !values.pubDate) {
		throw new Error('title, description and pubDate are required in the frontmatter.');
	}

	return {
		title: values.title,
		description: values.description,
		pubDate: toIsoDate(values.pubDate),
		updatedDate: values.updatedDate ? toIsoDate(values.updatedDate) : '',
		heroImage: values.heroImage ?? '',
		body: match[2]!.replace(/^(?:\r?\n)+/, '').replace(/\r\n/g, '\n').trimEnd(),
		stamp,
	};
}
