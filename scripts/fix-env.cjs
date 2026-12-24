const fs = require('fs');
const path = require('path');

const envContent = `ANTHROPIC_API_KEY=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
PORT=3001
MOCK_MODE=false
NEXT_PUBLIC_API_URL=http://127.0.0.1:3001
DATABASE_URL="postgresql://tygr:tygr_secure_pass@127.0.0.1:5432/tygr?schema=public"
REDIS_URL="redis://127.0.0.1:6380"
REDIS_HOST=127.0.0.1
REDIS_PORT=6380
`;

fs.writeFileSync(path.join(process.cwd(), '.env'), envContent, { encoding: 'ascii' });
console.log('✅ .env file rewritten with ASCII encoding for maximum compatibility');
