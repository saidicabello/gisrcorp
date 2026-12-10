import manifest from '../../VISUAL_ASSETS.json' with { type: 'json' };
import restoredImages from './restored-images.json' with { type: 'json' };

const abstractSamples = {
  paisajes: [
    ['Paisaje · Desierto', 35], ['Paisaje · Lago', 190], ['Paisaje · Aurora', 142],
    ['Paisaje · Cascada', 210], ['Paisaje · Montaña', 220], ['Paisaje · Bosque', 160],
  ],
  anime: [
    ['Anime · Cereza', 322], ['Anime · Nocturno', 270], ['Anime · Acuarela', 48],
    ['Anime · Niebla', 300], ['Anime · Biblioteca', 235], ['Anime · Azotea', 18],
  ],
  realismo: [
    ['Realismo · Estudio', 42], ['Realismo · Espacio', 225], ['Realismo · Puerto', 188],
    ['Realismo · Lluvia', 205], ['Realismo · Luz', 75], ['Realismo · Nieve', 250],
  ],
  sfw: [
    ['Abstracción · Prisma', 190], ['Abstracción · Órbita', 240], ['Abstracción · Reflejo', 150],
    ['Abstracción · Alba', 53], ['Abstracción · Onda', 284], ['Abstracción · Horizonte', 110],
  ],
};

const demoPalettes = {
  nsfw: { label: 'Vista de demostración', hues: [265, 290, 310, 330, 280, 305] },
  powerfulNsfw: { label: 'Vista Plus de demostración', hues: [34, 52, 65, 20, 45, 72] },
};

function abstractSample(category, index) {
  const sample = abstractSamples[category]?.[index];
  if (sample) return sample;
  const { label, hues } = demoPalettes[category];
  return [`${label} ${String(index + 1).padStart(2, '0')}`, hues[index % hues.length]];
}

// The historical manifest controls order and proportions. The recovery catalog adds available images by slot.
const galleries = manifest.galerias.map(({ categoria, pista, repeticiones, posiciones }) => ({
  category: categoria,
  trackId: pista,
  repetitions: repeticiones,
  images: posiciones.map(({ marcador, proporcionOriginal }, index) => {
    const image = restoredImages[marcador] ?? null;
    const [label, hue] = abstractSample(categoria, index);
    return [image?.label ?? label, hue, marcador, proporcionOriginal.join(' / '), image];
  }),
}));

const horizontalAspects = manifest.geometria.horizontal.proporcionTarjeta;
export const verticalGalleries = galleries.filter(({ category }) => !Object.hasOwn(horizontalAspects, category));
export const horizontalGalleries = Object.fromEntries(galleries
  .filter(({ category }) => Object.hasOwn(horizontalAspects, category))
  .map((gallery) => [
    gallery.category, { ...gallery, cardAspectRatio: horizontalAspects[gallery.category].join(' / ') },
  ]));

export const verticalImages = Object.fromEntries(verticalGalleries.map(({ category, images }) => [category, images]));
export const horizontalImages = Object.fromEntries(Object.values(horizontalGalleries)
  .map(({ category, images }) => [category, images]));

const bySlot = new Map(galleries.flatMap(({ images }) => images.map((image) => [image[2], image])));
export const exploreImages = manifest.explorar.ordenDeclarado.map((slot) => bySlot.get(slot));
