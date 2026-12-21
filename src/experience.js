// Phase 2: the stickers on the mat and what they do.
//   const exp = await createExperience(sceneApi);
//   exp.dispose();

import { loadStickerFont, makeSticker } from './stickers/generator.js';
import { STICKER_COLORS } from './stickers/config.js';

export async function createExperience(api) {
  await loadStickerFont();
  const stickers = [];

  // Dev only: ?stickertest lays sample stickers on the mat to check the generator.
  if (import.meta.env.DEV && new URLSearchParams(location.search).has('stickertest')) {
    const samples = [
      ['things', STICKER_COLORS.pink, -0.55, -0.35, 0.3, 0.05],
      ['what they seem', STICKER_COLORS.orange, 0.15, -0.3, 0.42, -0.04],
      ['click me', STICKER_COLORS.pink, 0.6, -0.72, 0.26, -0.08],
      ['creative technologist', STICKER_COLORS.yellow, -0.45, -0.75, 0.5, 0.04],
    ];
    const place = () => {
      stickers.forEach((s) => s.dispose());
      stickers.length = 0;
      for (const [text, fill, x, y, frac, yaw] of samples) {
        const p = api.frontGroundAt(x, y);
        const l = api.frontGroundAt(x - frac, y);
        const r = api.frontGroundAt(x + frac, y);
        if (!p || !l || !r) continue;
        const s = makeSticker(text, fill, { width: l.distanceTo(r), lightDir: api.lightDir, maxAnisotropy: api.maxAnisotropy });
        s.root.position.copy(p);
        s.root.rotation.y = yaw;
        api.scene.add(s.root);
        stickers.push(s);
      }
    };
    place();
    api.onLayout(place);
  }

  return {
    dispose() {
      stickers.forEach((s) => s.dispose());
    },
  };
}

