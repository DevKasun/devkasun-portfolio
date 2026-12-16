// Dev-only endpoint, registered by integrations/dev-blog-editor.mjs (never in production builds).
import type { APIRoute } from 'astro';
import { mkdir, writeFile } from 'node:fs/promises';
import { BLOG_DIR, SLUG_RE, formatDate, postPath, serializePost } from './post-file';

export const prerender = false;

const IMAGE_RE = /^\/[\w\-./]+$/;

const json = (body: unknown, status = 200) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' },
	});

export const POST: APIRoute = async ({ request, url }) => {
	// Defence in depth: this only exists in dev, but still refuse cross-site requests
	// so another website open in your browser can't write files into your repo.
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) return json({ error: 'Cross-origin request refused.' }, 403);
	if (!request.headers.get('content-type')?.includes('application/json')) {
		return json({ error: 'Expected application/json.' }, 415);
	}

	let input: Record<string, unknown>;
	try {
		input = await request.json();
	} catch {
		return json({ error: 'Invalid JSON.' }, 400);
	}

	const text = (key: string) => (typeof input[key] === 'string' ? (input[key] as string).trim() : '');
	const title = text('title');
	const description = text('description');
	const slug = text('slug');
	const heroImage = text('heroImage');
	const pubDate = text('pubDate');
	const updatedDate = text('updatedDate');
	const body = typeof input.body === 'string' ? input.body.trim() : '';
	const overwrite = input.overwrite === true;

	if (!title) return json({ error: 'Title is required.' }, 400);
	if (!description) return json({ error: 'Description is required.' }, 400);
	if (!SLUG_RE.test(slug) || slug.length > 120) {
		return json({ error: 'Slug may only contain lowercase letters, numbers and hyphens.' }, 400);
	}
	if (!formatDate(pubDate)) return json({ error: 'Publish date must be a valid date.' }, 400);
	if (updatedDate && !formatDate(updatedDate)) return json({ error: 'Updated date must be a valid date.' }, 400);
	if (heroImage && !IMAGE_RE.test(heroImage)) {
		return json({ error: 'Hero image must be a path like /blog-posts/blog-4.png.' }, 400);
	}
	if (!body) return json({ error: 'Write something first - the post body is empty.' }, 400);

	try {
		await mkdir(BLOG_DIR, { recursive: true });
		// 'wx' fails if the file exists, so we never clobber a post by accident.
		await writeFile(postPath(slug), serializePost({ title, description, pubDate, updatedDate, heroImage, body }), {
			flag: overwrite ? 'w' : 'wx',
		});
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
			return json({ error: `${slug}.mdx already exists.` }, 409);
		}
		return json({ error: `Could not write file: ${(error as Error).message}` }, 500);
	}

	return json({ ok: true, slug, path: `src/content/blog/${slug}.mdx`, url: `/blog/${slug}/` });
};
