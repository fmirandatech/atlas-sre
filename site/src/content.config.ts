import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';

export const collections = {
	docs: defineCollection({
		loader: docsLoader(),
		schema: docsSchema({
			extend: z.object({
				// The pt-BR source in the repository's docs/ folder (e.g. docs/INSTALAR.md).
				sourceFile: z.string().optional(),
				// English pages: the commit of sourceFile they translate. `npm run check`
				// warns when the source changed after it.
				sourceCommit: z.string().optional(),
			}),
		}),
	}),
};
