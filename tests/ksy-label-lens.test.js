import assert from 'node:assert/strict';
import test from 'node:test';
import { ksyLabelLensPersona, seoulDate } from '../examples/server/agora.js';
import {
  ksyLabelLensGreetings,
  ksyLabelLensInstructions,
} from '../examples/server/ksy-label-lens-prompt.js';
import {
  createLabelLensTools,
  drawLabelScan,
  labelResultView,
  parseLabelBox,
  splitFact,
} from '../examples/agent/pages/call/label-tools.js';
import { localTools } from '../src/local-tools.js';
import { matches } from '../src/tool-schema.js';

test('the KSY label lens listens in Korean by default and in English on request', () => {
  const korean = ksyLabelLensPersona();
  assert.equal(korean.asrLanguage, 'ko');
  assert.equal(korean.greeting, ksyLabelLensGreetings.ko);
  assert.equal(korean.instructions, ksyLabelLensInstructions);
  assert.ok(korean.maxHistory >= 15);

  const english = ksyLabelLensPersona('en');
  assert.equal(english.asrLanguage, 'en-US');
  assert.equal(english.greeting, ksyLabelLensGreetings.en);

  assert.throws(() => ksyLabelLensPersona('fr'), TypeError);
});

test('label lens tools register as valid local tools and render a detailed panel', async () => {
  const shown = [];
  let photos = 0;
  const tools = createLabelLensTools({
    startPhoto: () => ++photos > 0,
    showResult: (view) => shown.push(view),
  });
  const registry = localTools(tools);
  assert.deepEqual(
    registry.definitions.map((tool) => tool.name),
    ['takePhoto', 'showLabelResult'],
  );
  const { signal } = new AbortController();
  assert.deepEqual(await registry.handlers.get('takePhoto')({}, { signal }), { started: true });
  assert.equal(photos, 1);

  const args = {
    product: ' 오리온 닥터유 프로틴바 ',
    verdict: '벌크업에 좋아요',
    level: 'Good',
    fact1: '열량 380kcal',
    fact2: '',
    fact3: '단백질 12g',
    detail: '한 봉지 380kcal로 하루의 19%예요.',
    allergens: '우유, 대두',
    expiry: '',
    caution: '{{args.caution}}',
    compare: '아까 제품보다 단백질 2배',
    tip: '우유와 같이 드세요.',
    box: '0.2,0.1,0.9,0.8',
  };
  // A long field must not make the glasses reject the whole call.
  const definition = registry.definitions.find((tool) => tool.name === 'showLabelResult');
  assert.ok(matches(definition.parameters, { ...args, detail: '가'.repeat(300) }));
  assert.deepEqual(await registry.handlers.get('showLabelResult')(args, { signal }), {
    shown: true,
  });
  const [view] = shown;
  assert.equal(view.product, '오리온 닥터유 프로틴바');
  assert.equal(view.level, 'good');
  assert.deepEqual(view.facts, [
    { label: '열량', value: '380kcal' },
    { label: '단백질', value: '12g' },
  ]);
  // Empty fields and unfilled template placeholders are hidden.
  assert.deepEqual(
    view.rows.map((row) => row.label),
    ['분석', '알레르기', '비교', '가이드'],
  );
  assert.deepEqual(view.box, { left: 0.2, top: 0.1, width: 0.8, height: 0.8 });

  assert.deepEqual(splitFact('나트륨 40% 적음'), { label: '나트륨', value: '40% 적음' });
  assert.deepEqual(splitFact('저당 제품'), { label: '', value: '저당 제품' });
  assert.equal(parseLabelBox('nonsense'), null);
  assert.equal(labelResultView({ level: 'unknown' }).level, 'caution');
  assert.ok(labelResultView({ detail: '가'.repeat(300) }).rows[0].text.endsWith('…'));
});

test('the scan view dims the photo and brackets the product inside the letterboxed frame', () => {
  const calls = [];
  const ctx = new Proxy(
    {},
    {
      get: (target, name) =>
        name in target ? target[name] : (...values) => calls.push([name, ...values]),
      set: (target, name, value) => {
        calls.push([`=${String(name)}`, value]);
        return true;
      },
    },
  );
  const photo = { width: 400, height: 300 };
  const box = { left: 0.25, top: 0.25, width: 0.5, height: 0.5 };
  assert.equal(drawLabelScan(ctx, photo, box, { width: 160, height: 120, level: 'good' }), true);
  assert.deepEqual(
    calls.find(([name]) => name === 'drawImage'),
    ['drawImage', photo, 0, 0, 160, 120],
  );
  assert.ok(calls.some(([name, value]) => name === '=globalAlpha' && value < 1));
  // Brackets start at the box corner (40, 30).
  assert.ok(calls.some(([name, x, y]) => name === 'lineTo' && x === 40 && y === 30));
  assert.ok(calls.some(([name]) => name === 'flush'));
  assert.equal(drawLabelScan(null, photo, box, { width: 160, height: 120 }), false);
  assert.equal(drawLabelScan(ctx, null, box, { width: 160, height: 120 }), false);
});

test('the KSY prompt tells the agent to use the lens tools', () => {
  assert.match(ksyLabelLensInstructions, /takePhoto/);
  assert.match(ksyLabelLensInstructions, /showLabelResult/);
});

test('the KSY persona reads labels with GPT-4.1 mini, a close-up, and goal-aware verdicts', () => {
  const persona = ksyLabelLensPersona();
  assert.equal(persona.llmPreset, 'openai_gpt_4_1_mini');
  assert.equal(persona.photoCloseUp, true);
  assert.match(persona.photoPrompt, /확대 사진/);
  assert.match(ksyLabelLensInstructions, /bulk-up/);
  assert.match(ksyLabelLensInstructions, /80mg is 4%/);
  assert.equal(persona.today, true);
});

test('the KSY prompt covers risks, automatic comparison and the next step', () => {
  for (const term of [
    '알레르기 유발물질',
    '소비기한',
    'Compare automatically',
    'GUIDING THE WEARER',
  ]) {
    assert.ok(ksyLabelLensInstructions.includes(term), term);
  }
  assert.equal(seoulDate(new Date('2026-12-06T16:00:00Z')), '2026-12-07');
});

test('the KSY label lens prompt carries the daily reference values it calculates with', () => {
  for (const value of ['2,000 mg', '100 g', '15 g', '55 g', '324 g']) {
    assert.ok(ksyLabelLensInstructions.includes(value), value);
  }
  // Lens captions are spoken too, so the prompt must rule out Markdown and symbols.
  assert.match(ksyLabelLensInstructions, /no Markdown/);
});
