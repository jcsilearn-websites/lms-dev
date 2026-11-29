// Writes the nginx include with the SPA's security headers, taken from the application's one definition (contracts/csp.ts).
// Referrer-Policy is a variable: the pages that play video send none (nginx.conf).
import { spaSecurityHeaders } from '../../backend/src/contracts/csp.ts';

for (const [name, value] of Object.entries(spaSecurityHeaders())) {
  if (value.includes('"') || value.includes('$')) throw new Error(`cannot quote ${name}`);
  const sent = name === 'referrer-policy' ? '$lms_referrer' : value;
  process.stdout.write(`add_header ${name} "${sent}" always;\n`);
}
