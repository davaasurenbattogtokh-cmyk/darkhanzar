// Builds the PWA / home-screen icons: the brand «d» with the orange search handle, drawn as vector.
// Run after a brand change: node scripts/make-app-icons.mjs (outputs to public/icons).
import sharp from 'sharp';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const out=new URL('../public/icons/',import.meta.url);
await mkdir(out,{recursive:true});
// Glyph in a 512 box, centred; `scale` shrinks it around the centre (maskable icons need an 80% safe zone).
const svg=(scale,bg='#ffffff')=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="${bg}"/>
<g transform="translate(256 256) scale(${scale}) translate(-256 -262)" fill="none" stroke-linecap="round" stroke-width="44">
<circle cx="222" cy="290" r="76" stroke="#101c45"/><path d="M298 128V366" stroke="#101c45"/><path d="M290 360L334 404" stroke="#f28b16"/></g></svg>`;
async function icon(size,scale,file){await sharp(Buffer.from(svg(scale))).resize(size,size).png({compressionLevel:9}).toFile(fileURLToPath(new URL(file,out)));console.log(file);}
await icon(192,1,'icon-192.png');
await icon(512,1,'icon-512.png');
await icon(512,.78,'maskable-512.png');
await icon(180,1,'apple-touch-icon.png');
await writeFile(new URL('icon.svg',out),svg(1));console.log('icon.svg');
