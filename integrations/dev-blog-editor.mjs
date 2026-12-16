/**
 * Dev-only blog editor.
 *
 * Injects, ONLY when running `astro dev`:
 *   /blog/new               editor page for a new post
 *   /blog/<slug>/edit       the same editor, pre-filled with an existing post
 *   /api/dev/blog           writes the .mdx file
 *
 * For `astro build` nothing is registered, so the production Cloudflare Worker
 * contains no editor and no filesystem-writing code.
 *
 * @returns {import('astro').AstroIntegration}
 */
export default function devBlogEditor() {
	return {
		name: 'dev-blog-editor',
		hooks: {
			'astro:config:setup': ({ command, injectRoute }) => {
				if (command !== 'dev') return;

				for (const pattern of ['/blog/new', '/blog/[slug]/edit']) {
					injectRoute({ pattern, entrypoint: './src/dev/blog-editor.astro', prerender: false });
				}
				injectRoute({
					pattern: '/api/dev/blog',
					entrypoint: './src/dev/blog-api.ts',
					prerender: false,
				});
			},
		},
	};
}
