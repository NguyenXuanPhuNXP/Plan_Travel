import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import prisma from '../src/config/db.js';

const evidenceDirectory = path.resolve('private-evidence');
const mode = process.argv[2];

if (mode === 'create') {
  const imagePath = process.argv[3];
  if (!imagePath) throw new Error('Provide a synthetic PNG path.');
  const suffix = randomUUID();
  const user = await prisma.users.create({ data: { full_name: 'Synthetic Business AI Chrome Test', email: `synthetic-business-ai-${suffix}@example.invalid`, is_active: true } });
  try {
    const application = await prisma.business_applications.create({ data: {
      applicant_id: user.id,
      kind: 'location_info',
      status: 'pending',
      payload: {
        name: 'Cơ sở kiểm thử tổng hợp', legalName: 'Công ty Kiểm thử Tổng hợp', taxCode: 'SYNTHETIC-TAX-2026',
        address: 'Địa chỉ giả lập khu 2, tuyến mẫu 7', latitude: 10.75, longitude: 106.67,
        type: 'food', businessCategory: 'restaurant', contact: 'synthetic-test-only',
        representativeProof: 'Bằng chứng giả lập chỉ dùng kiểm thử AI cục bộ.', description: 'Hồ sơ tổng hợp; không đại diện doanh nghiệp thật.'
      }
    } });
    const storageKey = `${suffix}.png`;
    await fs.copyFile(imagePath, path.join(evidenceDirectory, storageKey));
    await prisma.business_evidence.create({ data: { application_id: application.id, kind: 'legal', filename: 'synthetic-evidence.png', mime_type: 'image/png', storage_key: storageKey } });
    process.stdout.write(JSON.stringify({ applicationId: String(application.id), synthetic: true }));
  } catch (error) {
    await prisma.users.delete({ where: { id: user.id } }).catch(() => {});
    throw error;
  }
} else if (mode === 'cleanup') {
  const id = process.argv[3];
  if (!id || !/^\d+$/.test(id)) throw new Error('Provide the synthetic application ID.');
  const application = await prisma.business_applications.findUnique({ where: { id: BigInt(id) }, include: { evidence: true } });
  if (!application) throw new Error('Synthetic application not found.');
  const applicant = await prisma.users.findUnique({ where: { id: application.applicant_id } });
  if (!applicant?.email.startsWith('synthetic-business-ai-')) throw new Error('Refusing to clean up a non-synthetic user.');
  await prisma.business_applications.delete({ where: { id: application.id } });
  for (const evidence of application.evidence) await fs.unlink(path.join(evidenceDirectory, evidence.storage_key)).catch(() => {});
  await prisma.users.delete({ where: { id: applicant.id } });
  process.stdout.write(JSON.stringify({ cleaned: true, synthetic: true }));
} else {
  throw new Error('Usage: businessAiChromeFixture.mjs create <synthetic.png> | cleanup <applicationId>');
}

await prisma.$disconnect();
