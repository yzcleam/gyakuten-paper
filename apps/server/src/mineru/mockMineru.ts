import crypto from 'node:crypto';
import fs from 'node:fs';
import type { MineruParseResult } from './mineruTypes.js';

const MARKDOWN = `# Digital Infrastructure and Urban Green Innovation

This paper studies whether digital infrastructure construction improves urban green innovation, using China's Broadband China pilot as a quasi-natural experiment.

## 1. Introduction

Digital infrastructure may reduce information frictions and promote green technology diffusion across cities.

## 2. Data and Variables

We construct a panel of 280 prefecture-level cities from 2011 to 2020. Green innovation is measured by green invention patent applications per 10,000 people.

## 3. Empirical Strategy

The baseline model is a staggered difference-in-differences specification with city and year fixed effects.

$$Y_{it}=\\\\alpha+\\\\beta\\\\,\\\\mathrm{BroadbandChina}_{it}+X_{it}'\\\\delta+\\\\alpha_i+\\\\gamma_t+\\\\varepsilon_{it}$$

## 4. Results

The BroadbandChina coefficient is 0.183 and significant at the 1 percent level.

![Figure 3](images/figure3.svg)

## 5. Conclusion

Digital infrastructure significantly promotes urban green innovation.
`;

function mockContentList(pdfPath: string): MineruParseResult['contentList'] {
  const hash = crypto.createHash('sha256').update(fs.readFileSync(pdfPath)).digest('hex');
  const seed = Number.parseInt(hash.slice(0, 8), 16) || 1;
  const pages = 6;
  return [
    { type: 'title', text: 'Digital Infrastructure and Urban Green Innovation', page_idx: 0, bbox: [100, 80, 800, 130] },
    { type: 'text', text: 'This paper studies whether digital infrastructure construction improves urban green innovation.', page_idx: 0, bbox: [100, 160, 900, 210] },
    { type: 'heading', text: '1. Introduction', page_idx: 0, bbox: [100, 240, 500, 280], level: 1 },
    { type: 'text', text: 'Digital infrastructure may reduce information frictions and promote green technology diffusion across cities.', page_idx: 0, bbox: [100, 300, 900, 360] },
    { type: 'heading', text: '2. Data and Variables', page_idx: 1, bbox: [100, 80, 500, 120], level: 1 },
    { type: 'text', text: `We construct a panel of ${280 + (seed % 3)} prefecture-level cities from 2011 to 2020.`, page_idx: 1, bbox: [100, 140, 900, 200] },
    { type: 'heading', text: '3. Empirical Strategy', page_idx: 2, bbox: [100, 80, 500, 120], level: 1 },
    { type: 'equation', latex: 'Y_{it}=\\\\alpha+\\\\beta\\\\,\\\\mathrm{BroadbandChina}_{it}+X_{it}\'\\\\delta+\\\\alpha_i+\\\\gamma_t+\\\\varepsilon_{it}', page_idx: 2, bbox: [200, 160, 800, 220] },
    { type: 'heading', text: '4. Results', page_idx: 3, bbox: [100, 80, 500, 120], level: 1 },
    { type: 'text', text: 'The BroadbandChina coefficient is 0.183 and significant at the 1 percent level.', page_idx: 3, bbox: [100, 140, 900, 200] },
    { type: 'image', img_path: 'images/figure3.svg', caption: 'Figure 3: event study', page_idx: 4, bbox: [200, 160, 700, 420] },
    { type: 'heading', text: '5. Conclusion', page_idx: 4, bbox: [100, 80, 500, 120], level: 1 },
    { type: 'text', text: 'Digital infrastructure significantly promotes urban green innovation.', page_idx: 4, bbox: [100, 140, 900, 200] },
  ];
}

export function createMockMineruResult(pdfPath: string): MineruParseResult {
  return {
    taskId: `mock-${crypto.createHash('sha256').update(fs.readFileSync(pdfPath)).digest('hex').slice(0, 12)}`,
    documentMd: MARKDOWN,
    contentList: mockContentList(pdfPath),
    middleJson: {
      pdf_info: [{ page_idx: 0, width: 1000, height: 1400 }],
      blocks: [],
    },
    images: [],
  };
}
