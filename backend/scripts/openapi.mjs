import { writeFileSync } from 'node:fs';
process.env.DATABASE_URL ??= 'postgres://unused@localhost:5432/unused';
await import('../dist/app.js');
const { openapiDocument } = await import('../dist/common/openapi.js');
writeFileSync('docs/openapi.json', JSON.stringify(openapiDocument(process.env.API_URL ?? 'http://localhost:4000'), null, 2));
console.log('Wrote docs/openapi.json');
process.exit(0);
