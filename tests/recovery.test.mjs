import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateResolution, getPixelLimit, validateResolution } from '../src/features/generatorResolution.js';

test('Los 126 presets recuperados siguen respetando sus límites de área y aspecto', () => {
  const aspects = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'];
  const qualities = ['ld', 'sd', 'hd', 'fhd', '2k', '4k'];
  const budgets = [102400, 409600, 921600, 2073600, 3686400, 8294400];
  const categories = ['gratuitos', 'nsfw', 'plus'];
  for (const category of categories) {
    for (const [index, quality] of qualities.entries()) {
      const maximum = category === 'gratuitos' ? 102000 : budgets[index];
      assert.equal(getPixelLimit(quality, category), maximum);
      for (const aspect of aspects) {
        const [unitsWide, unitsHigh] = aspect.split(':').map(Number);
        const { width, height } = calculateResolution(aspect, quality, category);
        const context = `${category} ${quality} ${aspect}`;
        assert.equal(validateResolution(width, height, maximum), '', context);
        assert.ok(Math.abs(width * unitsHigh - height * unitsWide) < Math.max(unitsHigh, unitsWide), context);
      }
    }
  }
  assert.equal(validateResolution(400, 255, 102000), '');
  assert.ok(validateResolution(401, 255, 102000));
  assert.ok(validateResolution(0, 255, 102000));
  assert.ok(validateResolution(400.5, 255, 102000));
  assert.ok(validateResolution('400', 255, 102000));
});
