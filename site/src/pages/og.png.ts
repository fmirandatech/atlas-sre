import type { APIRoute } from 'astro';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Open Graph image (1200x630), cut from the README hero screenshot at build
// time (run from the site/ folder) so the repository keeps a single copy of the image.
export const GET: APIRoute = async () => {
	const hero = await readFile(resolve(process.cwd(), '../docs/assets/hero.png'));
	const png = await sharp(hero).resize(1200, 630, { fit: 'cover', position: 'left top' }).png({ compressionLevel: 9 }).toBuffer();
	return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
