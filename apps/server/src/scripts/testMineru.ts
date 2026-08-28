import fs from 'node:fs';
import path from 'node:path';
import { loadLocalEnvFile } from '../env.js';
import { MineruClient } from '../mineru/mineruClient.js';

function writeMinimalPdf(file: string): void {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >>',
  ];
  const parts: Buffer[] = [Buffer.from('%PDF-1.4\n')];
  const offsets: number[] = [];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(parts.reduce((sum, part) => sum + part.length, 0));
    parts.push(Buffer.from(`${i + 1} 0 obj\n${objects[i]}\nendobj\n`));
  }
  const xref = parts.reduce((sum, part) => sum + part.length, 0);
  parts.push(Buffer.from(`xref\n0 ${objects.length + 1}\n`));
  parts.push(Buffer.from('0000000000 65535 f \n'));
  for (const offset of offsets) parts.push(Buffer.from(`${String(offset).padStart(10, '0')} 00000 n \n`));
  parts.push(Buffer.from(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat(parts));
}

async function main(): Promise<void> {
  loadLocalEnvFile();
  const token = process.env.MINERU_API_TOKEN ?? process.env.MINERU_API_KEY;
  if (!token) {
    console.error('MINERU_API_TOKEN is not set. Put it in .env (see .env.example) or export it in the shell.');
    process.exit(2);
  }

  console.log(`MinerU public endpoint: https://mineru.net/api/v4`);
  console.log(`Token: SET (length=${token.length})`);

  const pdfPath = process.env.MINERU_TEST_PDF ?? path.resolve(process.cwd(), 'data/.mineru-smoke.pdf');
  if (!fs.existsSync(pdfPath)) writeMinimalPdf(pdfPath);
  console.log(`PDF: ${pdfPath} (${fs.statSync(pdfPath).size} bytes)`);

  const client = new MineruClient({ apiKey: token });
  try {
    const result = await client.parse(pdfPath);
    const output = path.resolve(process.cwd(), 'data/.mineru-smoke-result.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify({
      taskId: result.taskId,
      markdownLength: result.documentMd.length,
      contentItems: result.contentList.length,
      middleJsonKeys: Object.keys(result.middleJson),
      images: result.images,
    }, null, 2));
    console.log('MinerU parse OK');
    console.log(`taskId: ${result.taskId}`);
    console.log(`markdown chars: ${result.documentMd.length}`);
    console.log(`content_list items: ${result.contentList.length}`);
    console.log(`images: ${result.images.length}`);
    console.log(`report: ${output}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('MinerU parse FAILED:', message);
    process.exit(1);
  }
}

main();
