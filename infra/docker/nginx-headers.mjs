// Writes the nginx include with the SPA's security headers, taken from the application's one definition (contracts/csp.ts).
// Referrer-Policy is a variable: the pages that play video send none (nginx.conf).
import { spaSecurityHeaders } from '../../backend/src/contracts/csp.ts';

// production files live in Cloud Storage: the browser uploads to and reads from its signed URLs
const headers = spaSecurityHeaders({ storageOrigin: 'https://storage.googleapis.com' });
for (const [name, value] of Object.entries(headers)) {
  if (value.includes('"') || value.includes('$')) throw new Error(`cannot quote ${name}`);
  const sent = name === 'referrer-policy' ? '$lms_referrer' : value;
  process.stdout.write(`add_header ${name} "${sent}" always;\n`);
}
